/**
 * Várias listas de mercado: lista padrão, itens por lista, cópia entre listas e isolamento entre casas.
 * Rode com: npm run test:db (Supabase local)
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = Boolean(ANON && SECRET);
const stamp = Date.now();
const admin = () => createClient(URL, SECRET, { auth: { persistSession: false } });

async function userClient(name: string) {
  const email = `${name}-listas-${stamp}@teste.local`;
  const password = "senha-forte-123";
  const { error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data, error: e2 } = await c.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { c, id: data.user!.id };
}

describe.skipIf(!run)("banco: listas de mercado", () => {
  let ana: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let house: string;
  let other: string;
  let def: string;
  let mes: string;

  beforeAll(async () => {
    ana = await userClient("ana");
    caio = await userClient("caio");
    house = (await ana.c.rpc("create_household", { p_name: "Casa Listas" })).data as string;
    other = (await caio.c.rpc("create_household", { p_name: "Outra" })).data as string;
  });

  it("cria a lista padrão uma vez só", async () => {
    def = (await ana.c.rpc("ensure_default_grocery_list", { p_household: house })).data as string;
    const again = (await ana.c.rpc("ensure_default_grocery_list", { p_household: house })).data as string;
    expect(again).toBe(def);
    const { data } = await ana.c.from("grocery_lists").select("id").eq("household_id", house).eq("is_default", true);
    expect(data).toHaveLength(1);
  });

  it("o mesmo produto fica em duas listas, com quantidades diferentes", async () => {
    const { data: l } = await ana.c.from("grocery_lists").insert({ household_id: house, name: "Compra do mês", position: 1 }).select().single();
    mes = l!.id;
    const a = await ana.c.rpc("add_grocery_item_to_list", { p_list: def, p_name: "Arroz", p_quantity: 1, p_unit: "kg" });
    const b = await ana.c.rpc("add_grocery_item_to_list", { p_list: mes, p_name: "arroz", p_quantity: 5, p_unit: "kg" });
    expect(a.error).toBeNull();
    expect(b.data.id).toBe(a.data.id); // um só item no catálogo
    const { data: rows } = await ana.c.from("grocery_list_items").select("list_id, quantity").eq("item_id", a.data.id);
    expect(rows!.find((r) => r.list_id === def)!.quantity).toBe(1);
    expect(rows!.find((r) => r.list_id === mes)!.quantity).toBe(5);
  });

  it("a função antiga adiciona na lista padrão", async () => {
    const { data } = await ana.c.rpc("add_grocery_item", { p_household: house, p_name: "Feijão" });
    const { data: m } = await ana.c.from("grocery_list_items").select("list_id").eq("item_id", data.id);
    expect(m!.map((r) => r.list_id)).toEqual([def]);
  });

  it("copia uma lista para outra sem mexer na original", async () => {
    const { data: n } = await ana.c.rpc("copy_grocery_list", { p_from: def, p_to: mes });
    expect(n).toBe(2);
    const { data: orig } = await ana.c.from("grocery_list_items").select("item_id").eq("list_id", def).eq("on_list", true);
    expect(orig).toHaveLength(2);
  });

  it("a lista padrão não apaga; as outras apagam sem levar o catálogo", async () => {
    await ana.c.from("grocery_lists").delete().eq("id", def);
    expect((await ana.c.from("grocery_lists").select("id").eq("id", def)).data).toHaveLength(1);
    await ana.c.from("grocery_lists").delete().eq("id", mes);
    expect((await ana.c.from("grocery_lists").select("id").eq("id", mes)).data).toHaveLength(0);
    expect((await ana.c.from("grocery_items").select("id").eq("household_id", house)).data!.length).toBeGreaterThanOrEqual(2);
  });

  it("outra casa não vê nem escreve nas listas", async () => {
    expect((await caio.c.from("grocery_lists").select("id").eq("household_id", house)).data).toHaveLength(0);
    expect((await caio.c.from("grocery_list_items").select("item_id").eq("household_id", house)).data).toHaveLength(0);
    const r = await caio.c.rpc("add_grocery_item_to_list", { p_list: def, p_name: "Invasor" });
    expect(r.error).not.toBeNull();
    const w = await caio.c.from("grocery_lists").insert({ household_id: house, name: "x" });
    expect(w.error).not.toBeNull();
    expect(other).toBeTruthy();
  });
});
