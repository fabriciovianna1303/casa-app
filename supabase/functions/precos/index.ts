// Edge Function "precos": busca de produtos nas lojas, atualização sob demanda e coleta agendada.
//   POST { action: "search", householdId, storeId, query }       (usuário logado)
//   POST { action: "refresh", householdId, itemId? }               (usuário logado)
//   POST { action: "collect" } + header x-cron-secret              (pg_cron, 2x por dia)
import { enc, rest, type Rest } from "../_shared/rest.ts";
import { tausteAdapter } from "../_shared/prices/tauste.ts";
import { confiancaAdapter } from "../_shared/prices/confianca.ts";
import { refreshPrices, type Linked } from "../_shared/prices/collect.ts";
import { AdapterError, type FetchLike, type StoreAdapter } from "../_shared/prices/types.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
/** Chaves novas (SUPABASE_*_KEYS, JSON) ou as antigas (JWT). */
const key = (legacy: string, json: string) => {
  try {
    const j = JSON.parse(env(json) || "{}");
    const v = j.default ?? Object.values(j)[0];
    if (typeof v === "string" && v) return v;
  } catch {}
  return env(legacy);
};
const ANON_KEY = key("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEYS");
const SERVICE_KEY = key("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEYS");

const adapters: Record<string, StoreAdapter> = {
  tauste: tausteAdapter(env("TAUSTE_BASE_URL") || undefined),
  confianca: confiancaAdapter(env("CONFIANCA_BASE_URL") || undefined),
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const fetchWithTimeout: FetchLike = async (url, init) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    return await fetch(url, { headers: init?.headers, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(t);
  }
};

const SELECT = "id,household_id,item_id,store_id,location,external_id,url,name,pack_qty,pack_unit,last_checked_at";
const MIN_MANUAL_GAP_MS = 10 * 60 * 1000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Pedido inválido" }, 400);
  }

  if (body.action === "collect") return collect(req);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Entre na sua conta" }, 401);
  const db = rest(SUPABASE_URL, ANON_KEY, token);
  try {
    await db.get("/auth/v1/user");
  } catch {
    return json({ error: "Entre na sua conta" }, 401);
  }

  const householdId = String(body.householdId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(householdId)) return json({ error: "Casa inválida" }, 400);
  const member = await db.post<boolean>("/rest/v1/rpc/is_member", { hid: householdId }, "return=representation").catch(() => false);
  if (!member) return json({ error: "Sem acesso a esta casa" }, 403);

  if (body.action === "search") return search(db, householdId, String(body.storeId ?? ""), String(body.query ?? ""));
  if (body.action === "refresh") return refresh(db, householdId, body.itemId ? String(body.itemId) : null, body.force === true);
  return json({ error: "Ação desconhecida" }, 400);
});

async function search(db: Rest, householdId: string, storeId: string, query: string) {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return json({ error: "Digite o que procurar" }, 400);
  const adapter = adapters[storeId];
  if (!adapter) return json({ error: "Loja sem busca de preços" }, 400);
  const rows = await db.get<{ location: string | null }[]>(
    `/rest/v1/household_stores?select=location&household_id=eq.${householdId}&store_id=eq.${enc(storeId)}`,
  );
  const hs = rows[0];
  if (!hs) return json({ error: "A casa não usa esta loja" }, 400);
  if (!hs.location) return json({ error: "Escolha a unidade da loja em Ajustes", code: "no_location" }, 400);
  try {
    const results = await adapter.search(q, hs.location, fetchWithTimeout);
    return json({ location: hs.location, results });
  } catch (e) {
    return json({ error: e instanceof AdapterError ? e.message : "A loja não respondeu", code: "store_error" }, 502);
  }
}

type Row = Linked & { household_id: string; last_checked_at?: string | null };

async function refresh(db: Rest, householdId: string, itemId: string | null, force: boolean) {
  if (itemId && !/^[0-9a-f-]{36}$/i.test(itemId)) return json({ error: "Item inválido" }, 400);
  let data: Row[];
  try {
    data = await db.get<Row[]>(
      `/rest/v1/store_products?select=${SELECT}&household_id=eq.${householdId}${itemId ? `&item_id=eq.${itemId}` : ""}&limit=${itemId ? 20 : 200}`,
    );
  } catch {
    return json({ error: "Não deu para ler os produtos" }, 500);
  }
  const now = Date.now();
  const due = (data ?? []).filter((p) => (force && itemId) || !p.last_checked_at || now - Date.parse(p.last_checked_at) > MIN_MANUAL_GAP_MS);
  const { outcomes } = await refreshPrices(due, adapters, fetchWithTimeout, { delayMs: 300, maxPerStore: 40 });
  await save(db, due, outcomes, "manual");
  return json({ checked: due.length, skipped: (data ?? []).length - due.length, failed: outcomes.filter((o) => !o.ok).length });
}

async function collect(req: Request) {
  const given = req.headers.get("x-cron-secret") ?? "";
  const db = rest(SUPABASE_URL, SERVICE_KEY);
  // Segredo do Vault (gerado na migration 0006); CRON_SECRET no ambiente só para testes locais
  const fixed = env("CRON_SECRET");
  const ok = given.length >= 8 && (fixed ? given === fixed : await db.post<boolean>("/rest/v1/rpc/check_price_cron_secret", { p_secret: given }, "return=representation").catch(() => false));
  if (!ok) return json({ error: "Não autorizado" }, 401);
  // "broken" também entra: é assim que a loja volta a "active" quando o site se recupera
  const stores = await db.get<{ id: string }[]>("/rest/v1/stores?select=id&auto_collect=is.true&status=neq.planned");
  const ids = stores.map((s) => s.id).filter((id) => adapters[id]);
  if (!ids.length) return json({ checked: 0 });
  let products: Row[];
  try {
    products = await db.get<Row[]>(
      `/rest/v1/store_products?select=${SELECT},item:grocery_items!inner(monitored)&store_id=in.(${ids.map(enc).join(",")})&item.monitored=is.true&limit=5000`,
    );
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
  const { outcomes, stores: summary } = await refreshPrices(products, adapters, fetchWithTimeout, { delayMs: 500, maxPerStore: 200 });
  await save(db, products, outcomes, "auto");
  for (const s of summary) {
    const ok = s.checked === 0 || s.failed / s.checked < 0.5;
    await db.post("/rest/v1/adapter_runs", { store_id: s.store_id, ok, checked: s.checked, failed: s.failed, error: ok ? null : s.error });
    await db.patch(`/rest/v1/stores?id=eq.${enc(s.store_id)}`, { status: ok ? "active" : "broken" });
  }
  return json({ checked: products.length, stores: summary });
}

async function save(
  db: Rest,
  products: Row[],
  outcomes: Awaited<ReturnType<typeof refreshPrices>>["outcomes"],
  source: "auto" | "manual",
) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const nowIso = new Date().toISOString();
  const snapshots = [];
  for (const o of outcomes) {
    const p = byId.get(o.id);
    if (!p) continue;
    if (o.ok) {
      const r = o.result;
      snapshots.push({
        household_id: p.household_id,
        store_product_id: p.id,
        price: r.price,
        list_price: r.listPrice,
        on_sale: r.onSale,
        unit_price: o.unitPrice,
        available: r.available,
        source,
        collected_at: nowIso,
      });
      await db.patch(`/rest/v1/store_products?id=eq.${p.id}`, {
        last_price: r.price,
        last_list_price: r.listPrice,
        last_available: r.available,
        last_checked_at: nowIso,
        last_error: null,
      });
    } else {
      await db.patch(`/rest/v1/store_products?id=eq.${p.id}`, { last_error: o.error, last_error_at: nowIso });
    }
  }
  for (let i = 0; i < snapshots.length; i += 200) await db.post("/rest/v1/price_snapshots", snapshots.slice(i, i + 200));
}
