/**
 * As quatro páginas do Mercado: Produtos → carrinho → Listas (um carrinho por mercado) → Comparativos → Notas. Sem Docker: Supabase falso.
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
// Mercados da casa, um similar, um produto novo e o preço de ontem
tables.household_stores = tables.stores.map((s) => ({ household_id: HH, store_id: s.id, location: "x", store: { ...s, locations: [] } }));
tables.store_products.find((x) => x.id === "1-tauste").is_similar = true; // palmito no Tauste
const ontem = new Date(Date.now() - 86400000).toISOString();
tables.price_snapshots.push({ id: 1, household_id: HH, store_product_id: "0-tauste", price: 15.5, collected_at: ontem });
tables.receipts = [
  { id: "n1", household_id: HH, store_name: "Confiança", issued_at: "2026-12-11", total: 614.64, reference_at: null, items: [{ count: 2 }] },
  { id: "n2", household_id: HH, store_name: "Tauste", issued_at: "2026-11-14", total: 100, reference_at: null, items: [{ count: 1 }] },
  { id: "n3", household_id: HH, store_name: "Tauste", issued_at: "2025-12-20", total: 50.5, reference_at: null, items: [{ count: 0 }] },
];
tables.purchases.forEach((x) => { x.receipt_id = "n1"; x.quantity = 1; });
tables.purchases.push({ ...tables.purchases[0], id: "c9", receipt_id: "n2", price_paid: 10 });
const calls = [];
const db = startMockSupabase(tables, {
  rpc: {
    add_grocery_item_to_list: (b) => {
      let item = tables.grocery_items.find((x) => x.name.toLowerCase() === b.p_name.toLowerCase());
      if (!item) tables.grocery_items.push((item = { ...tables.grocery_items[0], id: `novo-${tables.grocery_items.length}`, name: b.p_name, section_id: b.p_section, quantity: b.p_quantity, unit: b.p_unit }));
      const patch = { on_list: true, checked: false, checked_at: null, quantity: b.p_quantity ?? item.quantity, unit: b.p_unit ?? item.unit };
      const line = tables.grocery_list_items.find((r) => r.list_id === b.p_list && r.item_id === item.id);
      if (line) Object.assign(line, patch);
      else tables.grocery_list_items.push({ list_id: b.p_list, item_id: item.id, household_id: HH, store_id: null, ...patch });
      return item;
    },
  },
  functions: {
    precos: (b) => (calls.push(b), b.action === "search" ? { results: [{ externalId: "novo", name: "Alface Hidropônica Crespa", brand: "Dterra", url: null, imageUrl: null, pack: null, price: 6.95, listPrice: null, onSale: false, available: true }] } : { results: [], checked: 0, failed: 0 }),
  },
});
tables.members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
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

  const shot = async (page, name, fullPage = true) => { await page.waitForTimeout(350); await page.screenshot({ path: `${OUT}/mercado-${name}.png`, fullPage }); };
  const row = (name) => p.getByTestId("product-row").filter({ has: p.getByRole("button", { name: `Detalhes de ${name}`, exact: true }) });

  // 1. Produtos: sem mercado, só a lista
  await row("Salsicha").waitFor();
  await p.getByText("Sem preço e sem mercado.").waitFor();
  must((await p.getByText("R$").count()) === 0, "sem mercado não pode haver preço");
  must((await p.getByRole("heading", { level: 2 }).allInnerTexts()).includes("Mercearia"), "faltou separar por departamento");
  await fits("produtos");
  await shot(p, "1-produtos-lista");
  await p.getByRole("combobox", { name: "Supermercado" }).selectOption("tauste");
  await row("Salsicha").getByText("R$ 12,87").waitFor();
  const status = async (name) => row(name).getAttribute("data-status");
  must((await status("Salsicha")) === "ok" && (await status("Palmito")) === "similar" && (await status("Alface hidropônica")) === "out", "situação errada");
  must(calls.some((c) => c.action === "refresh" && c.storeId === "tauste"), "trocar de mercado deveria sincronizar");
  await p.getByTestId("sync-status").getByText(/^Preços do Tauste consultados hoje/).waitFor();
  await fits("produtos com mercado");
  await shot(p, "2-produtos-tauste");
  await p.getByTestId("status-similar").click();
  must((await p.getByTestId("product-row").count()) === 1, "filtro de similares");
  await row("Palmito").getByRole("button", { name: "Serve para nós" }).click();
  await p.waitForTimeout(500);
  must(tables.store_products.find((x) => x.id === "1-tauste").accepted === true, "o similar não foi aceito");
  await p.getByText("Nenhum produto com esse filtro.").waitFor();
  await p.getByTestId("status-similar").click();
  must((await status("Palmito")) === "ok", "similar aceito deveria ficar disponível");
  log("Produtos: só a lista sem mercado; com o Tauste, preço, verde, amarelo e vermelho; similar aceito vira disponível");

  // 2. Cadastrar pelo pop-up e pôr no carrinho
  await p.getByRole("button", { name: "Adicionar produto" }).click();
  const form = p.getByRole("dialog", { name: "Adicionar produto" });
  await form.getByRole("button", { name: "Pôr no carrinho" }).click();
  await form.getByText("Escreva o tipo de produto para continuar.").waitFor();
  await form.getByLabel("Tipo de produto").fill("Arroz branco");
  await form.getByLabel("Especificação").fill("Agulhinha");
  await form.getByLabel("Marca", { exact: true }).fill("Tio João");
  await form.getByLabel("Peso da embalagem").fill("5 quilates");
  await form.getByRole("button", { name: "Só cadastrar" }).click();
  await form.getByText("Escreva o peso com a medida").waitFor();
  await form.getByLabel("Peso da embalagem").fill("5 kg");
  await form.getByLabel("Departamento").selectOption({ label: "Mercearia" });
  await shot(p, "3-pop-up", false);
  await form.getByRole("button", { name: "Só cadastrar" }).click();
  await row("Arroz branco").getByText("Agulhinha, Tio João, 5 kg").waitFor();
  const arroz = tables.grocery_items.find((i) => i.name === "Arroz branco");
  must(arroz.pack_qty === 5000 && arroz.pack_unit === "g" && arroz.brand_trusted === true && arroz.section_id === "s4", "cadastro errado: " + JSON.stringify(arroz));
  must((await p.getByTestId("open-cart").count()) === 0, "“Só cadastrar” não põe no carrinho");
  log("pop-up cadastra tipo, especificação, marca, peso e departamento");
  for (const [name] of PRODUCTS) await p.getByRole("button", { name: `Pôr ${name} no carrinho`, exact: true }).click();
  // Stepper: − até zero tira do carrinho e o ADD volta; a ficha abre com a quantidade do carrinho
  await row("Salsicha").getByRole("button", { name: "Aumentar Salsicha" }).click();
  await row("Salsicha").getByRole("group", { name: "Salsicha" }).getByText("2", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Detalhes de Salsicha" }).click();
  await p.getByRole("button", { name: "Editar marca, peso e departamento" }).click();
  const sheet = p.getByRole("dialog", { name: "Detalhes do produto" });
  await sheet.getByRole("group", { name: "quantidade" }).getByText("2", { exact: true }).waitFor();
  await sheet.getByRole("button", { name: "Diminuir quantidade" }).click();
  await sheet.getByRole("button", { name: "Diminuir quantidade" }).click();
  await sheet.getByRole("button", { name: "Escolher a quantidade" }).waitFor();
  await sheet.getByRole("button", { name: "Tirar do carrinho" }).click();
  await p.getByTestId("open-cart").getByText("5 itens no carrinho").waitFor();
  await p.getByRole("button", { name: "Detalhes de Salsicha" }).click();
  await p.getByRole("button", { name: "Editar marca, peso e departamento" }).click();
  await sheet.getByRole("button", { name: "Pôr no carrinho" }).click();
  await p.getByTestId("open-cart").getByText("6 itens no carrinho").waitFor();
  await row("Palmito").getByRole("button", { name: "Diminuir Palmito" }).click();
  await row("Palmito").getByRole("button", { name: "Pôr Palmito no carrinho" }).click();
  await fits("produtos com Stepper");
  await shot(p, "3-stepper");
  must(tables.grocery_list_items.length === 0, "o carrinho não pode gravar em lista antes de guardar");
  await p.reload();
  await p.getByTestId("open-cart").getByText("6 itens no carrinho").waitFor();
  await p.getByTestId("open-cart").getByText("R$ 105,88").waitFor(); // 12,87 + 19,39 + 39,90 + 2 × 4,47 + 24,78
  await p.getByTestId("open-cart").click();
  const cart = p.getByRole("dialog", { name: "Carrinho" });
  await cart.getByText("Total no Tauste, 1 sem preço").waitFor();
  // Deslizar para excluir, com o dedo (toque) e com o mouse
  const touch = await p.context().newCDPSession(p);
  const swipe = async (from, by, finger = true) => {
    const b = await from.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    const at = (type, cx) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: cx, y }] });
    if (finger) await at("touchStart", x);
    else await p.mouse.move(x, y).then(() => p.mouse.down());
    for (let i = 1; i <= 8; i++) await (finger ? at("touchMove", x + (by * i) / 8) : p.mouse.move(x + (by * i) / 8, y));
    if (finger) await at("touchEnd");
    else await p.mouse.up();
    await p.waitForTimeout(300);
  };
  const items = cart.getByRole("list", { name: "Produtos no carrinho" }).getByRole("listitem");
  const del = (name) => cart.getByRole("button", { name: `Excluir ${name} do carrinho` });
  const plus = cart.getByRole("button", { name: "Aumentar Salsicha" });
  await plus.scrollIntoViewIfNeeded();
  must(!(await del("Salsicha").isVisible()), "Excluir só aparece depois de deslizar");
  await swipe(plus, -80);
  must(await del("Salsicha").isVisible(), "deslizar um pouco mostra Excluir");
  must((await items.count()) === 6, "deslizar um pouco não exclui");
  await cart.getByRole("group", { name: "Salsicha" }).getByText("1", { exact: true }).waitFor(); // o + não foi tocado
  await shot(p, "4-deslizar", false);
  await swipe(cart.getByText("Salsicha", { exact: true }), 80);
  must(!(await del("Salsicha").isVisible()), "deslizar de volta fecha");
  await swipe(plus, -80, false);
  await del("Salsicha").click();
  await cart.getByText("Salsicha saiu do carrinho.").waitFor();
  must((await items.count()) === 5, "Excluir tira o item");
  await shot(p, "4-deslizar-desfazer", false);
  await cart.getByRole("button", { name: "Desfazer" }).click();
  must((await items.count()) === 6, "Desfazer devolve o item");
  const tomato = cart.getByRole("button", { name: "Aumentar Extrato de tomate" });
  await tomato.scrollIntoViewIfNeeded();
  await swipe(tomato, -230);
  await cart.getByText("Extrato de tomate saiu do carrinho.").waitFor();
  await cart.getByRole("button", { name: "Desfazer" }).click();
  await cart.getByRole("group", { name: "Extrato de tomate" }).getByText("2", { exact: true }).waitFor();
  await cart.getByLabel("Nome da lista").fill("Compra do mês");
  await cart.getByLabel("Data da compra").fill("2027-01-05");
  await shot(p, "4-carrinho", false);
  await cart.getByTestId("save-cart").click();
  await cart.getByText("Compra do mês: 6 itens guardados.").waitFor();
  const list = tables.grocery_lists.find((l) => l.name === "Compra do mês");
  must(list?.shop_on === "2027-01-05" && list.base_store_id === "tauste", "a lista deveria ter data e o mercado escolhido");
  const rowOf = (name) => tables.grocery_list_items.find((r) => r.list_id === list.id && r.item_id === `item-${PRODUCTS.findIndex((x) => x[0] === name)}`);
  log("carrinho: deslizar mostra Excluir, até o fim exclui direto, e Desfazer devolve a quantidade");
  log("carrinho guardado como lista, com nome, data e mercado");

  // 3. Listas: comparar dois mercados e um carrinho por mercado
  await cart.getByTestId("open-lists").click();
  await p.getByTestId("list-total").getByText("R$ 105,88").waitFor();
  await p.getByRole("button", { name: "Compra do mês 05/01" }).waitFor();
  must((await p.getByTestId("store-cart").count()) === 1, "deveria começar em um carrinho só");
  const line = (name) => p.getByTestId("compare-row").filter({ hasText: name });
  await line("Alface").getByText("Não tem no Tauste").waitFor();
  await p.getByText("Fora do total, não tem no Tauste: Alface hidropônica.").waitFor();
  // Um mercado só: o que ele não tem fica vazio e fora do total, nunca vai para outro
  await p.getByLabel("Supermercado").selectOption("confianca");
  await line("Filé de tilápia").getByText("Não tem no Confiança").waitFor();
  await p.getByTestId("list-total").getByText("R$ 59,25").waitFor();
  await p.getByText("4 de 6 itens têm preço no Confiança.").waitFor();
  must((await p.getByTestId("store-cart").count()) === 1, "um mercado, um carrinho");
  await fits("listas, um mercado");
  await shot(p, "5-listas-um");
  // O produto como o mercado anuncia
  await p.getByRole("button", { name: "Ver Extrato de tomate no Confiança" }).click();
  const info = p.getByRole("dialog", { name: "No Confiança" });
  await info.getByText("Extrato de Tomate Elefante 130g").first().waitFor();
  await info.getByText("R$ 4,99", { exact: true }).waitFor();
  await info.getByRole("row", { name: /Peso.*130 g/ }).waitFor();
  await shot(p, "5-produto", false);
  await info.getByRole("button", { name: "Fechar" }).click();
  // Menos e mais; no último, o item sai e dá para desfazer
  await p.getByRole("button", { name: "Diminuir Extrato de tomate" }).click();
  await p.getByTestId("list-total").getByText("R$ 54,26").waitFor();
  await p.getByRole("button", { name: "Aumentar Extrato de tomate" }).click();
  await p.getByTestId("list-total").getByText("R$ 59,25").waitFor();
  await p.getByRole("button", { name: "Tirar Palmito da lista" }).click();
  await p.getByTestId("list-total").getByText("R$ 38,86").waitFor();
  await p.waitForTimeout(900);
  must(rowOf("Palmito").on_list === false && rowOf("Extrato de tomate").quantity === 2, "tirar ou mudar a quantidade não foi gravado");
  await p.getByRole("button", { name: "Desfazer" }).click();
  await p.getByTestId("list-total").getByText("R$ 59,25").waitFor();
  log("Listas: um mercado só, produto do mercado em detalhe, menos, mais e tirar com desfazer");
  await p.getByLabel("Supermercado").selectOption("tauste");
  await p.getByRole("button", { name: "Dois mercados" }).click();
  await p.getByLabel("Mercado 2").selectOption("confianca");
  await line("Salsicha").getByText(/^Confiança R\$\s6,39 mais barato \(49,7%\)$/).waitFor();
  await p.getByTestId("pair-summary").getByText(/Nos 4 itens que os dois têm: Tauste R\$\s65,98, Confiança R\$\s59,25\. Confiança sai R\$\s6,73 mais barato \(10,2%\)/).waitFor();
  await p.getByRole("group", { name: "Onde comprar Salsicha" }).getByRole("button", { name: /^R\$.*Confiança/ }).click();
  await p.getByTestId("list-total").getByText("R$ 99,49").waitFor();
  must((await p.getByTestId("store-cart").count()) === 2, "deveria virar dois carrinhos");
  await p.waitForTimeout(400);
  must(rowOf("Salsicha").store_id === "confianca", "a escolha não foi gravada");
  await p.getByTestId("best-of-each").click();
  await p.getByTestId("list-total").getByText("R$ 97,11").waitFor();
  await p.getByText("Fora do total, não tem no Tauste: Alface hidropônica.").waitFor();
  await fits("listas");
  await shot(p, "5-listas");
  log("Listas: preço por preço, menor de cada e um carrinho por mercado");

  // 4. Fechar compra e ir ao mercado, em cada carrinho
  const storeCart = (name) => p.getByRole("region", { name: `Carrinho do ${name}` });
  await storeCart("Confiança").getByRole("button", { name: "Fechar compra" }).click();
  const close = p.getByRole("dialog", { name: "Fechar compra no Confiança" });
  must((await close.getByTestId("favorite-link").getAttribute("href")).includes("#hestia="), "o site deveria receber a lista");
  await shot(p, "6-fechar-compra", false);
  await close.getByRole("button", { name: "Fechar", exact: true }).click();
  await storeCart("Confiança").getByTestId("go-shopping").click();
  const shop = p.getByRole("dialog", { name: /Modo mercado/ });
  await shop.getByText("0 de 2").waitFor();
  await shot(p, "7-ir-ao-mercado", false);
  await shop.getByRole("button", { name: /^Salsicha/, pressed: false }).click();
  await shop.getByText("1 de 2").waitFor();
  await shop.getByRole("button", { name: "Sair do modo mercado" }).click();
  await p.getByTestId("list-total").waitFor();
  await p.waitForTimeout(700);
  must(rowOf("Salsicha").checked === true, "o que foi marcado no mercado não foi gravado");
  await storeCart("Confiança").getByRole("button", { name: "Fechar compra" }).click();
  must((await close.getByText("Salsicha").count()) === 0, "item já comprado não vai de novo para o site");
  await close.getByTestId("mark-bought").click();
  await storeCart("Confiança").getByText("Compra feita").waitFor();
  await storeCart("Tauste").getByRole("button", { name: "Fechar compra" }).waitFor();
  log("cada carrinho fecha no site ou vai ao mercado; compra feita marca os itens");

  // 5. Editar itens continua abrindo a lista completa; o link antigo escolhe a lista
  await p.getByTestId("edit-list").click();
  const search = p.getByLabel("Buscar ou acrescentar item");
  await p.getByTestId("edit-count").getByText("6 itens").waitFor();
  await fits("editar itens");
  await shot(p, "5-editar");
  await search.fill("palm");
  await p.waitForTimeout(150);
  must((await p.getByTestId("edit-row").count()) === 1, "a busca deveria filtrar a lista");
  await p.getByRole("button", { name: "Tirar Palmito da lista" }).click();
  await p.getByRole("list", { name: "Acrescentar à lista" }).getByRole("button", { name: "Pôr Palmito na lista" }).click();
  must((await search.inputValue()) === "", "o campo deveria limpar ao acrescentar");
  await p.getByRole("button", { name: "Aumentar Palmito" }).click();
  await p.waitForTimeout(500);
  must(rowOf("Palmito").quantity === 2 && rowOf("Palmito").on_list, "a quantidade não foi gravada");
  await p.getByRole("button", { name: "Diminuir Palmito" }).click();
  await search.fill("Fermento");
  await p.getByRole("button", { name: /^Adicionar “Fermento”/ }).waitFor();
  await shot(p, "5-editar-novo", false);
  await search.fill("");
  await p.waitForTimeout(500);
  await p.getByTestId("back-to-lists").click();
  await p.goto(`${BASE}/mercado?lista=${list.id}`);
  await p.getByTestId("list-total").getByText("R$ 97,11").waitFor();
  log("Editar itens abre a lista; link de receita cai em Listas");

  // 6. Comparativos (o endereço antigo de preços leva para cá)
  await p.goto(`${BASE}/mercado/precos`);
  const card = (name) => p.getByTestId("price-card").filter({ hasText: name });
  await card("Salsicha").getByText("Pago").waitFor();
  await p.getByTestId("saved").getByText(/Economia de R\$/).waitFor();
  await card("Salsicha").getByText("Era R$ 15,50").waitFor();
  await card("Salsicha").getByText("+R$ 6,39").waitFor();
  await card("Salsicha").getByText("+98,6%").waitFor();
  await card("Salsicha").getByRole("button", { name: /^Ver Salsicha no Tauste/ }).click();
  await p.getByRole("dialog", { name: "No Tauste" }).getByText("Igual ao seu cadastro").waitFor();
  await p.getByRole("dialog", { name: "No Tauste" }).getByRole("button", { name: "Fechar" }).click();
  await fits("comparativos");
  await shot(p, "8-comparativos");
  await p.getByRole("button", { name: "Caiu desde ontem" }).click();
  await p.waitForTimeout(200);
  must((await p.getByTestId("price-card").count()) === 1, "só a salsicha caiu desde ontem");
  await p.getByRole("button", { name: "Tauste", exact: true }).click();
  await p.getByText("Nenhum preço caiu nos mercados escolhidos.").waitFor();
  await p.getByRole("button", { name: "Tauste", exact: true }).click();
  await p.getByRole("button", { name: "Todos", exact: true }).click();
  await card("Alface").getByRole("button", { name: "Buscar Alface hidropônica no Tauste" }).click();
  const find = p.getByRole("dialog", { name: "Buscar no Tauste" });
  await find.getByRole("button", { name: "Buscar no site" }).click();
  await find.getByRole("button", { name: /^Usar/ }).click();
  await card("Alface").getByText("R$ 6,95").waitFor();
  must(tables.store_products.find((x) => x.external_id === "novo")?.is_similar === true, "o produto buscado deveria entrar como similar");
  log("Comparativos: economia, queda desde ontem, nota de referência e busca de similar");

  // 7. Notas
  await p.getByTestId("tab-notas").click();
  await p.getByTestId("year-total").getByText("R$ 714,64").waitFor();
  await p.getByRole("button", { name: "É a referência" }).waitFor();
  await p.getByRole("button", { name: "Ver itens" }).click();
  await p.getByText("Palmito, 1").waitFor();
  await fits("notas");
  await shot(p, "9-notas");
  await p.getByRole("button", { name: /Novembro/ }).click();
  await p.getByRole("button", { name: "Usar como referência" }).click();
  await p.getByRole("button", { name: "É a referência" }).waitFor();
  await p.waitForTimeout(300);
  must(!!tables.receipts.find((r) => r.id === "n2").reference_at, "a referência não foi gravada");
  await p.getByRole("button", { name: "2025", exact: true }).click();
  await p.getByTestId("year-total").getByText("R$ 50,50").waitFor();
  await p.getByTestId("tab-comparativos").click();
  await p.waitForFunction(() => document.querySelector("#nota-ref")?.dataset.note);
  must((await p.getByLabel("Mostrar a diferença para").getAttribute("data-note")) === "n2", "Comparativos deveria usar a nota marcada");
  await p.goto(`${BASE}/mercado?aba=compras`);
  await p.getByTestId("notes-page").getByTestId("send-file").click();
  await p.getByTestId("nfce-file").waitFor();
  log("Notas: total do ano e do mês, itens, referência usada em Comparativos e envio de arquivo");

  // 8. Computador, claro e escuro
  for (const colorScheme of ["light", "dark"]) {
    const d = (page = await browser.newPage({ storageState: await ctx.storageState(), viewport: { width: 1280, height: 900 }, colorScheme, locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" }));
    d.setDefaultTimeout(10_000);
    d.on("pageerror", (e) => errors.push(e.message));
    for (const [tab, ready] of [["produtos", "product-row"], ["listas", "store-cart"], ["comparativos", "price-row"], ["notas", "note"]]) {
      await d.goto(`${BASE}/mercado?aba=${tab}`);
      await d.getByTestId(ready).first().waitFor();
      await shot(d, `pc-${colorScheme}-${tab}`);
      must((await d.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${tab}: mais larga que a tela do computador`);
    }
    // Janela estreita: a tabela rola dentro do cartão, sem alargar a página
    await d.setViewportSize({ width: 1024, height: 768 });
    await d.goto(`${BASE}/mercado?aba=comparativos`);
    await d.getByTestId("price-row").first().waitFor();
    must((await d.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, "comparativos: mais larga que 1024");
    await d.close();
  }
  // 9. Excluir lista: some, volta com Desfazer, e a padrão também sai (outra assume o lugar)
  await p.goto(`${BASE}/mercado?aba=listas`);
  const pill = (name) => p.getByTestId("list-pill").filter({ hasText: name });
  await pill("Lista atual").click();
  await p.getByTestId("delete-list").click();
  await p.getByText("Lista “Lista atual” excluída.").waitFor();
  must((await pill("Lista atual").count()) === 0, "a lista deveria sumir na hora");
  await p.getByRole("button", { name: "Desfazer", exact: true }).click();
  await pill("Lista atual").waitFor();
  must(tables.grocery_lists.length === 2, "com Desfazer nada sai do banco");
  await p.getByTestId("delete-list").click();
  await p.waitForTimeout(7800);
  must(tables.grocery_lists.length === 1 && tables.grocery_lists[0].is_default === true, "a lista padrão deveria sair e a outra assumir");
  must(tables.grocery_items.length > 5, "os produtos continuam no catálogo");
  log("Excluir lista: desfazer, e a lista padrão passa o lugar para outra");
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} catch (e) {
  await page?.screenshot({ path: `${OUT}/carrinho-erro.png` });
  throw e;
} finally {
  await browser.close();
  db.close();
}
