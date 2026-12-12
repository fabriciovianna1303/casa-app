/**
 * Fase 6: alertas e push. Rode com: npm run test:db (Supabase local)
 * A parte da Edge Function precisa de `npx supabase functions serve --env-file` com
 * PUSH_TEST_ORIGINS=http://<gateway docker>:4030 e o segredo da agenda "teste-cron" no Vault local.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockPush } from "./e2e/mock-push.mjs";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = Boolean(ANON && SECRET);
const fn = process.env.TEST_FUNCTIONS !== "0";
const stamp = Date.now();
const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

async function userClient(name: string) {
  const admin = createClient(URL, SECRET, { auth: { persistSession: false } });
  const email = `${name}-f6-${stamp}@teste.local`;
  await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: "senha-forte-123" });
  return { c, id: data.user!.id };
}

const dispatch = () =>
  fetch(`${URL}/functions/v1/alertas`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-cron-secret": "teste-cron" },
    body: JSON.stringify({ action: "dispatch" }),
  }).then((r) => r.json());

describe.skipIf(!run)("banco: alertas", () => {
  let ana: { c: SupabaseClient; id: string };
  let bia: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let admin: SupabaseClient;
  let house: string;
  let item: string;
  let sp: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let push: any;

  beforeAll(async () => {
    admin = createClient(URL, SECRET, { auth: { persistSession: false } });
    ana = await userClient("ana");
    bia = await userClient("bia");
    caio = await userClient("caio");
    house = (await ana.c.rpc("create_household", { p_name: "Casa F6" })).data as string;
    await admin.from("members").insert({ household_id: house, user_id: bia.id, role: "member" });
    const { data } = await ana.c.rpc("add_grocery_item", { p_household: house, p_name: `Café ${stamp}`, p_section: null, p_quantity: null, p_unit: null });
    item = (data as { id: string }).id;
    await ana.c.from("grocery_items").update({ monitored: true }).eq("id", item);
    await ana.c.from("household_stores").insert({ household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" });
    const ins = await ana.c
      .from("store_products")
      .insert({ household_id: house, item_id: item, store_id: "confianca", location: "ConfiancaSorocaba", external_id: `cafe${stamp}`, name: "Café 500g" })
      .select("id")
      .single();
    expect(ins.error).toBeNull();
    sp = ins.data!.id;
    if (fn) push = await startMockPush(4030);
  });
  afterAll(() => push?.close());

  it("aparelho: cadastra pelo RPC, só o dono vê, e troca de dono no mesmo navegador", async () => {
    const ep = { p_endpoint: `https://fcm.googleapis.com/fcm/send/x${stamp}`, p_p256dh: "B".padEnd(87, "A"), p_auth: "AAAAAAAAAAAAAAAAAAAAAA" };
    expect((await caio.c.rpc("register_push", ep)).error).toBeNull();
    expect((await ana.c.from("push_subscriptions").select("id").eq("endpoint", ep.p_endpoint)).data).toHaveLength(0);
    expect((await ana.c.rpc("register_push", ep)).error).toBeNull();
    expect((await caio.c.from("push_subscriptions").select("id").eq("endpoint", ep.p_endpoint)).data).toHaveLength(0);
    expect((await ana.c.from("push_subscriptions").select("id").eq("endpoint", ep.p_endpoint)).data).toHaveLength(1);
    await ana.c.from("push_subscriptions").delete().eq("endpoint", ep.p_endpoint);
    const bad = await ana.c.from("push_subscriptions").insert({ endpoint: "https://x/y", p256dh: "curto", auth: "a" });
    expect(bad.error).not.toBeNull();
  });

  it("geração e envio são só do servidor; limite só o dono muda", async () => {
    expect((await ana.c.rpc("generate_alerts")).error).not.toBeNull();
    expect((await ana.c.rpc("pending_pushes")).error).not.toBeNull();
    expect((await ana.c.rpc("vapid_keys")).error).not.toBeNull();
    expect((await bia.c.rpc("set_alert_threshold", { p_household: house, p_threshold: 10 })).error).not.toBeNull();
    expect((await ana.c.rpc("set_alert_threshold", { p_household: house, p_threshold: 5 })).error).toBeNull();
    expect((await caio.c.from("alert_prefs").insert({ household_id: house, price: false })).error).not.toBeNull();
  });

  it.skipIf(!fn)("alerta de preço (>= 5%) e do Salem chegam cifrados nos aparelhos, uma vez só", async () => {
    // Ana: celular e computador; Bia desligou alertas de preço
    for (const [who, dev] of [[ana, "ana-iphone"], [ana, "ana-mac"], [bia, "bia-iphone"]] as const) {
      const d = await push.device(dev);
      expect((await who.c.rpc("register_push", { p_endpoint: d.endpoint, p_p256dh: d.p256dh, p_auth: d.auth, p_device: dev })).error).toBeNull();
    }
    expect((await bia.c.from("alert_prefs").insert({ household_id: house, price: false })).error).toBeNull();

    await ana.c.from("purchases").insert({ household_id: house, item_id: item, item_name: "Café", price_paid: 30, store_name: "Confiança", purchased_at: "2026-11-20" });
    await admin.from("store_products").update({ last_price: 26.9, last_checked_at: new Date().toISOString(), last_available: true }).eq("id", sp);
    const pet = (await ana.c.from("pets").insert({ household_id: house, name: "Salem" }).select("id").single()).data!.id;
    const ev = await ana.c.from("pet_events").insert({ household_id: house, pet_id: pet, kind: "vacina", title: "V4", event_date: "2025-12-14", next_date: today, remind_days: 7 });
    expect(ev.error).toBeNull();

    const r = await dispatch();
    expect(r.created).toBeGreaterThanOrEqual(2);
    const mine = push.received.filter((m: { device: string }) => m.device.startsWith("ana") || m.device.startsWith("bia"));
    expect(mine.filter((m: { error?: string }) => m.error)).toEqual([]);
    const titles = (dev: string) => mine.filter((m: { device: string }) => m.device === dev).map((m: { title: string }) => m.title).sort();
    expect(titles("ana-iphone")).toEqual([`Café ${stamp}: caiu 10,3%`, "Salem: V4"]);
    expect(titles("ana-mac")).toEqual(titles("ana-iphone"));
    expect(titles("bia-iphone")).toEqual(["Salem: V4"]);
    const price = mine.find((m: { title: string }) => m.title.includes("caiu"));
    expect(price.body).toBe("R$ 26,90 no Confiança. Vocês pagaram R$ 30,00 em 20/11.");
    expect(price.url).toBe("/mercado/precos");

    // Mesma situação: nada de novo
    const before = push.received.length;
    await dispatch();
    expect(push.received.length).toBe(before);

    // A outra casa não vê; membros veem na tela de alertas
    expect((await caio.c.from("alerts").select("id").eq("household_id", house)).data).toHaveLength(0);
    expect((await bia.c.from("alerts").select("kind").eq("household_id", house).order("kind")).data!.map((a) => a.kind)).toEqual(["pet_due", "price_down"]);
  });

  it.skipIf(!fn)("variação abaixo do limite não avisa; preço novo avisa de novo", async () => {
    await admin.from("store_products").update({ last_price: 29, last_checked_at: new Date().toISOString() }).eq("id", sp);
    expect((await dispatch()).created).toBe(0);
    await admin.from("store_products").update({ last_price: 33.5 }).eq("id", sp);
    const before = push.received.length;
    expect((await dispatch()).created).toBe(1);
    const novos = push.received.slice(before).map((m: { title: string }) => m.title);
    expect(novos).toEqual([`Café ${stamp}: subiu 11,7%`, `Café ${stamp}: subiu 11,7%`]);
  });

  it.skipIf(!fn)("aparelho que sumiu (410) é removido; teste manda só para a pessoa", async () => {
    const t = await ana.c.functions.invoke("alertas", { body: { action: "test" } });
    expect(t.data).toMatchObject({ sent: 2, devices: 2 });
    push.state.status = 410;
    await ana.c.functions.invoke("alertas", { body: { action: "test" } });
    push.state.status = 201;
    expect((await ana.c.from("push_subscriptions").select("id")).data).toHaveLength(0);
    const k = await bia.c.functions.invoke("alertas", { body: { action: "public_key" } });
    expect(k.data.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    expect((await bia.c.rpc("vapid_public_key")).data).toBe(k.data.publicKey);
  });
});
