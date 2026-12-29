// Edge Function "precos": busca de produtos nas lojas, atualização sob demanda e coleta agendada.
//   POST { action: "search", householdId, storeId, query }       (usuário logado)
//   POST { action: "refresh", householdId, itemId?, storeId? }     (usuário logado; com storeId, em partes: chamar até "pending" zerar)
//   POST { action: "auto", householdId, itemId?, force? }          (usuário logado: escolhe o produto equivalente em cada loja)
//   POST { action: "add_store", householdId, url, name? }          (dono da casa: cadastra loja VTEX pelo link ou registra o pedido)
//   POST { action: "home_check", householdId }                     (usuário logado: confere já o preço dos itens da Casa com link)
//   POST { action: "compare", householdId, receiptId, purchaseId?, force? } (usuário logado: preço de hoje dos itens de um cupom, em partes)
//   POST { action: "collect" } + header x-cron-secret              (pg_cron, 2x por dia)
//   POST { action: "home_collect" } + header x-cron-secret         (pg_cron, 1x por dia: itens da Casa de todas as casas)
import { enc, rest, type Rest } from "../_shared/rest.ts";
import { tausteAdapter } from "../_shared/prices/tauste.ts";
import { confiancaAdapter } from "../_shared/prices/confianca.ts";
import { refreshPrices, type Linked } from "../_shared/prices/collect.ts";
import { AdapterError, type FetchLike, type StoreAdapter } from "../_shared/prices/types.ts";
import { VTEX_STORES, vtexAdapter, vtexStoreOf } from "../_shared/prices/vtex.ts";
import { tendaAdapter } from "../_shared/prices/tenda.ts";
import { paoAdapter } from "../_shared/prices/paodeacucar.ts";
import { assertCep, detectVtex, storeSite } from "../_shared/prices/detect.ts";
import { boughtPack, searchTerms, wantedPack } from "../_shared/prices/pick.ts";
import { canCompare, pickSame, type SamePick } from "../_shared/prices/compare.ts";
import { gather, searchUntil, type FoundOption } from "../_shared/prices/gather.ts";
import { soldByKg } from "../_shared/prices/match.ts";
import { unitPrice, type Pack } from "../_shared/prices/units.ts";
import { priceDrop, readPrice } from "../_shared/product/check.ts";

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
  atacadao: vtexAdapter(VTEX_STORES.atacadao, env("ATACADAO_BASE_URL") || undefined),
  tenda: tendaAdapter(env("TENDA_BASE_URL") || undefined),
  paodeacucar: paoAdapter(env("PAO_API_URL") || undefined),
};

/** Leitores das lojas pedidas: os fixos e os das lojas VTEX cadastradas pelos Ajustes (endereço em stores.config). */
const dynamicAdapters = new Map<string, StoreAdapter>();
async function adaptersFor(db: Rest, ids: string[]): Promise<Record<string, StoreAdapter>> {
  const out: Record<string, StoreAdapter> = {};
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    if (adapters[id]) out[id] = adapters[id];
    else if (dynamicAdapters.has(id)) out[id] = dynamicAdapters.get(id)!;
    else if (/^[a-z0-9-]{2,40}$/.test(id)) missing.push(id);
  }
  if (missing.length) {
    const rows = await db
      .get<{ id: string; name: string; platform: string | null; config: { base?: string; checkout?: string; sc?: string } | null }[]>(
        `/rest/v1/stores?select=id,name,platform,config&id=in.(${missing.map(enc).join(",")})`,
      )
      .catch(() => []);
    for (const r of rows) {
      const store = vtexStoreOf(r);
      if (!store) continue;
      const a = vtexAdapter(store);
      dynamicAdapters.set(r.id, a);
      out[r.id] = a;
    }
  }
  return out;
}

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
    return await fetch(url, { method: init?.method ?? "GET", body: init?.body, headers: init?.headers, signal: ctrl.signal, redirect: "follow" });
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
  if (body.action === "home_collect") return homeCollect(req);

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
  if (body.action === "refresh") return refresh(db, householdId, body.itemId ? String(body.itemId) : null, body.force === true, body.storeId ? String(body.storeId) : null);
  if (body.action === "auto") return auto(db, householdId, body.itemId ? String(body.itemId) : null, body.force === true);
  if (body.action === "add_store") return addStore(db, householdId, String(body.url ?? ""), String(body.name ?? ""));
  if (body.action === "home_check") return json(await checkHome(db, householdId, null, 15, 30 * 60 * 1000));
  if (body.action === "compare") return compare(db, householdId, String(body.receiptId ?? ""), body.purchaseId ? String(body.purchaseId) : null, body.force === true);
  return json({ error: "Ação desconhecida" }, 400);
});

async function search(db: Rest, householdId: string, storeId: string, query: string) {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return json({ error: "Digite o que procurar" }, 400);
  const adapter = (await adaptersFor(db, [storeId]))[storeId];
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

// ---------- Comparativo de um cupom: o mesmo produto hoje em cada loja da casa ----------
// Roda em partes (poucos itens por chamada) para caber no tempo da função; o app chama de novo até "remaining" zerar.
const COMPARE_BATCH = 6;
const COMPARE_FRESH_MS = 6 * 60 * 60 * 1000;

type ComparePurchase = {
  id: string;
  item_name: string;
  brand: string | null;
  variety: string | null;
  pack_qty: number | null;
  pack_unit: "g" | "ml" | "un" | null;
  unit: string | null;
  ean: string | null;
  quotes: { store_id: string; checked_at: string }[];
};

const purchaseOf = (p: ComparePurchase) => {
  const pack = p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : null;
  return { product: p.item_name, brand: p.brand, variety: p.variety, ean: p.ean, pack, byWeight: !pack && /^(kg|g)$/i.test(p.unit ?? "") };
};

async function compare(db: Rest, householdId: string, receiptId: string, purchaseId: string | null, force: boolean) {
  if (!/^[0-9a-f-]{36}$/i.test(receiptId) || (purchaseId && !/^[0-9a-f-]{36}$/i.test(purchaseId))) return json({ error: "Cupom inválido" }, 400);
  const [all, stores] = await Promise.all([
    db.get<ComparePurchase[]>(
      `/rest/v1/purchases?select=id,item_name,brand,variety,pack_qty,pack_unit,unit,ean,quotes:purchase_quotes(store_id,checked_at)&household_id=eq.${householdId}&receipt_id=eq.${receiptId}${purchaseId ? `&id=eq.${purchaseId}` : ""}&order=created_at&limit=300`,
    ),
    db.get<{ store_id: string; location: string | null }[]>(`/rest/v1/household_stores?select=store_id,location&household_id=eq.${householdId}&location=not.is.null`),
  ]).catch(() => [null, null] as const);
  if (!all || !stores) return json({ error: "Não deu para ler o cupom" }, 500);
  const ads = await adaptersFor(db, stores.map((s) => s.store_id));
  const usable = stores.filter((s) => ads[s.store_id]);
  if (!usable.length) return json({ error: "Escolha as lojas e a unidade de cada uma em Ajustes", code: "no_stores" }, 400);

  // Sem marca ou tamanho (ou taxa): não busca nada; a tela pede para completar
  const purchases = all.filter((p) => canCompare(purchaseOf(p)));
  // Itens que mudaram e não dão mais para comparar: tira o preço antigo
  const stale = all.filter((p) => !canCompare(purchaseOf(p)) && p.quotes.length).map((p) => p.id);
  if (stale.length) await db.del(`/rest/v1/purchase_quotes?purchase_id=in.(${stale.join(",")})`).catch(() => {});

  const startedAt = Date.now();
  const fresh = (p: ComparePurchase) =>
    !force && usable.every((s) => p.quotes.some((q) => q.store_id === s.store_id && startedAt - Date.parse(q.checked_at) < COMPARE_FRESH_MS));
  const due = purchases.filter((p) => !fresh(p));
  // force vale só para a primeira leva: as próximas chamadas seguem de onde pararam
  const batch = due.slice(0, COMPARE_BATCH);
  const nowIso = new Date().toISOString();
  const rows: Record<string, unknown>[] = [];
  await Promise.all(
    usable.map(async (s) => {
      for (const p of batch) {
        const want = purchaseOf(p);
        const base = searchTerms(p.item_name, p.variety);
        const tries = [...new Set([searchTerms(base, p.brand), searchTerms(p.item_name, p.brand), base])];
        let found: SamePick | null;
        try {
          found = await searchUntil({ id: s.store_id, location: s.location!, adapter: ads[s.store_id] }, tries, fetchWithTimeout, (list) => pickSame(list, want));
        } catch {
          continue; // loja fora do ar: tenta de novo na próxima vez
        }
        const c = found?.candidate;
        rows.push({
          household_id: householdId,
          purchase_id: p.id,
          store_id: s.store_id,
          name: c?.name.slice(0, 300) ?? null,
          brand: c?.brand?.slice(0, 120) ?? null,
          pack_qty: found?.pack?.qty ?? null,
          pack_unit: found?.pack?.unit ?? null,
          price: found?.price ?? null,
          list_price: c?.listPrice ?? null,
          on_sale: c?.onSale ?? false,
          url: c?.url && /^https:\/\//i.test(c.url) ? c.url : null,
          basis: found?.basis ?? null,
          note: found?.note?.slice(0, 120) ?? null,
          ean: c?.ean ?? null,
          differences: found?.differences.slice(0, 6) ?? null,
          checked_at: nowIso,
        });
      }
    }),
  );
  if (rows.length) {
    try {
      await db.post("/rest/v1/purchase_quotes?on_conflict=purchase_id,store_id", rows, "resolution=merge-duplicates,return=minimal");
    } catch {
      return json({ error: "Não deu para salvar o comparativo" }, 500);
    }
  }
  const remaining = due.length - batch.length;
  if (remaining === 0 && !purchaseId) await db.patch(`/rest/v1/receipts?id=eq.${receiptId}&household_id=eq.${householdId}`, { quoted_at: nowIso }).catch(() => {});
  return json({ checked: batch.length, remaining, total: purchases.length });
}

type Row = Linked & { household_id: string; last_checked_at?: string | null };

/** Produtos por chamada ao sincronizar um mercado: cabe no tempo da função. */
const STORE_BATCH = 25;
/** Lojas que demoram a montar a página: dois produtos por vez quando alguém pede a sincronização. As outras seguem um por vez. */
const STORE_PARALLEL: Record<string, number> = { tauste: 2 };

async function refresh(db: Rest, householdId: string, itemId: string | null, force: boolean, storeId: string | null) {
  if (itemId && !/^[0-9a-f-]{36}$/i.test(itemId)) return json({ error: "Item inválido" }, 400);
  let data: Row[];
  try {
    data = await db.get<Row[]>(
      `/rest/v1/store_products?select=${SELECT}&household_id=eq.${householdId}${itemId ? `&item_id=eq.${itemId}` : ""}${storeId ? `&store_id=eq.${enc(storeId)}` : ""}&order=last_checked_at.asc.nullsfirst&limit=${itemId ? 20 : storeId ? 500 : 200}`,
    );
  } catch {
    return json({ error: "Não deu para ler os produtos" }, 500);
  }
  const now = Date.now();
  const all = (data ?? []).filter((p) => (force && itemId) || !p.last_checked_at || now - Date.parse(p.last_checked_at) > MIN_MANUAL_GAP_MS);
  const due = storeId ? all.slice(0, STORE_BATCH) : all;
  const ads = await adaptersFor(db, due.map((p) => p.store_id));
  const { outcomes, refused } = await refreshPrices(due, ads, fetchWithTimeout, { delayMs: 300, maxPerStore: 40, parallel: storeId ? STORE_PARALLEL[storeId] : undefined });
  await save(db, due, outcomes, "manual");
  // Guarda o que já veio e para: o app mostra que não deu, em vez de insistir com a loja
  if (refused) return json({ error: "A loja pediu para esperar. Tente mais tarde." }, 503);
  return json({ checked: due.length, pending: all.length - due.length, skipped: (data ?? []).length - all.length, failed: outcomes.filter((o) => !o.ok).length });
}

async function cronOk(req: Request, db: Rest) {
  const given = req.headers.get("x-cron-secret") ?? "";
  const fixed = env("CRON_SECRET");
  return given.length >= 8 && (fixed ? given === fixed : await db.post<boolean>("/rest/v1/rpc/check_price_cron_secret", { p_secret: given }, "return=representation").catch(() => false));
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
  const ads = await adaptersFor(db, stores.map((s) => s.id));
  const ids = stores.map((s) => s.id).filter((id) => ads[id]);
  if (!ids.length) return json({ checked: 0 });
  let products: Row[];
  try {
    products = await db.get<Row[]>(
      `/rest/v1/store_products?select=${SELECT},item:grocery_items!inner(monitored)&store_id=in.(${ids.map(enc).join(",")})&item.monitored=is.true&limit=5000`,
    );
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
  const { outcomes, stores: summary } = await refreshPrices(products, ads, fetchWithTimeout, { delayMs: 500, maxPerStore: 200 });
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

// ---------- Escolha automática: o mesmo produto em cada loja ----------
// As lojas são olhadas juntas (_shared/prices/lineup.ts): vale o produto que existe igual em mais lojas e, onde falta, o mais
// parecido; entre opções equivalentes, a mais barata.
// A busca nas lojas só roda quando alguém da casa pede (ligar o automático, abrir o item ou "Atualizar tudo");
// a coleta agendada só atualiza o preço do produto já escolhido.
type AutoItem = {
  id: string;
  name: string;
  price_query: string | null;
  quantity: number | null;
  unit: string | null;
  preferred_brand: string | null;
  variety: string | null;
  pack_qty: number | null;
  pack_unit: Pack["unit"] | null;
  brand_trusted: boolean | null;
  accepted_brands: string[] | null;
  auto_checked_at: string | null;
  monitored: boolean;
};
const AUTO_BATCH = 8;
const AUTO_GAP_MS = 6 * 60 * 60 * 1000;
const AUTO_GAP_ITEM_MS = 10 * 60 * 1000;

async function auto(db: Rest, householdId: string, itemId: string | null, force: boolean) {
  if (itemId && !/^[0-9a-f-]{36}$/i.test(itemId)) return json({ error: "Item inválido" }, 400);
  const items = await db.get<AutoItem[]>(
    `/rest/v1/grocery_items?select=id,name,price_query,quantity,unit,preferred_brand,variety,pack_qty,pack_unit,brand_trusted,accepted_brands,auto_checked_at,monitored&household_id=eq.${householdId}&auto_price=is.true${itemId ? `&id=eq.${itemId}` : ""}&order=on_list.desc,auto_checked_at.asc.nullsfirst&limit=${itemId ? 1 : 200}`,
  );
  const now = Date.now();
  const gap = itemId ? AUTO_GAP_ITEM_MS : AUTO_GAP_MS;
  // Lotes pequenos para caber no tempo da função; a lista do mercado chama de novo enquanto houver itens pendentes
  const due = items.filter((i) => force || !i.auto_checked_at || now - Date.parse(i.auto_checked_at) > gap).slice(0, AUTO_BATCH);
  const linkedStores = await db.get<{ store_id: string; location: string | null; store: { status: string } | null }[]>(
    `/rest/v1/household_stores?select=store_id,location,store:stores(status)&household_id=eq.${householdId}`,
  );
  const ads = await adaptersFor(db, linkedStores.map((s) => s.store_id));
  const stores = linkedStores.filter((s) => s.location && ads[s.store_id] && s.store?.status !== "planned");

  const results: { itemId: string; storeId: string; status: "picked" | "same" | "none" | "error"; name?: string; error?: string }[] = [];
  const nowIso = new Date().toISOString();
  type Saved = { id: string; store_id: string; external_id: string; name: string; brand: string | null; pack_qty: number | null; pack_unit: Pack["unit"] | null; last_price: number | null; last_available: boolean | null; auto: boolean; is_similar: boolean };
  for (const item of due) {
    const base = (item.price_query?.trim() || item.name).slice(0, 80);
    // Marca e tipo (em geral, os do cupom) são a referência: buscam primeiro e escolhem a base; onde faltam, entra um similar
    const product = searchTerms(base, null);
    const typed = searchTerms(product, item.variety);
    // Marca sem confiança não vem na frente: vale o produto, de qualquer marca
    const brand = item.brand_trusted === false ? null : item.preferred_brand;
    const saved = await db.get<Saved[]>(
      `/rest/v1/store_products?select=id,store_id,external_id,name,brand,pack_qty,pack_unit,last_price,last_available,auto,is_similar&item_id=eq.${item.id}&order=created_at`,
    );
    const current = saved.filter((p) => p.auto);
    // Sem tamanho no item, vale o da última compra: sem isso, o pacote de 5 kg ganha pelo preço do quilo
    const size: Pack | null = item.pack_qty && item.pack_unit ? { qty: Number(item.pack_qty), unit: item.pack_unit } : wantedPack(item.quantity, item.unit);
    const [last] = size ? [] : await db.get<Parameters<typeof boughtPack>[0][]>(
      `/rest/v1/purchases?select=quantity,unit,pack_qty,pack_unit&household_id=eq.${householdId}&item_id=eq.${item.id}&order=purchased_at.desc,created_at.desc&limit=1`,
    );
    // Loja onde a pessoa vinculou um produto à mão: a escolha dela fica e vira a base da comparação
    // Similar escolhido à mão também fica, mas não puxa os outros mercados para perto dele: a marca da casa vem primeiro
    const chosen = new Set(saved.filter((p) => !p.auto).map((p) => p.store_id));
    const pinned = new Map<string, FoundOption[]>();
    for (const p of saved) {
      if (p.auto || p.is_similar) continue;
      const option: FoundOption = {
        externalId: p.external_id, name: p.name, brand: p.brand, url: null, imageUrl: null, listPrice: null, onSale: false,
        price: p.last_price == null ? null : Number(p.last_price), available: p.last_available !== false,
        pack: p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : null, pinned: true,
      };
      pinned.set(p.store_id, [...(pinned.get(p.store_id) ?? []), option]);
    }
    const searched = stores.filter((s) => !chosen.has(s.store_id));
    const { lineup, failed } = await gather(
      searched.map((s) => ({ id: s.store_id, location: s.location!, adapter: ads[s.store_id] })),
      {
        product,
        variety: item.variety,
        brand,
        accepted: item.accepted_brands ?? [],
        size,
        usual: boughtPack(last),
        tries: [...new Set([searchTerms(typed, brand), searchTerms(product, brand), typed, product])],
      },
      fetchWithTimeout,
      { pinned, isCurrent: (storeId, externalId) => current.some((p) => p.store_id === storeId && p.external_id === externalId) },
    );
    let linked = false;
    await Promise.all(searched.map(async (st) => {
      try {
        if (failed.has(st.store_id)) {
          results.push({ itemId: item.id, storeId: st.store_id, status: "error", error: failed.get(st.store_id) });
          return;
        }
        const pick = lineup?.stores.get(st.store_id);
        const mine = current.filter((c) => c.store_id === st.store_id);
        if (!pick) {
          for (const old of mine) await db.del(`/rest/v1/store_products?id=eq.${old.id}`);
          results.push({ itemId: item.id, storeId: st.store_id, status: "none" });
          return;
        }
        const c = pick.option;
        // Preço do kg: guarda 1 kg como tamanho. Peso estimado de uma unidade não é tamanho da embalagem
        const pack: Pack | null = c.pack ?? (soldByKg(c.name) ? { qty: 1000, unit: "g" } : null);
        const last = { is_similar: pick.match.level === "similar", last_price: c.price, last_list_price: c.listPrice, last_available: c.available, ean: c.ean ?? null, last_checked_at: nowIso, last_error: null };
        let spId = mine.find((m) => m.external_id === c.externalId)?.id ?? null;
        for (const old of mine) if (old.id !== spId) await db.del(`/rest/v1/store_products?id=eq.${old.id}`);
        if (spId) {
          await db.patch(`/rest/v1/store_products?id=eq.${spId}`, last);
        } else {
          // Se a pessoa já tinha vinculado esse mesmo produto à mão, ele passa a ser o automático
          const manual = await db.get<{ id: string }[]>(
            `/rest/v1/store_products?select=id&item_id=eq.${item.id}&store_id=eq.${enc(st.store_id)}&external_id=eq.${enc(c.externalId)}`,
          );
          if (manual[0]) {
            spId = manual[0].id;
            await db.patch(`/rest/v1/store_products?id=eq.${spId}`, { ...last, auto: true });
          } else {
            const ins = await db.post<{ id: string }[]>(
              "/rest/v1/store_products",
              {
                household_id: householdId,
                item_id: item.id,
                store_id: st.store_id,
                location: st.location,
                external_id: c.externalId,
                name: c.name.slice(0, 300),
                brand: c.brand,
                url: c.url && /^https:\/\//i.test(c.url) ? c.url : null,
                image_url: c.imageUrl && /^https:\/\//i.test(c.imageUrl) ? c.imageUrl : null,
                pack_qty: pack?.qty ?? null,
                pack_unit: pack?.unit ?? null,
                auto: true,
                ...last,
              },
              "return=representation",
            );
            spId = ins[0].id;
          }
        }
        await db.post("/rest/v1/price_snapshots", {
          household_id: householdId,
          store_product_id: spId,
          price: c.price,
          list_price: c.listPrice,
          on_sale: c.onSale,
          unit_price: unitPrice(c.price, pack)?.value ?? null,
          available: c.available,
          source: "manual",
          collected_at: nowIso,
        });
        linked = true;
        results.push({ itemId: item.id, storeId: st.store_id, status: mine.some((m) => m.id === spId) ? "same" : "picked", name: c.name });
      } catch {
        results.push({ itemId: item.id, storeId: st.store_id, status: "error", error: "Não deu para salvar o preço" });
      }
    }));
    await db.patch(`/rest/v1/grocery_items?id=eq.${item.id}`, { auto_checked_at: nowIso });
    // Com produto escolhido, o item entra na coleta agendada e nos alertas (até o limite de 80 por casa)
    if (linked && !item.monitored) await db.patch(`/rest/v1/grocery_items?id=eq.${item.id}`, { monitored: true }).catch(() => {});
  }
  const pending = items.filter((i) => !due.includes(i) && (!i.auto_checked_at || now - Date.parse(i.auto_checked_at) > gap)).length;
  return json({ checked: due.length, skipped: items.length - due.length - pending, pending, results });
}

// ---------- Adicionar supermercado pelo link (Ajustes) ----------
// Loja VTEX: entra no catálogo do app na hora (testa a busca, a entrega no CEP e onde fica o carrinho).
// Outra plataforma: fica registrada como pedido, com o link, para um leitor ser escrito.
async function addStore(db: Rest, householdId: string, url: string, givenName: string) {
  const owner = await db.post<boolean>("/rest/v1/rpc/is_owner", { hid: householdId }, "return=representation").catch(() => false);
  if (!owner) return json({ error: "Só o dono da casa adiciona supermercados" }, 403);
  const site = storeSite(url);
  if (!site) return json({ error: "Cole o link do site do supermercado (https://…)" }, 400);
  const name = givenName.trim().replace(/\s+/g, " ").slice(0, 40) || site.name;
  const house = (await db.get<{ cep: string | null; city: string | null }[]>(`/rest/v1/households?select=cep,city&id=eq.${householdId}`))[0];
  let cep: string;
  try {
    cep = assertCep(house?.cep);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
  const found = await detectVtex(site, cep, fetchWithTimeout);
  if (!found.vtex) {
    await db.post("/rest/v1/store_requests", { household_id: householdId, store_name: name, city: house?.city ?? null, url: site.origin });
    return json({ status: "requested", name });
  }
  const service = rest(SUPABASE_URL, SERVICE_KEY);
  // Mesmo site já cadastrado (por esta ou outra casa): usa o mesmo registro
  const same = await service.get<{ id: string; name: string }[]>(`/rest/v1/stores?select=id,name&website=eq.${enc(site.origin)}`);
  let storeId = same[0]?.id;
  if (!storeId) {
    storeId = adapters[site.id] ? `${site.id}-site` : site.id;
    const taken = await service.get<{ id: string }[]>(`/rest/v1/stores?select=id&id=eq.${enc(storeId)}`);
    if (taken.length) storeId = `${storeId}-${Math.random().toString(36).slice(2, 6)}`;
    await service.post("/rest/v1/stores", {
      id: storeId,
      name,
      website: site.origin,
      platform: "vtex",
      adapter: "vtex",
      cities: ["Todo o Brasil (pelo CEP)"],
      status: "active",
      locations: [],
      auto_collect: false,
      config: { base: site.origin, checkout: found.checkout, sc: "1" },
    });
  }
  // A casa passa a usar a loja, com o CEP da casa como unidade (o dono pode trocar nos Ajustes)
  await db
    .post("/rest/v1/household_stores", { household_id: householdId, store_id: storeId, location: cep }, "return=minimal,resolution=ignore-duplicates")
    .catch(() => {});
  return json({ status: "added", storeId, name: same[0]?.name ?? name, delivers: found.delivers });
}

// ---------- Itens da Casa com link: conferência do preço ----------
// Uma vez por dia (pg_cron) para todas as casas, ou na hora pelo botão "Conferir preços" (só a casa de quem pede).
// Atualiza o preço estimado e guarda o anterior; na conferência diária, avisa quando baixa (alerta + push).
type HomeRow = {
  id: string;
  household_id: string;
  name: string;
  brand: string | null;
  store_url: string;
  store_name: string | null;
  estimated_price: number | null;
};

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function checkHome(db: Rest, householdId: string | null, alerts: Rest | null, limit: number, gapMs: number) {
  const cutoff = new Date(Date.now() - gapMs).toISOString();
  let rows: HomeRow[];
  try {
    rows = await db.get<HomeRow[]>(
      `/rest/v1/home_items?select=id,household_id,name,brand,store_url,store_name,estimated_price&status=eq.a_comprar&store_url=not.is.null${householdId ? `&household_id=eq.${householdId}` : ""}&or=(price_checked_at.is.null,price_checked_at.lt.${enc(cutoff)})&order=price_checked_at.asc.nullsfirst&limit=${limit}`,
    );
  } catch {
    return { error: "Não deu para ler os itens da casa" };
  }
  const nowIso = new Date().toISOString();
  let checked = 0, changed = 0, drops = 0, failed = 0;
  for (const [i, r] of rows.entries()) {
    if (i) await new Promise((res) => setTimeout(res, 500));
    const got = await readPrice(r.store_url);
    checked++;
    if (got.price == null) {
      failed++;
      await db.patch(`/rest/v1/home_items?id=eq.${r.id}`, { price_checked_at: nowIso, price_error: (got.error ?? "").slice(0, 200) || null }).catch(() => {});
      continue;
    }
    const old = r.estimated_price != null ? Number(r.estimated_price) : null;
    const patch: Record<string, unknown> = { price_checked_at: nowIso, price_read_at: nowIso, price_error: null };
    if (old !== got.price) {
      patch.estimated_price = got.price;
      patch.previous_price = old;
      changed++;
    }
    await db.patch(`/rest/v1/home_items?id=eq.${r.id}`, patch).catch(() => {});
    const d = priceDrop(old, got.price);
    if (d.drop && alerts && old != null) {
      drops++;
      const name = [r.brand, r.name].filter(Boolean).join(" ").slice(0, 80);
      await alerts
        .post(
          "/rest/v1/alerts",
          {
            household_id: r.household_id,
            kind: "home_price_down",
            title: `Baixou: ${name}`,
            body: `De ${brl(old)} para ${brl(got.price)}${r.store_name ? ` em ${r.store_name}` : ""} (−${d.pct}%).`,
            url: "/casa",
            price: got.price,
            ref_price: old,
            pct: d.pct,
            dedupe_key: `home:${r.id}:${got.price}`,
          },
          "return=minimal,resolution=ignore-duplicates",
        )
        .catch(() => {});
    }
  }
  return { checked, changed, drops, failed, pending: rows.length === limit };
}

async function homeCollect(req: Request) {
  const db = rest(SUPABASE_URL, SERVICE_KEY);
  if (!(await cronOk(req, db))) return json({ error: "Não autorizado" }, 401);
  return json(await checkHome(db, null, db, 40, 20 * 60 * 60 * 1000));
}
