/**
 * Fase 5: preços. Rode com: npm run test:db (Supabase local)
 * A parte da Edge Function precisa de `npx supabase functions serve --env-file` apontando para as lojas falsas
 * (TAUSTE_BASE_URL=http://<gateway docker>:4020/tauste, CONFIANCA_BASE_URL=.../confianca) e, no Vault local,
 * o segredo da coleta igual a "teste-cron": update vault.secrets via vault.update_secret, ou CRON_SECRET=teste-cron no env-file.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockStores } from "./e2e/mock-stores.mjs";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = Boolean(ANON && SECRET);
const fn = process.env.TEST_FUNCTIONS !== "0";
const stamp = Date.now();

async function userClient(name: string) {
  const admin = createClient(URL, SECRET, { auth: { persistSession: false } });
  const email = `${name}-f5-${stamp}@teste.local`;
  await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: "senha-forte-123" });
  return { c, id: data.user!.id };
}

const collect = () =>
  fetch(`${URL}/functions/v1/precos`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-cron-secret": "teste-cron" },
    body: JSON.stringify({ action: "collect" }),
  }).then((r) => r.json());

describe.skipIf(!run)("banco: preços", () => {
  let ana: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let admin: SupabaseClient;
  let house: string;
  let other: string;
  let item: string;
  let tausteP: string;
  let confP: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mock: any;

  beforeAll(async () => {
    admin = createClient(URL, SECRET, { auth: { persistSession: false } });
    ana = await userClient("ana");
    caio = await userClient("caio");
    house = (await ana.c.rpc("create_household", { p_name: "Casa F5", p_city: "Sorocaba" })).data as string;
    other = (await caio.c.rpc("create_household", { p_name: "Outra F5" })).data as string;
    // lojas ativas (outros testes podem ter deixado "broken")
    await admin.from("stores").update({ status: "active" }).in("id", ["tauste", "confianca"]);
    const { error } = await ana.c.from("household_stores").insert([
      { household_id: house, store_id: "tauste", location: "sorocaba1" },
      { household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" },
    ]);
    expect(error).toBeNull();
    const { data } = await ana.c.rpc("add_grocery_item", { p_household: house, p_name: `Detergente ${stamp}`, p_section: null, p_quantity: null, p_unit: null });
    item = (data as { id: string }).id;
    // A coleta é global: itens monitorados deixados por outros testes no mesmo banco local atrapalhariam a contagem
    await admin.from("grocery_items").update({ monitored: false }).eq("monitored", true).neq("household_id", house);
    if (fn) mock = startMockStores(4020);
  });
  afterAll(() => mock?.close());

  it("catálogo diz quais lojas coletam sozinhas e as unidades", async () => {
    const { data } = await ana.c.from("stores").select("id, auto_collect, locations").in("id", ["tauste", "confianca"]).order("id");
    expect(data![0]).toMatchObject({ id: "confianca", auto_collect: true });
    expect(data![1]).toMatchObject({ id: "tauste", auto_collect: false });
    expect((data![1].locations as { id: string }[]).map((l) => l.id)).toContain("sorocaba1");
  });

  it("vincula produtos e outra casa não vê nem vincula no item", async () => {
    const { error } = await ana.c.from("grocery_items").update({ monitored: true, preferred_brand: "Finish" }).eq("id", item);
    expect(error).toBeNull();
    const a = await ana.c
      .from("store_products")
      .insert({ household_id: house, item_id: item, store_id: "tauste", location: "sorocaba1", external_id: "8441", name: "Detergente Finish 450g", url: "https://tauste.com.br/sorocaba1/detergente-em-po-finish-para-lava-louca-powerball-pote-450g.html", pack_qty: 450, pack_unit: "g" })
      .select("id")
      .single();
    expect(a.error).toBeNull();
    tausteP = a.data!.id;
    const b = await ana.c
      .from("store_products")
      .insert({ household_id: house, item_id: item, store_id: "confianca", location: "ConfiancaSorocaba", external_id: "227250", name: "Leite Jussara 1 Litro", is_similar: true })
      .select("id")
      .single();
    expect(b.error).toBeNull();
    confP = b.data!.id;
    const dup = await ana.c.from("store_products").insert({ household_id: house, item_id: item, store_id: "confianca", location: "ConfiancaSorocaba", external_id: "227250", name: "x" });
    expect(dup.error?.code).toBe("23505");
    const bad = await ana.c.from("store_products").insert({ household_id: house, item_id: item, store_id: "confianca", location: "x", external_id: "1", name: "x", url: "javascript:alert(1)" });
    expect(bad.error).not.toBeNull();

    expect((await caio.c.from("store_products").select("id").eq("id", tausteP)).data).toEqual([]);
    const steal = await caio.c.from("store_products").insert({ household_id: other, item_id: item, store_id: "tauste", location: "sorocaba1", external_id: "1", name: "x" });
    expect(steal.error).not.toBeNull();
    const snap = await caio.c.from("price_snapshots").insert({ household_id: other, store_product_id: tausteP, price: 1 });
    expect(snap.error).not.toBeNull();
    const run2 = await ana.c.from("adapter_runs").insert({ store_id: "tauste", ok: true });
    expect(run2.error).not.toBeNull();
  });

  it("dono escolhe a unidade da loja; outra casa não mexe", async () => {
    const { error } = await ana.c.from("household_stores").update({ location: "sorocaba2" }).eq("household_id", house).eq("store_id", "tauste");
    expect(error).toBeNull();
    await caio.c.from("household_stores").update({ location: "marilia" }).eq("household_id", house).eq("store_id", "tauste");
    const { data } = await ana.c.from("household_stores").select("location").eq("household_id", house).eq("store_id", "tauste").single();
    expect(data!.location).toBe("sorocaba2");
    await ana.c.from("household_stores").update({ location: "sorocaba1" }).eq("household_id", house).eq("store_id", "tauste");
  });

  it("limite de itens monitorados por casa", async () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({ household_id: house, name: `lim-${i}-${stamp}`, monitored: false }));
    await ana.c.from("grocery_items").insert(rows);
    const { data } = await ana.c.from("grocery_items").select("id").eq("household_id", house).like("name", `lim-%-${stamp}`);
    const ids = data!.map((r) => r.id);
    // o item principal já é monitorado: 79 cabem, o 80º desses passa do limite
    const ok = await ana.c.from("grocery_items").update({ monitored: true }).in("id", ids.slice(0, 79));
    expect(ok.error).toBeNull();
    const over = await ana.c.from("grocery_items").update({ monitored: true }).eq("id", ids[79]);
    expect(over.error?.message).toMatch(/Limite de 80/);
    await ana.c.from("grocery_items").delete().in("id", ids);
  });

  describe.skipIf(!fn)("Edge Function precos", () => {
    it("busca nas duas lojas pela unidade da casa", async () => {
      const t = await ana.c.functions.invoke("precos", { body: { action: "search", householdId: house, storeId: "tauste", query: "detergente finish" } });
      expect(t.error).toBeNull();
      expect(t.data.location).toBe("sorocaba1");
      expect(t.data.results.map((r: { externalId: string }) => r.externalId)).toEqual(["599", "8441"]);
      const c = await ana.c.functions.invoke("precos", { body: { action: "search", householdId: house, storeId: "confianca", query: "leite" } });
      expect(c.data.results).toHaveLength(2);
      expect(mock.state.calls.some((x: { site: string }) => x.site === "ConfiancaSorocaba")).toBe(true);
      expect(mock.state.calls.at(-1).ua).toMatch(/CasaApp/);
      const denied = await caio.c.functions.invoke("precos", { body: { action: "search", householdId: house, storeId: "tauste", query: "x y" } });
      expect(denied.error).not.toBeNull();
    });

    it("atualiza sob demanda os dois (inclusive o Tauste) e grava histórico", async () => {
      const r = await ana.c.functions.invoke("precos", { body: { action: "refresh", householdId: house, itemId: item, force: true } });
      expect(r.error).toBeNull();
      expect(r.data).toMatchObject({ checked: 2, failed: 0 });
      const { data } = await ana.c.from("store_products").select("id, last_price, last_list_price, last_available").eq("item_id", item).order("store_id");
      expect(data).toEqual([
        { id: confP, last_price: 4.79, last_list_price: 5.18, last_available: true },
        { id: tausteP, last_price: 24.9, last_list_price: 29.37, last_available: true },
      ]);
      const snaps = await ana.c.from("price_snapshots").select("store_product_id, unit_price, source, on_sale").eq("store_product_id", tausteP);
      expect(snaps.data![0]).toMatchObject({ unit_price: 55.3333, source: "manual", on_sale: true });
      // logo depois não consulta de novo (intervalo mínimo)
      const again = await ana.c.functions.invoke("precos", { body: { action: "refresh", householdId: house, itemId: item } });
      expect(again.data).toMatchObject({ checked: 0, skipped: 2 });
    });

    it("coleta agendada: só o Confiança, sem segredo não roda", async () => {
      const denied = await fetch(`${URL}/functions/v1/precos`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"action":"collect"}' });
      expect(denied.status).toBe(401);
      const tausteBefore = mock.state.calls.filter((c: { path: string }) => c.path.startsWith("/tauste")).length;
      mock.state.confianca["227250"] = { sale: 4.29, list: 5.18 };
      const r = await collect();
      expect(r.stores).toEqual([{ store_id: "confianca", checked: expect.any(Number), failed: 0, error: null }]);
      expect(mock.state.calls.filter((c: { path: string }) => c.path.startsWith("/tauste")).length).toBe(tausteBefore);
      const { data } = await ana.c.from("store_products").select("last_price").eq("id", confP).single();
      expect(data!.last_price).toBe(4.29);
      const auto = await ana.c.from("price_snapshots").select("source").eq("store_product_id", confP).eq("source", "auto");
      expect(auto.data!.length).toBeGreaterThan(0);
    });

    it("site fora do ar: marca a loja com falha e guarda o último preço", async () => {
      mock.state.failConfianca = true;
      await collect();
      const { data: s } = await ana.c.from("stores").select("status").eq("id", "confianca").single();
      expect(s!.status).toBe("broken");
      const { data } = await ana.c.from("store_products").select("last_price, last_error").eq("id", confP).single();
      expect(data).toMatchObject({ last_price: 4.29, last_error: "Confiança respondeu 503" });
      mock.state.failConfianca = false;
      await collect();
      const { data: s2 } = await ana.c.from("stores").select("status").eq("id", "confianca").single();
      expect(s2!.status).toBe("active");
      const { data: runs } = await ana.c.from("adapter_runs").select("ok").eq("store_id", "confianca").order("ran_at", { ascending: false }).limit(2);
      expect(runs!.map((x) => x.ok)).toEqual([true, false]);
    });
  });
});
