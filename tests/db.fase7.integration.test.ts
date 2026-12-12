/**
 * Fase 7: cupom fiscal (NFC-e), alertas lidos e alerta por setor. Rode com: npm run test:db (Supabase local)
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = Boolean(ANON && SECRET);
const stamp = Date.now();
const key = (n: number) => String(stamp).padEnd(43, "0") + n;

async function userClient(name: string) {
  const admin = createClient(URL, SECRET, { auth: { persistSession: false } });
  const email = `${name}-f7-${stamp}@teste.local`;
  await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: "senha-forte-123" });
  return { c, id: data.user!.id };
}

describe.skipIf(!run)("banco: cupom, leitura e cesta", () => {
  let ana: { c: SupabaseClient; id: string };
  let caio: { c: SupabaseClient; id: string };
  let admin: SupabaseClient;
  let house: string;
  let other: string;

  beforeAll(async () => {
    admin = createClient(URL, SECRET, { auth: { persistSession: false } });
    ana = await userClient("ana");
    caio = await userClient("caio");
    house = (await ana.c.rpc("create_household", { p_name: "Casa F7" })).data as string;
    other = (await caio.c.rpc("create_household", { p_name: "Outra F7" })).data as string;
  });

  it("cupom: só a casa vê, chave única por casa e compra não aponta para cupom de outra casa", async () => {
    const r = await ana.c
      .from("receipts")
      .insert({ household_id: house, access_key: key(1), store_name: "Tauste", cnpj: "12345678000190", issued_at: "2026-12-05", total: 100.79, url: "https://www.nfce.fazenda.sp.gov.br/qrcode?p=x" })
      .select("id")
      .single();
    expect(r.error).toBeNull();
    const dup = await ana.c.from("receipts").insert({ household_id: house, access_key: key(1), issued_at: "2026-12-05" });
    expect(dup.error?.code).toBe("23505");
    expect((await ana.c.from("receipts").insert({ household_id: house, access_key: "123", issued_at: "2026-12-05" })).error).not.toBeNull();
    expect((await ana.c.from("receipts").insert({ household_id: house, issued_at: "2026-12-05", url: "javascript:alert(1)" })).error).not.toBeNull();
    expect((await caio.c.from("receipts").insert({ household_id: house, issued_at: "2026-12-05" })).error).not.toBeNull();
    expect((await caio.c.from("receipts").select("id").eq("household_id", house)).data).toHaveLength(0);

    const p = await ana.c.from("purchases").insert({ household_id: house, receipt_id: r.data!.id, item_name: "Arroz", price_paid: 32.9, quantity: 1, unit: "un", purchased_at: "2026-12-05" });
    expect(p.error).toBeNull();
    // Caio tenta ligar uma compra da casa dele ao cupom da Ana
    const cross = await caio.c.from("purchases").insert({ household_id: other, receipt_id: r.data!.id, item_name: "X", price_paid: 1 });
    expect(cross.error).not.toBeNull();

    // Apagar o cupom apaga as compras dele
    expect((await ana.c.from("receipts").delete().eq("id", r.data!.id)).error).toBeNull();
    expect((await ana.c.from("purchases").select("id").eq("household_id", house).eq("item_name", "Arroz")).data).toHaveLength(0);

    const exp = await ana.c.rpc("export_household", { p_household: house });
    expect(exp.data).toHaveProperty("receipts");
    expect(exp.data).toHaveProperty("alerts");
  });

  it("alertas lidos: cada pessoa marca o seu; quem não é da casa não marca", async () => {
    const t = await ana.c.rpc("mark_alerts_read", { p_household: house });
    expect(t.error).toBeNull();
    const mine = await ana.c.from("alert_reads").select("read_at").eq("household_id", house).single();
    expect(new Date(mine.data!.read_at).getTime()).toBe(new Date(t.data as string).getTime());
    expect((await caio.c.rpc("mark_alerts_read", { p_household: house })).error).not.toBeNull();
    expect((await caio.c.from("alert_reads").select("user_id").eq("household_id", house)).data).toHaveLength(0);
  });

  it("cesta do setor: avisa quando a soma do setor passa do limite, uma vez por conjunto de preços", async () => {
    const section = (await ana.c.from("grocery_sections").insert({ household_id: house, name: `Laticínios ${stamp}`, position: 99 }).select("id").single()).data!.id;
    await ana.c.from("household_stores").insert({ household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" });
    const now = new Date().toISOString();
    const sps: string[] = [];
    // Leite: 5 → 5,20 (+4%), queijo: 40 → 42 (+5%), iogurte 10 → 10,40 (+4%): nenhum item sozinho passa de 5%? queijo passa (5%).
    // Cesta: 55 → 57,60 = +4,7% (não avisa). Depois o leite vai a 6,00: cesta 58,40 = +6,2% (avisa).
    for (const [name, paid, price] of [["Leite", 5, 5.2], ["Queijo", 40, 42], ["Iogurte", 10, 10.4]] as const) {
      const it = (await ana.c.rpc("add_grocery_item", { p_household: house, p_name: `${name} ${stamp}`, p_section: section, p_quantity: null, p_unit: null })).data as { id: string };
      await ana.c.from("grocery_items").update({ monitored: true }).eq("id", it.id);
      await ana.c.from("purchases").insert({ household_id: house, item_id: it.id, item_name: name, price_paid: paid, purchased_at: "2026-12-01" });
      const sp = await ana.c
        .from("store_products")
        .insert({ household_id: house, item_id: it.id, store_id: "confianca", location: "ConfiancaSorocaba", external_id: `${name}${stamp}`, name })
        .select("id")
        .single();
      expect(sp.error).toBeNull();
      await admin.from("store_products").update({ last_price: price, last_checked_at: now, last_available: true }).eq("id", sp.data!.id);
      sps.push(sp.data!.id);
    }
    const baskets = async () => (await ana.c.from("alerts").select("title, body, kind").eq("household_id", house).like("kind", "basket%")).data!;

    expect((await admin.rpc("generate_alerts")).error).toBeNull();
    expect(await baskets()).toHaveLength(0);

    await admin.from("store_products").update({ last_price: 6 }).eq("id", sps[0]);
    await admin.rpc("generate_alerts");
    expect(await baskets()).toEqual([
      { kind: "basket_up", title: `Laticínios ${stamp}: cesta subiu 6,2%`, body: "3 itens custam R$ 58,40 hoje (menor preço entre as lojas). Vocês pagaram R$ 55,00." },
    ]);
    await admin.rpc("generate_alerts");
    expect(await baskets()).toHaveLength(1);
    expect((await ana.c.rpc("generate_alerts")).error).not.toBeNull();
  });
});
