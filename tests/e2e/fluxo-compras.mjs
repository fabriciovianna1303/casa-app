/**
 * Lista com total previsto, escolher produtos, compra com marca/peso/quantidade e item da casa lido pelo link.
 * Pré-requisitos: Supabase local e o app com LINK_TEST_ORIGIN=http://127.0.0.1:4050 (`npm start`).
 * Rode: node tests/e2e/fluxo-compras.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const sql = (q) => execSync(`psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -tAc ${JSON.stringify(q)}`).toString().trim();
const email = `compras-${Date.now()}@teste.local`;

// Loja falsa com página de produto (JSON-LD) e imagem
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const shop = createServer((req, res) => {
  if (req.url.startsWith("/img/")) return res.writeHead(200, { "content-type": "image/png" }).end(PNG);
  if (req.url.startsWith("/p/luminaria")) {
    return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<html><head><title>Luminária</title>
      <meta property="og:site_name" content="Loja Teste">
      <script type="application/ld+json">{"@type":"Product","name":"Luminária de Piso Arco Preta","image":"https://loja.teste/img/lum.png","brand":{"@type":"Brand","name":"Tok"},"offers":{"@type":"Offer","price":"349.90","priceCurrency":"BRL"}}</script></head><body></body></html>`);
  }
  if (req.url.startsWith("/aspirador-robo")) return res.writeHead(403).end("Access Denied");
  res.writeHead(404).end();
}).listen(4050, "127.0.0.1");

const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "Compras" } });
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const house = (await u.rpc("create_household", { p_name: "Casa compras" })).data;
await u.from("household_stores").insert({ household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" });
const add = async (name, q, unit) => (await u.rpc("add_grocery_item", { p_household: house, p_name: name, p_section: null, p_quantity: q, p_unit: unit })).data.id;
const arroz = await add("Arroz", 5, "kg");
const leite = await add("Leite", 6, "L");
const cafe = await add("Café", 1, "un");
await u.from("grocery_items").update({ auto_price: false }).in("id", [arroz, leite, cafe]);
// Arroz e Leite com preço atual nas lojas; Café só com o último preço pago; Café sai da lista
await u.from("store_products").insert([
  { household_id: house, item_id: arroz, store_id: "confianca", location: "ConfiancaSorocaba", external_id: "a1", name: "Arroz Camil 5kg", brand: "Camil", pack_qty: 5000, pack_unit: "g", last_price: 27.9, last_available: true, last_checked_at: new Date().toISOString() },
  { household_id: house, item_id: leite, store_id: "confianca", location: "ConfiancaSorocaba", external_id: "l1", name: "Leite Jussara 1 Litro", brand: "Jussara", pack_qty: 1000, pack_unit: "ml", last_price: 4.79, last_available: true, last_checked_at: new Date().toISOString() },
]);
await u.from("purchases").insert({ household_id: house, item_id: cafe, item_name: "Café", price_paid: 18.5, quantity: 1, unit: "un", store_name: "Confiança" });
await u.from("grocery_items").update({ on_list: false }).eq("id", cafe);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
await p.goto(`${BASE}/login?next=/mercado`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL((x) => x.pathname === "/mercado");

// Total previsto: arroz 1 × 27,90 + leite 6 × 4,79 = 56,64
await p.getByTestId("list-total").getByText("R$ 56,64").waitFor();
await p.screenshot({ path: `${OUT}/compras-01-total.png` });
log("total previsto da lista: R$ 56,64 (arroz 5 kg + 6 L de leite pelo menor preço atual)");

// Escolher produtos: Café entra pelo último preço pago
await p.getByRole("button", { name: "Escolher produtos" }).click();
await p.getByRole("checkbox", { name: /Café/ }).check({ timeout: 8000 }).catch(async (e) => { await p.screenshot({ path: `${OUT}/debug-picker.png` }); throw e; });
await p.getByTestId("picker-total").getByText("R$ 75,14").waitFor();
await p.screenshot({ path: `${OUT}/compras-02-escolher.png` });
await p.getByRole("button", { name: /Adicionar 1 produto/ }).click();
await p.getByTestId("list-total").getByText("R$ 75,14").waitFor();
log("escolher produtos: Café entra na lista e o total vai para R$ 75,14");

// Compra com marca, tamanho e quantidade (sugeridos do produto da loja)
await p.getByRole("button", { name: /^(?:Marcar|Desmarcar) arroz/i, pressed: false }).click();
await p.getByRole("button", { name: "Registrar preços" }).click();
const row = p.getByTestId("purchase-row").filter({ hasText: "Arroz" });
if ((await row.getByLabel("Marca").inputValue()) !== "Camil") throw new Error("marca não sugerida");
if ((await row.getByLabel("Peso ou volume").inputValue()) !== "5 kg") throw new Error("tamanho não sugerido");
await row.getByLabel("Preço da embalagem").fill("26,50");
await row.getByText("R$ 5,30/kg").waitFor();
await p.getByLabel("Comprou outro item?").selectOption({ label: "Leite" });
const leiteRow = p.getByTestId("purchase-row").filter({ hasText: "Leite" });
if ((await leiteRow.getByLabel("Qtd.").inputValue()) !== "6") throw new Error("quantidade do leite não sugerida");
await leiteRow.getByLabel("Preço da embalagem").fill("4,59");
await p.getByTestId("purchase-total").getByText("R$ 54,04").waitFor();
await p.screenshot({ path: `${OUT}/compras-03-registrar.png` });
await p.getByRole("button", { name: "Salvar e limpar" }).click();
await p.getByRole("dialog").waitFor({ state: "detached" });
const saved = sql(`select string_agg(item_name||':'||price_paid||':'||quantity||':'||coalesce(brand,'-')||':'||coalesce(pack_qty::text,'-')||coalesce(pack_unit,''), ',' order by item_name) from purchases where household_id='${house}' and created_at > now() - interval '5 minutes' and item_name <> 'Café'`);
if (saved !== "Arroz:26.50:1:Camil:5000g,Leite:4.59:6:Jussara:1000ml") throw new Error("compra salva errada: " + saved);
log("compra com marca, peso e quantidade: Arroz Camil 5 kg a R$ 26,50 (R$ 5,30/kg) e 6 × Leite Jussara 1 L");

// Casa: colar o link do produto lê nome, preço e foto
await p.goto(`${BASE}/casa`);
await p.getByRole("button", { name: "Adicionar", exact: true }).click();
await p.getByLabel("Link do produto").fill("https://loja.teste/p/luminaria");
// Colar o link já lê (sem tocar em "Ler")
await p.getByText("Lido em Loja Teste · marca Tok.").waitFor();
if ((await p.getByLabel("O que comprar").inputValue()) !== "Luminária de Piso Arco Preta") throw new Error("nome não lido");
if ((await p.getByLabel("Preço estimado").inputValue()) !== "349,90") throw new Error("preço não lido");
await p.getByTestId("price-read-at").waitFor();
await p.screenshot({ path: `${OUT}/compras-04-link.png` });
await p.getByRole("button", { name: "Salvar" }).click();
await p.getByRole("button", { name: "Editar Luminária de Piso Arco Preta" }).waitFor();
const item = sql(`select estimated_price||'|'||store_name||'|'||(price_read_at is not null)||'|'||(photo_path like '${house}/casa/%') from home_items where household_id='${house}'`);
if (item !== "349.90|Loja Teste|true|true") throw new Error("item da casa salvo errado: " + item);
await p.getByText(/desde \d{2}\/\d{2}/).first().waitFor();
await p.screenshot({ path: `${OUT}/compras-05-casa.png` });
log("casa: link lido (nome, preço R$ 349,90, foto e loja) com a data da leitura e a data em que entrou");

// Loja que não deixa ler a página (403): o nome sai do link, sem parâmetros de anúncio
await p.getByRole("button", { name: "Adicionar", exact: true }).click();
await p.getByLabel("Link do produto").fill("https://loja.teste/aspirador-robo-xiaomi-s10/p/123/?utm_source=google&gclid=abc");
await p.getByText("loja.teste não deixa o app ler a página. O nome veio do link; digite o preço e, se quiser, a foto.").waitFor();
if ((await p.getByLabel("O que comprar").inputValue()) !== "Aspirador Robo Xiaomi S10") throw new Error("nome do link não usado");
if ((await p.getByLabel("Link do produto").inputValue()) !== "https://loja.teste/aspirador-robo-xiaomi-s10/p/123/") throw new Error("link não foi limpo");
log("casa: loja que bloqueia leitura (403) → nome do link e aviso para digitar o preço");

await browser.close();
shop.close();
console.log("TUDO OK");
