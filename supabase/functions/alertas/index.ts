// Edge Function "alertas": push no celular.
//   POST { action: "public_key" }                  (usuário logado) chave pública do Web Push
//   POST { action: "test" }                        (usuário logado) manda um aviso de teste para os aparelhos da pessoa
//   POST { action: "dispatch" } + x-cron-secret    (pg_cron) gera os alertas e envia os pendentes
import { rest, RestError, type Rest } from "../_shared/rest.ts";
import { allowedEndpoint, generateVapidKeys, sendPush, type VapidKeys } from "../_shared/push/webpush.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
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
const SUBJECT = env("VAPID_SUBJECT") || "https://casa-app-five-delta.vercel.app";
// Só para testes locais: servidor de push falso
const EXTRA_ORIGINS = env("PUSH_TEST_ORIGINS").split(",").filter(Boolean);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const service = () => rest(SUPABASE_URL, SERVICE_KEY);

let cachedKeys: VapidKeys | null = null;
async function vapidKeys(db: Rest): Promise<VapidKeys> {
  if (cachedKeys) return cachedKeys;
  const read = async () => {
    const rows = await db.post<{ public_key: string | null; private_jwk: string | null }[]>("/rest/v1/rpc/vapid_keys", {}, "return=representation");
    const r = rows?.[0];
    return r?.public_key && r.private_jwk ? { publicKey: r.public_key, privateJwk: JSON.parse(r.private_jwk) as JsonWebKey } : null;
  };
  let keys = await read();
  if (!keys) {
    const fresh = await generateVapidKeys();
    await db.post("/rest/v1/rpc/save_vapid_keys", { p_public: fresh.publicKey, p_private_jwk: JSON.stringify(fresh.privateJwk) }, "return=representation");
    keys = await read();
  }
  if (!keys) throw new Error("Sem chaves do Web Push");
  cachedKeys = keys;
  return keys;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Pedido inválido" }, 400);
  }

  if (body.action === "dispatch") return dispatch(req);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Entre na sua conta" }, 401);
  let userId: string;
  try {
    userId = (await rest(SUPABASE_URL, ANON_KEY, token).get<{ id: string }>("/auth/v1/user")).id;
  } catch {
    return json({ error: "Entre na sua conta" }, 401);
  }

  try {
    if (body.action === "public_key") return json({ publicKey: (await vapidKeys(service())).publicKey });
    if (body.action === "test") return test(userId);
  } catch (e) {
    console.error(e);
    return json({ error: "Não deu para preparar os avisos. Tente de novo." }, 500);
  }
  return json({ error: "Ação desconhecida" }, 400);
});

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };

async function deliver(db: Rest, keys: VapidKeys, sub: Sub, msg: { title: string; body: string; url: string }) {
  if (!allowedEndpoint(sub.endpoint, EXTRA_ORIGINS)) {
    await db.patch(`/rest/v1/push_subscriptions?id=eq.${sub.id}`, { fail_count: 99 });
    return false;
  }
  try {
    const r = await sendPush(sub, msg, keys, SUBJECT);
    if (r.gone) await db.post(`/rest/v1/rpc/drop_push_subscription`, { p_id: sub.id }).catch(() => {});
    else if (r.ok) await db.patch(`/rest/v1/push_subscriptions?id=eq.${sub.id}`, { last_ok_at: new Date().toISOString(), fail_count: 0 });
    else await db.post(`/rest/v1/rpc/push_failed`, { p_id: sub.id }).catch(() => {});
    return r.ok;
  } catch (e) {
    console.error("push", (e as Error).message);
    await db.post(`/rest/v1/rpc/push_failed`, { p_id: sub.id }).catch(() => {});
    return false;
  }
}

async function test(userId: string) {
  const db = service();
  const subs = await db.get<Sub[]>(`/rest/v1/push_subscriptions?select=id,endpoint,p256dh,auth&user_id=eq.${userId}`);
  if (!subs.length) return json({ error: "Nenhum aparelho com avisos ligados" }, 400);
  const keys = await vapidKeys(db);
  let sent = 0;
  for (const s of subs) if (await deliver(db, keys, s, { title: "Casa", body: "Avisos ligados neste aparelho.", url: "/alertas" })) sent++;
  return json({ sent, devices: subs.length });
}

async function dispatch(req: Request) {
  const given = req.headers.get("x-cron-secret") ?? "";
  const db = service();
  const ok =
    given.length >= 8 &&
    (await db.post<boolean>("/rest/v1/rpc/check_price_cron_secret", { p_secret: given }, "return=representation").catch(() => false));
  if (!ok) return json({ error: "Não autorizado" }, 401);
  try {
    const created = await db.post<number>("/rest/v1/rpc/generate_alerts", {}, "return=representation");
    const pending = await db.post<(Sub & { alert_id: string; title: string; body: string; url: string; subscription_id: string })[]>(
      "/rest/v1/rpc/pending_pushes",
      {},
      "return=representation",
    );
    let sent = 0;
    let failed = 0;
    if (pending.length) {
      const keys = await vapidKeys(db);
      for (const p of pending) {
        const okSend = await deliver(db, keys, { id: p.subscription_id, endpoint: p.endpoint, p256dh: p.p256dh, auth: p.auth }, { title: p.title, body: p.body, url: p.url });
        if (okSend) sent++;
        else failed++;
      }
    }
    // Alertas sem ninguém para receber também ficam como processados (aparecem na tela Alertas)
    await db.post("/rest/v1/rpc/mark_alerts_pushed", {});
    return json({ created, sent, failed });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof RestError ? e.message : "Falha ao enviar alertas" }, 500);
  }
}
