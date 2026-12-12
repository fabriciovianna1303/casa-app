/** Tour visual: semeia uma casa completa e tira prints de todas as telas e painéis (celular claro/escuro e computador). */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/tour";
mkdirSync(OUT, { recursive: true });
const stamp = Date.now();
const email = `tour-${stamp}@teste.local`;
const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "Fabrício" } });
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const house = (await u.rpc("create_household", { p_name: "Casa do tour" })).data;
await u.from("household_stores").insert({ household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" });
for (const [n, q, un] of [["Arroz", 5, "kg"], ["Feijão", 1, "kg"], ["Detergente", 2, "un"], ["Banana", 1, "dz"], ["Leite", 6, "L"]]) {
  const it = (await u.rpc("add_grocery_item", { p_household: house, p_name: n, p_section: null, p_quantity: q, p_unit: un })).data;
  await u.from("grocery_items").update({ auto_price: false }).eq("id", it.id);
  await u.from("purchases").insert({ household_id: house, item_id: it.id, item_name: n, price_paid: 9.9, store_name: "Confiança" });
}
await u.from("rooms").insert([{ household_id: house, name: "Sala", icon: "🛋️", position: 0 }, { household_id: house, name: "Cozinha", icon: "🍳", position: 1 }]);
const rooms = (await u.from("rooms").select("id,name").eq("household_id", house).order("position")).data;
if (rooms?.length) {
  await u.from("home_items").insert([
    { household_id: house, room_id: rooms[0].id, name: "Luminária de piso", priority: "precisa", estimated_price: 349.9, store_url: "https://www.exemplo.com/luminaria" },
    { household_id: house, room_id: rooms[1 % rooms.length].id, name: "Tapete", priority: "quero", estimated_price: 199 },
  ]);
}
const pet = (await u.from("pets").insert({ household_id: house, name: "Salem" }).select("id").single()).data;
await u.from("pet_events").insert({ household_id: house, pet_id: pet.id, kind: "vacina", title: "V4", event_date: "2026-01-10", next_date: "2027-01-10" });
const rec = (await u.from("recipes").insert({ household_id: house, title: "Banoffee", steps: ["Triture o biscoito e misture com a manteiga.", "Cubra com doce de leite e banana."] }).select("id").single()).data;
await u.from("recipe_ingredients").insert([
  { recipe_id: rec.id, household_id: house, position: 0, quantity: 3, unit: "pacote", item: "biscoito maisena" },
  { recipe_id: rec.id, household_id: house, position: 1, quantity: 4, unit: "colher", item: "manteiga", note: "derretida" },
  { recipe_id: rec.id, household_id: house, position: 2, quantity: 300, unit: "g", item: "doce de leite" },
]);

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const shots = [
  ["mercado", "/mercado"],
  ["mercado-item", "/mercado", async (p) => p.getByRole("button", { name: "Editar Arroz" }).click()],
  ["mercado-compra", "/mercado", async (p) => { await p.locator("summary[aria-label=\"Mais opções\"]").click(); await p.getByRole("button", { name: "Registrar compra" }).click(); }],
  ["precos", "/mercado/precos"],
  ["gastos", "/mercado/gastos"],
  ["receitas", "/receitas"],
  ["receita", `/receitas/${rec.id}`],
  ["receita-editar", `/receitas/${rec.id}`, async (p) => p.getByRole("button", { name: "Editar receita" }).click()],
  ["receita-nova", "/receitas/nova"],
  ["casa", "/casa"],
  ["casa-item", "/casa", async (p) => p.getByRole("button", { name: "Editar Luminária de piso" }).click()],
  ["salem", "/salem"],
  ["alertas", "/alertas"],
  ["ajustes", "/ajustes"],
];
for (const [mode, dev, scheme] of [["cel-escuro", devices["iPhone 13"], "dark"], ["cel-claro", devices["iPhone 13"], "light"], ["pc", { viewport: { width: 1280, height: 860 } }, "light"]]) {
  const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1, locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: scheme });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log(`PAGE ERROR ${mode}:`, e.message));
  p.on("console", (m) => m.type() === "error" && console.log(`console ${mode}:`, m.text().slice(0, 200)));
  await p.goto(`${BASE}/login?next=/mercado`);
  await p.getByLabel("E-mail").fill(email);
  await p.getByLabel("Senha").fill("senha-forte-123");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL((x) => x.pathname === "/mercado");
  for (const [name, path, act] of shots) {
    await p.goto(BASE + path);
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(500);
    if (act) { try { await act(p); await p.waitForTimeout(700); } catch (e) { console.log(`sem ação ${name}: ${e.message.split("\n")[0]}`); } }
    await p.screenshot({ path: `${OUT}/${mode}-${name}.png`, fullPage: !act });
  }
  await ctx.close();
}
await browser.close();
console.log("ok", OUT, email);
