/**
 * Preço automático: a Edge Function escolhe em cada loja o mesmo produto ou, sem ele, o mais parecido.
 * Precisa de `npx supabase functions serve --env-file` com as lojas falsas (veja db.fase5).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockStores } from "./e2e/mock-stores.mjs";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = Boolean(ANON && SECRET) && process.env.TEST_FUNCTIONS !== "0";
const stamp = Date.now();

async function userClient(name: string) {
  const admin = createClient(URL, SECRET, { auth: { persistSession: false } });
  const email = `${name}-auto-${stamp}@teste.local`;
  await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: "senha-forte-123" });
  return { c, id: data.user!.id };
}

describe.skipIf(!run)("preço automático", () => {
  let ana: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let house: string;
  let leite: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mock: any;

  beforeAll(async () => {
    const admin = createClient(URL, SECRET, { auth: { persistSession: false } });
    await admin.from("stores").update({ status: "active" }).in("id", ["tauste", "confianca"]);
    ana = await userClient("ana");
    caio = await userClient("caio");
    house = (await ana.c.rpc("create_household", { p_name: "Casa auto" })).data as string;
    await ana.c.from("household_stores").insert([
      { household_id: house, store_id: "tauste", location: "sorocaba1" },
      { household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" },
    ]);
    leite = ((await ana.c.rpc("add_grocery_item", { p_household: house, p_name: "Leite", p_section: null, p_quantity: null, p_unit: null })).data as { id: string }).id;
    mock = startMockStores(4020);
  });
  afterAll(() => mock?.close());

  const auto = (who: SupabaseClient, body: Record<string, unknown>) => who.functions.invoke("precos", { body: { action: "auto", householdId: house, ...body } });
  const chosen = async () =>
    (await ana.c.from("store_products").select("store_id, external_id, name, brand, pack_qty, pack_unit, last_price, auto").eq("item_id", leite).order("store_id")).data!;

  it("escolhe sozinho em cada loja e guarda marca, tamanho e preço", async () => {
    // Vem ligado por padrão em todo item novo
    const before = (await ana.c.from("grocery_items").select("auto_price, monitored").eq("id", leite).single()).data!;
    expect(before).toEqual({ auto_price: true, monitored: false });
    const r = await auto(ana.c, { itemId: leite, force: true });
    expect(r.error).toBeNull();
    expect(r.data.results.map((x: { status: string }) => x.status).sort()).toEqual(["picked", "picked"]);
    expect(await chosen()).toEqual([
      { store_id: "confianca", external_id: "227250", name: expect.stringMatching(/Jussara/), brand: "Jussara", pack_qty: 1000, pack_unit: "ml", last_price: 4.79, auto: true },
      { store_id: "tauste", external_id: "599", name: expect.stringMatching(/Italac/), brand: "Italac", pack_qty: 1000, pack_unit: "ml", last_price: 5.38, auto: true },
    ]);
    const snaps = (await ana.c.from("price_snapshots").select("price").eq("household_id", house)).data!;
    expect(snaps).toHaveLength(2);
    // Com produto escolhido, o item entra na coleta agendada
    expect((await ana.c.from("grocery_items").select("monitored").eq("id", leite).single()).data!.monitored).toBe(true);
  });

  it("marca preferida sem produto na loja: tira a escolha daquela loja e avisa", async () => {
    await ana.c.from("grocery_items").update({ preferred_brand: "Jussara" }).eq("id", leite);
    const r = await auto(ana.c, { itemId: leite, force: true });
    const by = Object.fromEntries(r.data.results.map((x: { storeId: string; status: string }) => [x.storeId, x.status]));
    expect(by).toEqual({ tauste: "none", confianca: "same" });
    expect((await chosen()).map((p) => p.store_id)).toEqual(["confianca"]);
  });

  it("sem forçar, não procura de novo antes de 10 minutos; quem não é da casa não pode", async () => {
    const r = await auto(ana.c, { itemId: leite });
    expect(r.data).toMatchObject({ checked: 0, skipped: 1 });
    expect((await auto(caio.c, { itemId: leite, force: true })).error).not.toBeNull();
  });

  it("termo de busca próprio: nada bate, nada fica escolhido", async () => {
    await ana.c.from("grocery_items").update({ preferred_brand: null, price_query: "leite condensado" }).eq("id", leite);
    await auto(ana.c, { itemId: leite, force: true });
    expect(await chosen()).toEqual([]);
  });

  it("produto vinculado à mão numa loja fica como está; o automático cuida só das outras", async () => {
    await ana.c.from("grocery_items").update({ price_query: null }).eq("id", leite);
    await ana.c.from("store_products").insert({
      household_id: house, item_id: leite, store_id: "tauste", location: "sorocaba1", external_id: "manual-1", name: "Leite da fazenda 1 L", auto: false,
    });
    const r = await auto(ana.c, { itemId: leite, force: true });
    expect(r.data.results.map((x: { storeId: string }) => x.storeId)).toEqual(["confianca"]);
    expect((await chosen()).map((p) => [p.store_id, p.external_id, p.auto])).toEqual([
      ["confianca", "227250", true],
      ["tauste", "manual-1", false],
    ]);
  });

  it("a lista toda vai em lotes de 12 e avisa quantos faltam", async () => {
    const admin = createClient(URL, SECRET, { auth: { persistSession: false } });
    await admin.from("grocery_items").insert(
      Array.from({ length: 13 }, (_, n) => ({ household_id: house, name: `Produto inexistente ${n + 1}`, on_list: true })),
    );
    // O Leite já foi conferido agora há pouco: fica de fora até passarem 6 horas
    const r1 = await auto(ana.c, {});
    expect(r1.data).toMatchObject({ checked: 12, pending: 1 });
    const r2 = await auto(ana.c, {});
    expect(r2.data).toMatchObject({ checked: 1, pending: 0 });
    const r3 = await auto(ana.c, {});
    expect(r3.data).toMatchObject({ checked: 0, pending: 0 });
  }, 60_000);
});
