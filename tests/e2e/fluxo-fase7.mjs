/**
 * Fase 7: QR Code do cupom (foto e link) com Sefaz falsa, gastos por mês, histórico de preço e alertas não lidos.
 * Pré-requisitos: `npx supabase start`, `npm run build`, e o app rodando com a Sefaz falsa:
 *   NFCE_TEST_ORIGIN=http://127.0.0.1:4040 npm start
 * Rode: node tests/e2e/fluxo-fase7.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";
import QRCode from "qrcode";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const stamp = Date.now();
const email = `fase7-${stamp}@teste.local`;
const KEY = String(stamp).padEnd(44, "7");
const NFCE = `https://www.nfce.fazenda.sp.gov.br/qrcode?p=${KEY}|2|1|1|ABCDEF`;

// Sefaz falsa: a mesma página do teste de unidade, com a chave deste teste
const html = readFileSync(new URL("../../src/lib/__tests__/fixtures/nfce-sp.html", import.meta.url), "utf8")
  .replace(/\d{4}( \d{4}){10}/, KEY.replace(/(\d{4})(?=\d)/g, "$1 "));
const hits = [];
const sefaz = createServer((req, res) => {
  hits.push(req.url);
  if (!req.url.startsWith("/qrcode")) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": "text/html; charset=iso-8859-1" }).end(Buffer.from(html, "latin1"));
}).listen(4040);

const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
const { error } = await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "F7" } });
if (error) throw error;
const asU = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await asU.auth.signInWithPassword({ email, password: "senha-forte-123" });
const house = (await asU.rpc("create_household", { p_name: "Casa F7" })).data;
await asU.from("household_stores").insert({ household_id: house, store_id: "tauste", location: "sorocaba1" });
const add = async (name) => (await asU.rpc("add_grocery_item", { p_household: house, p_name: name, p_section: null, p_quantity: null, p_unit: null })).data.id;
const arroz = await add("Arroz");
const detergente = await add("Detergente");
await add("Banana");
await add("Café");

// Compras antigas para o gráfico e um produto com histórico de preço
for (const [d, v] of [["2026-10-10", 380], ["2026-11-08", 455.5]]) {
  await asU.from("purchases").insert({ household_id: house, item_name: "Compra do mês", price_paid: v, store_name: "Confiança", purchased_at: d });
}
await asU.from("grocery_items").update({ monitored: true }).eq("id", arroz);
const sp = (await asU.from("store_products").insert({ household_id: house, item_id: arroz, store_id: "tauste", location: "sorocaba1", external_id: `arroz${stamp}`, name: "Arroz Tio João 5kg" }).select("id").single()).data.id;
const day = (n) => new Date(Date.now() - n * 86400_000).toISOString();
await admin.from("price_snapshots").insert([
  { household_id: house, store_product_id: sp, price: 29.9, collected_at: day(40), source: "auto" },
  { household_id: house, store_product_id: sp, price: 31.5, collected_at: day(20), source: "auto" },
  { household_id: house, store_product_id: sp, price: 34.9, collected_at: day(1), source: "auto" },
]);
await admin.from("store_products").update({ last_price: 34.9, last_checked_at: day(0), last_available: true }).eq("id", sp);

const qr = "/tmp/cupom-qr.png";
await QRCode.toFile(qr, NFCE, { width: 600, margin: 4 });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
await p.goto(`${BASE}/login?next=/mercado`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL(/\/mercado/);
await p.getByRole("button", { name: /^Arroz/ }).waitFor().catch(async (e) => { await p.screenshot({ path: `${OUT}/erro.png` }); console.log(p.url()); throw e; });

// 1) Foto do QR Code → revisão
await p.getByLabel("Mais opções").click();
await p.getByRole("button", { name: "Ler QR Code do cupom" }).click();
await p.screenshot({ path: `${OUT}/fase7-01-cupom.png` });
await p.getByLabel("Foto do QR Code do cupom").setInputFiles(qr);
const lines = p.getByRole("list", { name: "Itens do cupom" });
await lines.waitFor({ timeout: 20000 });
if (!hits.some((h) => h.includes(KEY))) throw new Error("a Sefaz falsa não foi consultada com a chave do QR Code");
await p.getByText("SUPERMERCADOS TAUSTE LTDA").first().waitFor();
if ((await p.getByLabel("Loja").inputValue()) !== "tauste") throw new Error("loja do cupom não reconhecida");
if ((await p.getByLabel("Item da lista para ARROZ TIO JOÃO T1 5KG").inputValue()) !== arroz) throw new Error("arroz não ligado ao item da lista");
if ((await p.getByLabel("Item da lista para DETERG YPE NEUTRO 500ML").inputValue()) !== detergente) throw new Error("detergente não ligado");
// Fralda não é da lista: só registra o gasto; leite em pó ninguém comprou de propósito: desmarca
await p.getByLabel("Registrar F INF NAN COMF 0-6M").uncheck();
await p.screenshot({ path: `${OUT}/fase7-02-revisar.png`, fullPage: true });
await p.getByRole("button", { name: "Registrar preços" }).click();
await p.getByText(/itens do cupom saíram da lista/).waitFor().catch(async (e) => { await p.screenshot({ path: `${OUT}/erro.png`, fullPage: true }); throw e; });
log("foto do QR Code lida, Sefaz consultada, itens ligados à lista e tirados dela");

let rows = [];
for (let i = 0; i < 20 && rows.length < 3; i++) {
  ({ data: rows } = await asU.from("purchases").select("item_id, item_name, price_paid, quantity, unit, purchased_at, store_id").not("receipt_id", "is", null));
  if (rows.length < 3) await p.waitForTimeout(300);
}
const a = rows.find((r) => r.item_id === arroz);
if (rows.length !== 3 || !a || Number(a.price_paid) !== 28.9 || a.purchased_at !== "2026-12-05" || a.store_id !== "tauste") throw new Error("compras do cupom erradas: " + JSON.stringify(rows));
const banana = rows.find((r) => r.item_name.includes("BANANA") || r.item_name === "Banana");
if (!banana || Number(banana.quantity) !== 1.235 || banana.unit !== "kg") throw new Error("banana (kg) errada: " + JSON.stringify(banana));
log("3 compras gravadas com preço, quantidade, unidade, data do cupom e loja");

// 2) Mesmo cupom pelo link: já registrado
await p.getByLabel("Mais opções").click();
await p.getByRole("button", { name: "Ler QR Code do cupom" }).click();
await p.getByRole("button", { name: "Link" }).click();
await p.getByLabel("Link da nota fiscal").fill(NFCE);
await p.getByRole("button", { name: "Ler", exact: true }).click();
await lines.waitFor();
await p.getByRole("button", { name: "Registrar preços" }).click();
await p.getByText("Este cupom já foi registrado.").waitFor();
// Link que não é da Sefaz
await p.getByRole("button", { name: "Voltar" }).first().click();
await p.getByLabel("Link da nota fiscal").fill("https://exemplo.com/qrcode?p=1");
await p.getByRole("button", { name: "Ler", exact: true }).click();
await p.getByText("Este QR Code não é de uma nota fiscal (NFC-e).").waitFor();
log("link: cupom repetido bloqueado; link de fora da Sefaz recusado");
await p.keyboard.press("Escape");

// 3) Gastos
await p.goto(`${BASE}/mercado/gastos`);
await p.getByRole("img", { name: /Gasto no mercado por mês/ }).waitFor();
const total = 28.9 + 8.37 + 8.62; // arroz + 3 detergentes + banana (1,235 kg × 6,98)
const brl = (n) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n).replace(/\s/g, " ");
const hero = (await p.getByRole("region", { name: "Resumo do mês" }).innerText()).replace(/\s/g, " ");
if (!hero.includes(brl(total))) throw new Error(`total do mês errado: ${hero} (esperado ${brl(total)})`);
if (!hero.includes(`${brl(455.5 - total)} a menos que em novembro`)) throw new Error("comparação com o mês anterior: " + hero);
await p.getByTestId("receipt").first().waitFor();
await p.screenshot({ path: `${OUT}/fase7-03-gastos.png`, fullPage: true });
await p.getByRole("img", { name: /Gasto no mercado por mês/ }).scrollIntoViewIfNeeded();
await p.screenshot({ path: `${OUT}/fase7-03b-grafico.png` });
await p.getByRole("button", { name: "novembro" }).click();
await p.getByRole("region", { name: "Resumo do mês" }).getByText(brl(455.5)).waitFor();
log("gastos: total de dezembro, comparação com novembro, cupom listado");

// 4) Histórico de preço do arroz
await p.goto(`${BASE}/mercado/precos`);
await p.getByTestId("price-row").first().click();
await p.getByTestId("price-history").waitFor();
await p.getByRole("img", { name: /Preço nos últimos 90 dias, comparado com os R\$ 28,90 pagos/ }).waitFor();
await p.waitForTimeout(500);
await p.getByTestId("price-history").scrollIntoViewIfNeeded();
await p.getByTestId("price-history").hover({ position: { x: 150, y: 120 } });
await p.screenshot({ path: `${OUT}/fase7-04-historico.png` });
log("histórico de 90 dias com a linha do preço pago");
await p.keyboard.press("Escape");

// 5) Alertas não lidos: contador na aba, some ao abrir
await admin.from("alerts").insert([
  { household_id: house, kind: "basket_up", title: "Limpeza: cesta subiu 6,2%", body: "3 itens custam R$ 58,40 hoje.", dedupe_key: `t1-${stamp}` },
  { household_id: house, kind: "price_down", title: "Arroz: caiu 8%", body: "R$ 30,27 no Tauste.", dedupe_key: `t2-${stamp}` },
]);
await p.goto(`${BASE}/mercado`);
const tab = p.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: /^Alertas\W+2 alertas novos$/ });
await tab.waitFor({ timeout: 15000 });
await p.screenshot({ path: `${OUT}/fase7-05-aba.png` });
await tab.click();
await p.getByText("Limpeza: cesta subiu 6,2%").waitFor();
await p.getByText("(novo)").first().waitFor({ state: "attached" });
await p.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Alertas", exact: true }).waitFor();
await p.screenshot({ path: `${OUT}/fase7-06-alertas.png`, fullPage: true });
log("alertas novos: contador na aba, marcados como novos e lidos ao abrir");

await browser.close();
sefaz.close();
console.log("TUDO OK");
