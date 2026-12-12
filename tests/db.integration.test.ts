/**
 * Testes de banco contra um Supabase local (`npx supabase start`).
 * Rode com: npm run test:db
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = Boolean(ANON && SECRET);

const admin = () => createClient(URL, SECRET, { auth: { persistSession: false } });
const stamp = Date.now();

async function userClient(name: string) {
  const email = `${name}-${stamp}@teste.local`;
  const password = "senha-forte-123";
  const { error } = await admin().auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: name },
  });
  if (error) throw error;
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data, error: e2 } = await c.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { c, id: data.user!.id, email };
}

describe.skipIf(!run)("banco: casas, convites e lista", () => {
  let ana: { c: SupabaseClient; id: string };
  let bia: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let house: string;

  beforeAll(async () => {
    ana = await userClient("ana");
    bia = await userClient("bia");
    caio = await userClient("caio");
  });

  it("cria perfil no cadastro", async () => {
    const { data } = await ana.c.from("profiles").select("display_name").eq("id", ana.id).single();
    expect(data?.display_name).toBe("ana");
  });

  it("cria casa com dono e 12 setores padrão", async () => {
    const { data, error } = await ana.c.rpc("create_household", { p_name: "Casa Teste", p_city: "Sorocaba", p_cep: "18035-000" });
    expect(error).toBeNull();
    house = data as string;
    const { data: m } = await ana.c.from("members").select("role").eq("household_id", house).single();
    expect(m?.role).toBe("owner");
    const { data: s } = await ana.c.from("grocery_sections").select("name, position").eq("household_id", house).order("position");
    expect(s).toHaveLength(12);
    expect(s![0].name).toBe("Hortifrúti");
    expect(s![11].name).toBe("Congelados");
  });

  it("não deixa criar casa direto na tabela", async () => {
    const { error } = await ana.c.from("households").insert({ name: "Pirata" });
    expect(error).not.toBeNull();
  });

  it("outra pessoa não vê a casa", async () => {
    const { data } = await caio.c.from("households").select("id").eq("id", house);
    expect(data).toEqual([]);
    const { data: items } = await caio.c.from("grocery_sections").select("id").eq("household_id", house);
    expect(items).toEqual([]);
    const { error } = await caio.c.from("grocery_items").insert({ household_id: house, name: "invasão" });
    expect(error).not.toBeNull();
  });

  it("convite por link coloca a segunda pessoa na casa", async () => {
    const { data: inv, error } = await ana.c.from("invites").insert({ household_id: house }).select().single();
    expect(error).toBeNull();
    // Prévia funciona sem login
    const anon = createClient(URL, ANON, { auth: { persistSession: false } });
    const { data: prev } = await anon.rpc("invite_preview", { p_token: inv!.token });
    expect(prev[0]).toMatchObject({ household_name: "Casa Teste", valid: true });
    // Membro não pode se autoinserir sem convite
    const { error: selfJoin } = await caio.c.from("members").insert({ household_id: house, user_id: caio.id });
    expect(selfJoin).not.toBeNull();
    const { data: hid, error: e2 } = await bia.c.rpc("accept_invite", { p_token: inv!.token });
    expect(e2).toBeNull();
    expect(hid).toBe(house);
    const { data: m } = await bia.c.from("members").select("user_id, role").eq("household_id", house);
    expect(m).toHaveLength(2);
    // Lista de membros com nome (join members → profiles usado em Ajustes)
    const { data: named, error: e3 } = await bia.c.from("members").select("role, profile:profiles(display_name)").eq("household_id", house);
    expect(e3).toBeNull();
    expect(named!.map((r) => (r.profile as unknown as { display_name: string }).display_name).sort()).toEqual(["ana", "bia"]);
    // Bia vê o nome da Ana
    const { data: p } = await bia.c.from("profiles").select("display_name").eq("id", ana.id).single();
    expect(p?.display_name).toBe("ana");
  });

  it("convite cancelado não funciona", async () => {
    const { data: inv } = await ana.c.from("invites").insert({ household_id: house }).select().single();
    await ana.c.from("invites").update({ revoked_at: new Date().toISOString() }).eq("id", inv!.id);
    const { error } = await caio.c.rpc("accept_invite", { p_token: inv!.token });
    expect(error?.message).toMatch(/expirou ou foi cancelado/);
  });

  it("membro não promove a si mesmo nem muda supermercados", async () => {
    const { data } = await bia.c.from("members").update({ role: "owner" }).eq("household_id", house).eq("user_id", bia.id).select();
    expect(data).toEqual([]);
    const { error } = await bia.c.from("household_stores").insert({ household_id: house, store_id: "tauste" });
    expect(error).not.toBeNull();
  });

  it("dono escolhe supermercados do catálogo", async () => {
    const { data: stores } = await ana.c.from("stores").select("id").order("id");
    expect(stores!.map((s) => s.id)).toEqual(["confianca", "tauste"]);
    const { error } = await ana.c.from("household_stores").insert([
      { household_id: house, store_id: "tauste" },
      { household_id: house, store_id: "confianca" },
    ]);
    expect(error).toBeNull();
    const { data } = await bia.c.from("household_stores").select("store_id").eq("household_id", house);
    expect(data).toHaveLength(2);
  });

  it("item lembra o setor e não duplica", async () => {
    const { data: sec } = await ana.c.from("grocery_sections").select("id").eq("household_id", house).eq("name", "Mercearia").single();
    const { data: first } = await ana.c.rpc("add_grocery_item", { p_household: house, p_name: "Arroz", p_section: sec!.id, p_quantity: 5, p_unit: "kg" });
    await bia.c.from("grocery_items").update({ on_list: false }).eq("id", first.id);
    const { data: again } = await bia.c.rpc("add_grocery_item", { p_household: house, p_name: "arroz" });
    expect(again.id).toBe(first.id);
    expect(again.section_id).toBe(sec!.id);
    expect(again.on_list).toBe(true);
    expect(again.times_added).toBe(2);
    expect(Number(again.quantity)).toBe(5);
  });

  it("lista atualiza em tempo real para o outro membro", async () => {
    const received = new Promise<string>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("sem evento em 15 s")), 15000);
      bia.c
        .channel(`t-${stamp}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "grocery_items", filter: `household_id=eq.${house}` }, (p) => {
          const name = (p.new as { name: string }).name;
          if (name !== "Banana") return;
          clearTimeout(t);
          resolve(name);
        })
        .subscribe(async (status, err) => {
          if (status !== "SUBSCRIBED") console.log("realtime:", status, err?.message);
          if (status === "SUBSCRIBED") {
            await new Promise((r) => setTimeout(r, 500));
            await ana.c.rpc("add_grocery_item", { p_household: house, p_name: "Banana" });
          }
        });
    });
    const started = Date.now();
    expect(await received).toBe("Banana");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("registra preço pago e exporta os dados da casa", async () => {
    const { data: item } = await ana.c.from("grocery_items").select("id").eq("household_id", house).eq("name", "Arroz").single();
    const { error } = await bia.c.from("purchases").insert({ household_id: house, item_id: item!.id, item_name: "Arroz", store_id: "tauste", store_name: "Tauste", price_paid: 27.9 });
    expect(error).toBeNull();
    const { data: exp } = await ana.c.rpc("export_household", { p_household: house });
    expect(exp.purchases).toHaveLength(1);
    const { error: denied } = await caio.c.rpc("export_household", { p_household: house });
    expect(denied).not.toBeNull();
  });

  it("membro sai da casa; dono apaga a conta e a casa vai junto", async () => {
    const { error } = await bia.c.from("members").delete().eq("household_id", house).eq("user_id", bia.id);
    expect(error).toBeNull();
    const { data: none } = await bia.c.from("households").select("id").eq("id", house);
    expect(none).toEqual([]);
    const { error: e2 } = await ana.c.rpc("delete_my_account");
    expect(e2).toBeNull();
    const { data: gone } = await admin().from("households").select("id").eq("id", house);
    expect(gone).toEqual([]);
  });
});
