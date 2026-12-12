/** Fase 4: receitas e ingredientes. Rode com: npm run test:db (Supabase local) */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = Boolean(ANON && SECRET);
const stamp = Date.now();

async function userClient(name: string) {
  const admin = createClient(URL, SECRET, { auth: { persistSession: false } });
  const email = `${name}-f4-${stamp}@teste.local`;
  await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: "senha-forte-123" });
  return { c, id: data.user!.id };
}

describe.skipIf(!run)("banco: receitas", () => {
  let ana: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let house: string;
  let other: string;
  let recipe: string;

  beforeAll(async () => {
    ana = await userClient("ana");
    caio = await userClient("caio");
    house = (await ana.c.rpc("create_household", { p_name: "Casa F4" })).data as string;
    other = (await caio.c.rpc("create_household", { p_name: "Outra F4" })).data as string;
  });

  it("salva receita com passos, tags e ingredientes", async () => {
    const { data, error } = await ana.c
      .from("recipes")
      .insert({ household_id: house, title: "Bolo de cenoura", source_url: "https://www.instagram.com/reel/x/", source_platform: "instagram", source_text: "legenda", servings: 8, steps: ["Bata", "Asse"], tags: ["doce"] })
      .select()
      .single();
    expect(error).toBeNull();
    recipe = data.id;
    const { error: e2 } = await ana.c.from("recipe_ingredients").insert([
      { recipe_id: recipe, household_id: house, position: 0, quantity: 3, item: "cenouras" },
      { recipe_id: recipe, household_id: house, position: 1, quantity: 0.5, unit: "xícara", item: "óleo" },
    ]);
    expect(e2).toBeNull();
    const { error: bad } = await ana.c.from("recipes").insert({ household_id: house, title: "x", source_url: "javascript:alert(1)" });
    expect(bad).not.toBeNull();
  });

  it("outra casa não vê nem cola ingredientes na receita", async () => {
    const { data } = await caio.c.from("recipes").select("id").eq("id", recipe);
    expect(data).toEqual([]);
    const { error } = await caio.c.from("recipe_ingredients").insert({ recipe_id: recipe, household_id: other, item: "veneno" });
    expect(error).not.toBeNull();
  });

  it("registro de extração só pela própria pessoa e casa", async () => {
    const { error } = await ana.c.from("recipe_extractions").insert({ household_id: house, source_url: "https://x", ok: true });
    expect(error).toBeNull();
    const { error: spoof } = await ana.c.from("recipe_extractions").insert({ household_id: house, user_id: caio.id });
    expect(spoof).not.toBeNull();
    const { count } = await caio.c.from("recipe_extractions").select("id", { count: "exact", head: true }).eq("household_id", house);
    expect(count).toBe(0);
  });

  it("apagar a receita apaga os ingredientes; exportação inclui receitas", async () => {
    const { data: exp } = await ana.c.rpc("export_household", { p_household: house });
    expect(exp.recipes).toHaveLength(1);
    expect(exp.recipe_ingredients).toHaveLength(2);
    await ana.c.from("recipes").delete().eq("id", recipe);
    const { data } = await ana.c.from("recipe_ingredients").select("id").eq("recipe_id", recipe);
    expect(data).toEqual([]);
  });
});
