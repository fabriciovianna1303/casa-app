/**
 * Produtos sem lista → criar lista → escolher o mercado de cada produto → total por mercado e economia. Sem Docker: Supabase falso.
 * export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=teste
 * npm run build && npx next start -p 3105
 * Rode: CHROME_PATH=... node tests/e2e/fluxo-carrinho.mjs /tmp/telas
 */
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright-core";
import { startMockSupabase } from "./mock-supabase.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3105";
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const must = (ok, msg) => { if (!ok) throw new Error(msg); };

const HH = "00000000-0000-4000-8000-0000000000aa";
const now = new Date().toISOString();
const STORES = { confianca: "Confiança", tauste: "Tauste", tenda: "Tenda Atacado", pao: "Pão de Açúcar", atacadao: "Atacadão" };
const SECTIONS = ["Hortifrúti", "Padaria", "Açougue e peixaria", "Frios e laticínios", "Mercearia", "Higiene"];
// [nome, setor, quantidade, unidade, último pago, { mercado: [produto, marca, preço] }]
const PRODUCTS = [
  ["Salsicha", 3, 1, "un", 12.96, { pao: ["Salsicha Perdigão 450g", "Perdigão", 6.7], tauste: ["Salsicha Perdigão 500g", "Perdigão", 12.87], tenda: ["Salsicha Perdigão 500g", "Perdigão", 13.99], confianca: ["Salsicha Perdigão 500g", "Perdigão", 6.48] }],
  ["Palmito", 4, 1, "un", 22.9, { confianca: ["Palmito Lapap 270g", "Lapap", 20.39], tauste: ["Palmito Lapap 270g", "Lapap", 19.39] }],
  ["Filé de tilápia", 2, 1, "un", 42.9, { tauste: ["Filé de Tilápia Copacol 800g", "Copacol", 39.9], tenda: ["Filé de Tilápia Copacol 800g", "Copacol", 39.9], atacadao: ["Filé de Tilápia Copacol 800g", "Copacol", 37.9] }],
  ["Extrato de tomate", 4, 2, "un", 4.7, { tauste: ["Extrato de Tomate Elefante 130g", "Elefante", 4.47], confianca: ["Extrato de Tomate Elefante 130g", "Elefante", 4.99], tenda: ["Extrato de Tomate Elefante 130g", "Elefante", 4.49] }],
  ["Creme dental", 5, 1, "un", 22.9, { atacadao: ["Creme Dental Colgate Total 270g", "Colgate", 21.9], tauste: ["Creme Dental Colgate Total 270g", "Colgate", 24.78], confianca: ["Creme Dental Colgate Total 270g", "Colgate", 22.4] }],
  ["Alface hidropônica", 0, 1, "maço", null, {}],
];
const tables = {
  members: [], purchases: [], store_products: [], household_stores: [], price_snapshots: [],
  stores: Object.entries(STORES).map(([id, name]) => ({ id, name, status: "ok", cities: [] })),
  grocery_sections: SECTIONS.map((name, i) => ({ id: `s${i}`, household_id: HH, name, icon: null, position: i + 1 })),
  grocery_items: PRODUCTS.map(([name, s, quantity, unit], i) => ({ id: `item-${i}`, household_id: HH, section_id: `s${s}`, name, quantity, unit, note: null, on_list: false, checked: false, checked_at: null, is_staple: i === 0, times_added: 1, last_added_at: now, updated_at: now, monitored: true, auto_price: false, auto_checked_at: now, preferred_brand: null, variety: null, accepted_brands: [] })),
  grocery_lists: [{ id: "lista", household_id: HH, name: "Lista atual", is_default: true, position: 0, created_at: "2026-01-01", base_store_id: null }],
  grocery_list_items: [],
};
PRODUCTS.forEach(([name, , , , paid, offers], i) => {
  if (paid) tables.purchases.push({ id: `c${i}`, household_id: HH, item_id: `item-${i}`, item_name: name, price_paid: paid, purchased_at: "2026-12-11", store_name: "Confiança", brand: null, pack_qty: null, pack_unit: null, created_at: now });
  for (const [store_id, [product, brand, price]] of Object.entries(offers)) {
    const g = Number(product.match(/(\d+)g/)[1]);
    tables.store_products.push({ id: `${i}-${store_id}`, household_id: HH, item_id: `item-${i}`, store_id, location: null, external_id: `${i}`, name: product, brand, url: null, image_url: null, pack_qty: g, pack_unit: "g", last_price: price, last_available: true, last_checked_at: now, auto: true, ean: null });
  }
});
const db = startMockSupabase(tables, {
  functions: {
    precos: (b) => (b.action === "search" ? { results: [{ externalId: "novo", name: "Alface Hidropônica Crespa", brand: "Dterra", url: null, imageUrl: null, pack: null, price: 6.95, listPrice: null, onSale: false, available: true }] } : { results: [], checked: 0, failed: 0 }),
  },
});
tables.members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, " ");
let page;
try {
  const errors = [];
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
  const p = (page = await ctx.newPage());
  p.setDefaultTimeout(10_000);
  p.on("pageerror", (e) => errors.push(e.message));
  const fits = async (name) => must((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${name}: mais larga que a tela`);
  await p.goto(`${BASE}/login?next=/mercado`);
  await p.getByLabel("E-mail").fill("carrinho@teste.local");
  await p.getByLabel("Senha").fill("senha-de-teste");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();

  // 1. Produtos sem lista nenhuma
  await p.getByRole("button", { name: "Sem lista" }).and(p.locator("[aria-pressed=true]")).waitFor();
  await p.getByTestId("product-row").first().waitFor();
  await p.getByTestId("filter-queda").waitFor();
  await p.screenshot({ path: `${OUT}/carrinho-1-inicio.png` });
  await fits("início");
  const refBar = p.getByTestId("price-reference");
  const row = (name) => p.getByTestId("product-row").filter({ has: p.getByRole("button", { name: `Ver preços de ${name}`, exact: true }) });
  await row("Salsicha").getByText("R$ 6,48").waitFor();
  await refBar.getByRole("button", { name: /^Tauste/ }).click();
  await row("Salsicha").getByText(/^Tauste · 49,7% mais barato no Confiança/).waitFor();
  await row("Salsicha").getByTestId("row-price").getByText("R$ 12,87").waitFor();
  await row("Palmito").getByText(/^Tauste, o menor de 2 mercados/).waitFor();
  await p.getByTestId("filter-outro").click();
  must((await row("Palmito").count()) === 0 && (await row("Salsicha").count()) === 1, "“Mais barato em outro” mostrou o produto errado");
  await p.getByTestId("filter-todos").click();
  await p.locator("[aria-label=Mostrar]").evaluate((e) => (e.scrollLeft = 0));
  await p.screenshot({ path: `${OUT}/carrinho-12-referencia.png` });
  await row("Salsicha").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/carrinho-13-referencia-produtos.png` });
  await fits("referência");
  await p.reload();
  await refBar.getByRole("button", { name: /^Tauste/ }).and(p.locator("[aria-pressed=true]")).waitFor();
  await refBar.getByRole("button", { name: /^Atacadão/ }).click();
  await row("Palmito").getByText("Sem preço no Atacadão · preço do Tauste").waitFor();
  await row("Palmito").getByTestId("row-price").getByText("R$ 19,39").waitFor();
  await refBar.getByRole("button", { name: /^Tauste/ }).click();
  log("mercado de referência: preço do Tauste em tudo, filtros, lembrado ao reabrir");
  for (const [name] of PRODUCTS) await p.getByRole("button", { name: `Adicionar ${name}`, exact: true }).click();
  must(tables.grocery_list_items.length === 0, "a seleção sem lista não pode gravar em lista");
  await p.reload();
  await p.getByTestId("open-summary").getByText("6 produtos").waitFor();
  log("produtos aparecem sem lista; a seleção fica no aparelho e nada entra em lista");

  // 2. Tirar e criar a lista
  await p.getByRole("button", { name: "Diminuir Creme dental" }).click();
  await p.getByTestId("open-summary").getByText("5 produtos").waitFor();
  await p.getByRole("button", { name: "Adicionar Creme dental" }).click();
  await p.getByTestId("open-summary").click();
  await p.screenshot({ path: `${OUT}/carrinho-2-resumo.png` });
  await p.getByRole("dialog").getByTestId("save-selection").click();
  await p.getByLabel("Nome da lista").fill("Compra do mês");
  await p.getByRole("button", { name: "Criar lista com 6 produtos" }).click();
  await p.getByRole("button", { name: /Compra do mês/ }).and(p.locator("[aria-pressed=true]")).waitFor();
  const list = tables.grocery_lists.find((l) => l.name === "Compra do mês");
  const rowOf = (name) => tables.grocery_list_items.find((r) => r.list_id === list.id && r.item_id === `item-${PRODUCTS.findIndex((x) => x[0] === name)}`);
  must(tables.grocery_list_items.filter((r) => r.list_id === list.id && r.on_list).length === 6, "a lista não recebeu os 6 produtos");
  must(list.base_store_id === "tauste", "a lista nova deveria começar no mercado de referência");
  log("seleção vira a lista “Compra do mês” com 6 produtos, no mercado de referência");

  // 3. Preços: tudo começa no mesmo mercado
  await p.getByTestId("open-summary").click();
  await p.getByRole("dialog").getByTestId("compare-list").click();
  await p.waitForURL(/\/mercado\/precos/);
  await p.getByTestId("cart-total").getByText("R$ 105,88").waitFor(); // Tauste: 12,87 + 19,39 + 39,90 + 2 × 4,47 + 24,78
  must((await p.getByTestId("store-cart").count()) === 0, "deveria começar em um mercado só");
  await p.screenshot({ path: `${OUT}/carrinho-3-precos.png` });
  await fits("preços");
  log("tudo começa no Tauste (o que tem mais produtos): R$ 105,88");

  // 4. Escolher outro mercado para um produto
  await p.getByTestId("price-row").filter({ hasText: "Salsicha" }).getByTestId("store-option").filter({ hasText: "Confiança" }).click();
  await p.getByTestId("cart-total").getByText("R$ 99,49").waitFor();
  const bar = await text(p.getByTestId("cart-bar"));
  must(/Tauste \(5\) R\$ 93,01/.test(bar) && /Confiança \(1\) R\$ 6,48/.test(bar) && /economia de R\$ 6,39/.test(bar), "barra errada: " + bar);
  await p.waitForTimeout(400);
  must(rowOf("Salsicha").store_id === "confianca" && list.base_store_id === "tauste", "a escolha não foi gravada");
  log("salsicha no Confiança: Tauste (5) R$ 93,01 + Confiança (1) R$ 6,48, economia de R$ 6,39");

  // 5. Onde ainda dá para economizar, e a decisão continua da pessoa
  await p.getByTestId("open-swaps").click();
  const sheet = p.getByRole("dialog", { name: "Onde economizar" });
  await sheet.getByRole("button", { name: "Levar Creme dental no Atacadão" }).waitFor();
  await p.screenshot({ path: `${OUT}/carrinho-4-trocas.png` });
  await sheet.getByRole("button", { name: "Levar Creme dental no Atacadão" }).click();
  await sheet.getByRole("button", { name: "Fechar" }).click();
  await p.getByTestId("cart-total").getByText("R$ 96,61").waitFor();
  await p.getByTestId("price-row").filter({ hasText: "Palmito" }).getByTestId("store-option").filter({ hasText: "Confiança" }).click();
  await p.getByTestId("cart-total").getByText("R$ 97,61").waitFor();
  await p.evaluate(() => scrollTo(0, 0));
  await p.screenshot({ path: `${OUT}/carrinho-5-dividido.png`, fullPage: true });
  log("troca sugerida aceita e escolha mais cara respeitada: R$ 97,61");

  // 6. Tudo no mesmo mercado de novo, com desfazer
  await p.getByTestId("base-store").filter({ hasText: "Confiança" }).click();
  await p.getByText("Sem preço no Confiança. Escolha outro mercado para entrar na soma.").first().waitFor();
  await p.getByRole("button", { name: "Desfazer" }).click();
  await p.getByTestId("cart-total").getByText("R$ 97,61").waitFor();
  await p.waitForTimeout(400);
  must(list.base_store_id === "tauste" && rowOf("Palmito").store_id === "confianca", "desfazer não voltou as escolhas");
  log("tudo no Confiança e desfazer");

  // 7. A lista e o modo mercado respeitam a escolha
  await p.goto(`${BASE}/mercado?lista=${list.id}`);
  await p.getByTestId("list-total").getByText("R$ 97,61").waitFor();
  must((await p.getByTestId("store-cart").count()) === 3, "a lista deveria mostrar 3 mercados");
  await p.screenshot({ path: `${OUT}/carrinho-6-lista.png`, fullPage: true });
  await p.getByTestId("open-shopping").click();
  const shop = p.getByRole("dialog", { name: /Modo mercado/ });
  await shop.getByRole("button", { name: "Confiança · 2" }).click();
  await shop.getByText("0 de 2").waitFor();
  await p.screenshot({ path: `${OUT}/carrinho-7-no-mercado.png` });
  await shop.getByRole("button", { name: /^Salsicha/, pressed: false }).click();
  await shop.getByText("1 de 2").waitFor();
  log("no Confiança aparecem só os 2 itens dele");

  // 8. Vincular produto pergunta antes de gravar
  tables.household_stores.push({ household_id: HH, store_id: "tauste", location: "x", store: { ...tables.stores.find((s) => s.id === "tauste"), locations: [] } });
  await p.goto(`${BASE}/mercado`);
  await p.getByRole("button", { name: "Ver preços de Alface hidropônica" }).click();
  const links = () => tables.store_products.filter((x) => x.external_id === "novo").length;
  await p.getByRole("button", { name: "Vincular", exact: true }).click();
  const ask = p.getByRole("dialog", { name: "Salvar alterações?" });
  await ask.getByText("a Alface hidropônica no Tauste").waitFor();
  await p.screenshot({ path: `${OUT}/carrinho-10-confirmar.png` });
  await ask.getByRole("button", { name: "Não" }).click();
  await ask.waitFor({ state: "hidden" });
  must(links() === 0, "“Não” gravou o vínculo");
  await p.getByRole("button", { name: "Vincular", exact: true }).click();
  await p.keyboard.press("Escape");
  await ask.waitFor({ state: "hidden" });
  must(links() === 0 && (await p.getByRole("dialog", { name: "Alface hidropônica" }).isVisible()), "Esc deve fechar só a pergunta, sem gravar");
  await p.getByRole("button", { name: "Vincular", exact: true }).click();
  await ask.getByRole("button", { name: "Sim, salvar" }).click();
  await p.getByTestId("linked-product").getByText("R$ 6,95").waitFor();
  must(links() === 1, "“Sim” não gravou o vínculo");
  log("vincular pergunta antes: Não e Esc não gravam, Sim grava");
  const trash = p.getByRole("button", { name: "Desvincular Alface Hidropônica Crespa" });
  const askOut = p.getByRole("dialog", { name: "Desvincular produto?" });
  await trash.click();
  await askOut.getByText("histórico de preços").waitFor();
  await p.screenshot({ path: `${OUT}/carrinho-11-desvincular.png` });
  await askOut.getByRole("button", { name: "Não" }).click();
  await askOut.waitFor({ state: "hidden" });
  must(links() === 1, "“Não” desvinculou o produto");
  await trash.click();
  await p.keyboard.press("Escape");
  await askOut.waitFor({ state: "hidden" });
  must(links() === 1 && (await trash.isVisible()), "Esc deve fechar só a pergunta, sem desvincular");
  await trash.click();
  await askOut.getByRole("button", { name: "Sim, desvincular" }).click();
  await askOut.waitFor({ state: "hidden" });
  must(links() === 0, "“Sim” não desvinculou o produto");
  log("desvincular pergunta antes: Não e Esc mantêm, Sim desvincula");

  // 9. Casos reais: a granel, por unidade e outra marca
  const addReal = (id, name, s, quantity, unit, offers) => {
    tables.grocery_items.push({ ...tables.grocery_items[0], id, name, section_id: `s${s}`, quantity, unit, is_staple: false });
    for (const [store_id, product, brand, price, g] of offers) tables.store_products.push({ ...tables.store_products[0], id: `${id}-${store_id}`, item_id: id, store_id, external_id: id, name: product, brand, pack_qty: g, pack_unit: g ? "g" : null, last_price: price });
  };
  addReal("alho", "Alho", 0, 200, "g", [["atacadao", "Alho a granel Quilo", null, 19.9, null], ["tauste", "Alho Selecionado Roxito Pacote 200g", "Roxito", 11.98, 200], ["tenda", "Alho Select 200g", "Select", 9.39, 200]]);
  addReal("laranja", "Laranja", 0, 1, "kg", [["tenda", "Laranja Pera Unidade", null, 1, null], ["tauste", "Laranja 1000g", null, 2.95, 1000], ["confianca", "Laranja Pera 1kg", null, 4.98, 1000]]);
  addReal("ketchup", "Ketchup", 4, null, null, [["atacadao", "Ketchup Bonare Tradicional 360g", "Bonare", 4.79, 360], ["tauste", "Ketchup Hellmann's Tradicional Frasco 380g", "Hellmann'S", 12.75, 380], ["tenda", "Ketchup Hellmann's Tradicional 380 g", "Hellmann's", 10.59, 380]]);
  tables.purchases.push({ ...tables.purchases[0], id: "ck", item_id: "ketchup", item_name: "Ketchup", price_paid: 11.9, brand: "Hellmann's" });
  await p.goto(`${BASE}/mercado`);
  await refBar.getByRole("button", { name: "Menor preço" }).click();
  await row("Alho").getByText(/^Atacadão, o menor de 3 mercados/).waitFor();
  await row("Alho").getByTestId("row-price").getByText(/R\$\s19,90\/kg/).waitFor();
  await row("Laranja").getByText(/^Tauste, o menor de 3 mercados/).waitFor();
  await row("Laranja").getByTestId("row-price").getByText("R$ 2,95").waitFor();
  await row("Ketchup").getByText("outra marca, não Hellmann's").waitFor();
  await row("Ketchup").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/carrinho-14-menor-preco.png` });
  await refBar.getByRole("button", { name: /^Tauste/ }).click();
  await row("Ketchup").getByText("(outra marca: Bonare)").waitFor();
  must((await row("Alho").getByText("outra marca").count()) === 0, "hortifrúti não deve avisar marca");
  await row("Ketchup").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/carrinho-15-outra-marca.png` });
  await fits("outra marca");
  log("menor preço na mesma quantidade; outra marca avisada, menos em hortifrúti");

  await p.getByTestId("filter-diferenca").click();
  await p.getByTestId("spread").first().waitFor();
  const diffs = (await p.getByTestId("spread").allInnerTexts()).map((t) => Number(t.match(/R\$\s([\d.,]+) de diferença/)[1].replace(".", "").replace(",", ".")));
  must(diffs.length >= 6 && diffs.every((v, i) => !i || v <= diffs[i - 1]), "fora de ordem: " + diffs.join(" | "));
  must((await row("Alface hidropônica").count()) === 0, "sem preço não entra na diferença");
  await row("Ketchup").getByText("Menor no Atacadão, maior no Tauste").waitFor();
  await row("Ketchup").getByText("Marcas diferentes: Bonare no menor, Hellmann'S no maior").waitFor();
  await p.getByTestId("spread").first().evaluate((e) => e.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/carrinho-16-diferenca.png` });
  await fits("maior diferença");
  await p.getByTestId("only-same-brand").click();
  await row("Ketchup").getByText("Menor no Tenda Atacado, maior no Tauste").waitFor();
  await row("Ketchup").getByText(/R\$\s2,16 de diferença/).waitFor();
  await row("Ketchup").getByTestId("row-price").getByText("R$ 10,59").waitFor();
  must((await p.getByText("Marcas diferentes").count()) === 0, "“Só mesma marca” mostrou marcas diferentes");
  await p.getByTestId("spread").first().evaluate((e) => e.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/carrinho-18-mesma-marca.png` });
  await fits("mesma marca");
  await p.getByTestId("only-same-brand").click();
  await row("Ketchup").getByText("Marcas diferentes").waitFor();
  log("maior diferença entre mercados no topo: R$ " + diffs.join(", "));

  // 10. Computador
  const d = (page = await ctx.browser().newPage({ storageState: await ctx.storageState(), viewport: { width: 1280, height: 860 }, colorScheme: "dark", locale: "pt-BR" }));
  d.on("pageerror", (e) => errors.push(e.message));
  await d.goto(`${BASE}/mercado`);
  await d.getByTestId("product-row").first().waitFor();
  await d.getByRole("button", { name: /Compra do mês/ }).click();
  await d.locator("aside").getByTestId("selection-total").waitFor();
  await d.waitForTimeout(500);
  await d.screenshot({ path: `${OUT}/carrinho-8-desktop-inicio.png` });
  must(await d.getByTestId("price-reference").isVisible(), "referência deveria aparecer no computador");
  const nav = d.getByRole("group", { name: "Mostrar" });
  must((await nav.boundingBox()).height < 60 && (await d.getByTestId("price-reference").boundingBox()).height < 60, "os botões deveriam ficar em uma linha");
  must(await nav.evaluate((e) => e.scrollWidth > e.clientWidth), "o teste precisa de filtros além da largura");
  await nav.locator("xpath=..").locator("button[tabindex='-1']").last().click();
  await d.waitForTimeout(700);
  must(await nav.evaluate((e) => e.scrollLeft > 50), "a seta não moveu os filtros");
  await d.getByTestId("filter-diferenca").click();
  await d.getByTestId("spread").first().waitFor();
  await d.waitForTimeout(400);
  await d.screenshot({ path: `${OUT}/carrinho-17-desktop-diferenca.png` });
  await d.getByTestId("only-same-brand").click();
  await d.waitForTimeout(400);
  await d.screenshot({ path: `${OUT}/carrinho-19-desktop-mesma-marca.png` });
  await d.goto(`${BASE}/mercado/precos?lista=${list.id}`);
  await d.getByTestId("price-row").first().waitFor();
  await d.waitForTimeout(500);
  await d.screenshot({ path: `${OUT}/carrinho-9-desktop-precos.png` });
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} catch (e) {
  await page?.screenshot({ path: `${OUT}/carrinho-erro.png` });
  throw e;
} finally {
  await browser.close();
  db.close();
}
