/**
 * Escolher produto: digitar o nome e escolher entre o que o mercado tem; marca em falta mostra as outras. Sem Docker: Supabase falso.
 * Rode como o fluxo-carrinho.mjs.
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
const stores = [["confianca", "Confiança"], ["tauste", "Tauste"]].map(([id, name]) => ({ id, name, status: "ok", cities: [] }));
const item = (id, name, section_id, more = {}) => ({ id, household_id: HH, section_id, name, quantity: 1, unit: "un", note: null, on_list: false, checked: false, checked_at: null, is_staple: false, times_bought: 0, preferred_brand: null, accepted_brands: [], variety: null, pack_qty: null, pack_unit: null, brand_trusted: true, auto_price: true, price_query: null, ...more });
const linked = (id, item_id, store_id, name, brand, price, more = {}) => ({ id, household_id: HH, item_id, store_id, location: "x", external_id: name, name, brand, url: null, image_url: null, pack_qty: 500, pack_unit: "g", last_price: price, last_list_price: null, last_available: true, last_checked_at: now, last_error: null, is_similar: false, accepted: false, auto: true, ean: null, created_at: now, ...more });
const tables = {
  members: [], purchases: [], price_snapshots: [], receipts: [], stores,
  household_stores: stores.map((s) => ({ household_id: HH, store_id: s.id, location: "x", store: { ...s, locations: [] } })),
  grocery_sections: ["Açougue", "Mercearia"].map((name, i) => ({ id: `s${i}`, household_id: HH, name, icon: null, position: i })),
  grocery_items: [item("p", "Patinho Moído", "s0"), item("a", "Aveia em flocos", "s1", { preferred_brand: "Quaker", pack_qty: 450, pack_unit: "g" }), item("f", "Frango", "s0")],
  grocery_lists: [{ id: "lista", household_id: HH, name: "Lista atual", is_default: true, position: 0, created_at: "2026-01-01", base_store_id: null }],
  grocery_list_items: ["p", "a"].map((item_id) => ({ list_id: "lista", item_id, household_id: HH, store_id: null, on_list: true, checked: false, checked_at: null, quantity: 1, unit: "un" })),
  store_products: [
    linked("1", "p", "confianca", "Carne Moída Patinho Bovino Bandeja 500g", "Confy", 27.95),
    linked("2", "p", "tauste", "Patinho Moído Bandeja 500g", "Tauste", 30),
  ],
};
const CATALOG = [
  ["Patinho Bovino Bife Resfriado Bandeja 500g", "Confy", 27.95, 500, true], ["Carne Moída Patinho Bovino Bandeja 500g", "Confy", 27.95, 500, true],
  ["Patinho Bovino Cubos Bandeja 500g", "Confy", 28.95, 500, true], ["Patinho Angus Bife 500g", "Confy", 33.4, 500, false], ["Macarrão Clean Foods com Patinho Moído 225g", "Clean Foods", 28.9, 225, true],
  ["Aveia em Flocos 400g", "Confy", 7.95, 400, true], ["Nestlé Aveia em Flocos Finos 170g", "Nestlé", 3.98, 170, true], ["Aveia em Flocos Quaker 450g", "Quaker", 13.85, 450, false],
].map(([name, brand, price, qty, available]) => ({ externalId: name, name, brand, url: null, imageUrl: null, price, listPrice: null, onSale: false, available, pack: { qty, unit: "g" } }));
const plain = (s) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const calls = [];
const db = startMockSupabase(tables, {
  functions: { precos: (b) => (calls.push(b), b.action === "search" ? { location: "x", results: b.storeId === "tauste" ? [] : CATALOG.filter((c) => plain(b.query).split(" ").every((w) => plain(c.name).includes(w.slice(0, 4)))) } : { results: [], checked: 0, failed: 0 }) },
});
tables.members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });
let page;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
const errors = [];
try {
  for (const mode of ["celular", "computador"]) {
    if (mode === "computador") {
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: "dark", locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" })).newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await enter(page);
      await page.getByRole("button", { name: "Detalhes de Aveia em flocos" }).click();
      await page.getByRole("dialog").getByText(/opç(ão|ões) no Confiança$/).waitFor();
      await shot(page, "computador");
      log("computador, tema escuro");
      continue;
    }
    const p = await (await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" })).newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await enter(p);
    const row = (name) => p.getByTestId("product-row").filter({ has: p.getByRole("button", { name: `Detalhes de ${name}`, exact: true }) });
    const sheet = p.getByRole("dialog", { name: "Escolher produto" });
    const names = async () => (await sheet.getByTestId("option").allInnerTexts()).map((t) => t.split("\n").find((x) => x.length > 2));

    // 1. Patinho Moído → Patinho
    await p.getByRole("button", { name: "Detalhes de Patinho Moído" }).click();
    await sheet.getByText("1 opção no Confiança", { exact: true }).waitFor();
    must((await names())[0].startsWith("Carne Moída"), "faltou a carne moída");
    await sheet.getByLabel("Produto").fill("Patinho");
    await sheet.getByText("3 opções no Confiança", { exact: true }).waitFor();
    await sheet.getByRole("button", { name: "Outros produtos com esse nome (1)" }).waitFor();
    await sheet.getByRole("button", { name: "Sem estoque agora (1)" }).click();
    must(await sheet.getByRole("button", { name: /Angus/ }).isDisabled(), "o esgotado não pode ser escolhido");
    await sheet.getByRole("button", { name: "Sem estoque agora (1)" }).click();
    await sheet.getByRole("button", { name: /Bovino Cubos/ }).click();
    must((await sheet.getByTestId("picked").innerText()).includes("28,95"), "preço da escolha");
    must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("dialog[open] *")].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)), "passou da largura");
    await shot(p, "patinho");
    await sheet.getByRole("button", { name: "Pôr no carrinho" }).click();
    await row("Patinho").getByText("R$ 28,95").waitFor();
    const mine = tables.store_products.filter((x) => x.item_id === "p");
    const here = mine.filter((x) => x.store_id === "confianca");
    must(here.length === 1 && here[0].name.includes("Cubos") && !here[0].auto && !here[0].is_similar, "ligação errada: " + JSON.stringify(here));
    must(mine.some((x) => x.store_id === "tauste"), "mexeu no outro mercado");
    must(tables.grocery_items[0].name === "Patinho", "o nome não mudou");
    must(calls.some((c) => c.action === "auto" && c.itemId === "p" && c.force), "nome novo deveria procurar nos outros mercados");
    await p.getByTestId("open-cart").getByText("1 item no carrinho").waitFor();
    log("Patinho Moído vira Patinho, mostra os cortes e guarda o escolhido");

    // 2. Marca em falta: outras marcas, com o peso mais parecido primeiro
    must((await row("Aveia em flocos").getAttribute("data-status")) === "out", "a aveia começa indisponível");
    await p.getByRole("button", { name: "Detalhes de Aveia em flocos" }).click();
    await sheet.getByText("Quaker está sem estoque no Confiança.").waitFor();
    must((await names())[0] === "Aveia em Flocos 400g", "a primeira deveria ser a de peso parecido: " + (await names()));
    await sheet.getByText("Outra marca, outro peso").first().waitFor();
    await sheet.getByRole("button", { name: "Pôr no carrinho" }).click();
    await sheet.getByText("Escolha uma opção primeiro.").waitFor();
    await shot(p, "marca");
    await sheet.getByRole("button", { name: "Tirar Quaker da busca" }).click();
    await sheet.getByTestId("brand-missing").waitFor({ state: "detached" });
    await sheet.getByRole("button", { name: /^.*Aveia em Flocos 400g/ }).click();
    await sheet.getByRole("button", { name: "Pôr no carrinho" }).click();
    await row("Aveia em flocos").getByText("R$ 7,95").waitFor();
    must((await row("Aveia em flocos").getAttribute("data-status")) === "similar", "outra marca deveria ficar amarela");
    must(tables.grocery_items[1].preferred_brand === "Quaker", "a marca preferida não pode sumir do cadastro");
    log("marca em falta: escolhe outra, entra no carrinho em amarelo e a preferida continua no cadastro");

    // 3. Nome que já existe: guarda a opção sem trocar o nome
    // O banco de verdade não aceita dois produtos com o mesmo nome; o falso aceita
    await p.route("**/rest/v1/grocery_items?id=eq.f*", (r) => (r.request().method() === "PATCH" ? r.fulfill({ status: 409, headers: { "access-control-allow-origin": "*" }, json: { code: "23505", message: "duplicate key" } }) : r.fallback()));
    await p.getByRole("button", { name: "Detalhes de Frango" }).click();
    await sheet.getByText("Nenhuma opção no Confiança").waitFor();
    await sheet.getByLabel("Produto").fill("Patinho");
    await sheet.getByRole("button", { name: /Bovino Bife/ }).click();
    await sheet.getByRole("button", { name: "Salvar", exact: true }).click();
    await sheet.getByRole("button", { name: "Manter Frango" }).click();
    await row("Frango").getByText("R$ 27,95").waitFor();
    log("nome repetido: mantém o nome e guarda a opção");

    // 4. Listas: "Não tem no" abre as opções
    await p.goto(`${BASE}/mercado?ver=listas`);
    if (!(await p.getByTestId("compare-row").count())) await p.getByRole("link", { name: "Listas" }).or(p.getByRole("button", { name: "Listas" })).or(p.getByRole("tab", { name: "Listas" })).first().click();
    await p.getByTestId("compare-row").first().waitFor();
    tables.store_products = tables.store_products.filter((x) => x.item_id !== "a");
    await p.reload();
    const line = p.getByTestId("compare-row").filter({ hasText: "Aveia" });
    await line.getByText("Ver opções").first().click();
    await sheet.getByLabel("Supermercado").selectOption("confianca");
    await sheet.getByRole("button", { name: /Nestlé/ }).click();
    must((await sheet.getByRole("button", { name: "Pôr no carrinho" }).count()) === 0, "nas Listas não há carrinho");
    await sheet.getByRole("button", { name: "Usar este produto" }).click();
    await line.getByText("R$ 3,98").first().waitFor();
    await shot(p, "listas");
    log("Listas: item em falta ganha produto pelas opções");
  }
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} catch (e) {
  console.error(e.message, errors);
  await page?.screenshot({ path: `${OUT}/escolher-falha.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  db.close?.();
}
async function shot(page, name) { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/escolher-${name}.png` }); }
async function enter(tab) {
  page = tab;
  page.setDefaultTimeout(10000);
  await page.goto(`${BASE}/login?next=/mercado`);
  await page.getByLabel("E-mail").fill("carrinho@teste.local");
  await page.getByLabel("Senha").fill("senha-de-teste");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  if ((page.viewportSize()?.width ?? 0) < 768) await page.getByRole("combobox", { name: "Supermercado" }).selectOption("confianca");
  else await page.getByRole("button", { name: "Confiança", exact: true }).click();
}
