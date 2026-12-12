/**
 * Fase 3: cômodos, itens da casa, pets, lembretes e anexos.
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
  const email = `${name}-f3-${stamp}@teste.local`;
  const password = "senha-forte-123";
  const { error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data, error: e2 } = await c.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { c, id: data.user!.id };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFromNow = (n: number) => iso(new Date(Date.now() + n * 86400000));

describe.skipIf(!run)("banco: casa por cômodo e Salem", () => {
  let ana: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let house: string;
  let other: string;
  let salem: string;

  beforeAll(async () => {
    ana = await userClient("ana");
    caio = await userClient("caio");
    house = (await ana.c.rpc("create_household", { p_name: "Casa F3" })).data as string;
    other = (await caio.c.rpc("create_household", { p_name: "Outra" })).data as string;
  });

  it("casa nova ganha os 6 cômodos padrão", async () => {
    const { data } = await ana.c.from("rooms").select("name").eq("household_id", house).order("position");
    expect(data!.map((r) => r.name)).toEqual(["Cozinha", "Quarto", "Banheiro", "Sala", "Área de serviço", "Escritório"]);
  });

  it("itens da casa: prioridade, preço, link e isolamento", async () => {
    const { data: rooms } = await ana.c.from("rooms").select("id").eq("household_id", house).limit(1);
    const { data, error } = await ana.c
      .from("home_items")
      .insert({ household_id: house, room_id: rooms![0].id, name: "Cortina", priority: "precisa", estimated_price: 189.9, store_url: "https://loja.exemplo/cortina" })
      .select()
      .single();
    expect(error).toBeNull();
    expect(data.status).toBe("a_comprar");
    const { error: bad } = await ana.c.from("home_items").insert({ household_id: house, name: "x", priority: "urgente" });
    expect(bad).not.toBeNull();
    const { error: badUrl } = await ana.c.from("home_items").insert({ household_id: house, name: "x", store_url: "javascript:alert(1)" });
    expect(badUrl).not.toBeNull();
    const { data: seen } = await caio.c.from("home_items").select("id").eq("household_id", house);
    expect(seen).toEqual([]);
    const { error: invade } = await caio.c.from("home_items").insert({ household_id: house, name: "invasão" });
    expect(invade).not.toBeNull();
  });

  it("pet e evento só dentro da mesma casa", async () => {
    const { data, error } = await ana.c.from("pets").insert({ household_id: house, name: "Salem", neutered: true }).select().single();
    expect(error).toBeNull();
    salem = data.id;
    // Caio não consegue registrar evento no Salem nem pela casa dele
    const { error: e1 } = await caio.c.from("pet_events").insert({ household_id: other, pet_id: salem, kind: "peso", weight_kg: 4 });
    expect(e1).not.toBeNull();
    const { data: seen } = await caio.c.from("pets").select("id").eq("id", salem);
    expect(seen).toEqual([]);
  });

  it("lembrete: o registro mais recente da série vale; peso não vira lembrete", async () => {
    const ins = (row: Record<string, unknown>) => ana.c.from("pet_events").insert({ household_id: house, pet_id: salem, ...row });
    await ins({ kind: "vermifugo", title: "Drontal", event_date: daysFromNow(-100), next_date: daysFromNow(-10), remind_days: 7 });
    await ins({ kind: "vacina", title: "V4", event_date: daysFromNow(-360), next_date: daysFromNow(5), remind_days: 7 });
    await ins({ kind: "vacina", title: "Antirrábica", event_date: daysFromNow(-30), next_date: daysFromNow(335), remind_days: 14 });
    await ins({ kind: "peso", weight_kg: 4.2, event_date: daysFromNow(-1) });
    let { data } = await ana.c.from("pet_reminders").select("*").eq("pet_id", salem).order("next_date");
    expect(data!.map((r) => [r.kind, r.title, r.due, r.overdue])).toEqual([
      ["vermifugo", "Drontal", true, true],
      ["vacina", "V4", true, false],
      ["vacina", "Antirrábica", false, false],
    ]);
    // Vermífugo de outra marca fecha o lembrete anterior e abre o próximo
    await ins({ kind: "vermifugo", title: "Milbemax", event_date: daysFromNow(0), next_date: daysFromNow(90) });
    ({ data } = await ana.c.from("pet_reminders").select("kind, title, due").eq("pet_id", salem).eq("kind", "vermifugo"));
    expect(data).toEqual([{ kind: "vermifugo", title: "Milbemax", due: false }]);
    const { data: hidden } = await caio.c.from("pet_reminders").select("event_id").eq("pet_id", salem);
    expect(hidden).toEqual([]);
  });

  it("próxima data não pode ser antes do registro", async () => {
    const { error } = await ana.c.from("pet_events").insert({ household_id: house, pet_id: salem, kind: "vacina", event_date: daysFromNow(0), next_date: daysFromNow(-1) });
    expect(error).not.toBeNull();
  });

  it("compras do pet entram na exportação", async () => {
    const { error } = await ana.c.from("pet_purchases").insert({ household_id: house, pet_id: salem, item_name: "Ração", quantity: 10, unit: "kg", price_paid: 249.9, lasts_days: 60 });
    expect(error).toBeNull();
    const { data } = await ana.c.rpc("export_household", { p_household: house });
    expect(data.pets).toHaveLength(1);
    expect(data.pet_events.length).toBeGreaterThanOrEqual(5);
    expect(data.pet_purchases).toHaveLength(1);
    expect(data.rooms).toHaveLength(6);
  });

  it("anexos: só a casa lê e grava na própria pasta", async () => {
    const file = new Blob(["%PDF-1.4 teste"], { type: "application/pdf" });
    const path = `${house}/salem/exame.pdf`;
    const { error } = await ana.c.storage.from("anexos").upload(path, file, { contentType: "application/pdf" });
    expect(error).toBeNull();
    const { data: signed } = await ana.c.storage.from("anexos").createSignedUrl(path, 60);
    expect(signed?.signedUrl).toBeTruthy();
    const { error: readOther } = await caio.c.storage.from("anexos").download(path);
    expect(readOther).not.toBeNull();
    const { error: writeOther } = await caio.c.storage.from("anexos").upload(`${house}/salem/invasao.pdf`, file, { contentType: "application/pdf" });
    expect(writeOther).not.toBeNull();
    const { error: badFolder } = await ana.c.storage.from("anexos").upload(`nao-e-uuid/x.pdf`, file, { contentType: "application/pdf" });
    expect(badFolder).not.toBeNull();
  });
});
