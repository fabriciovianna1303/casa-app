/**
 * Produtos em lista: só nome, preço e situação, com círculo para pôr no carrinho. Sem Docker: Supabase falso.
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
const item = (id, name, section_id, more = {}) => ({ id, household_id: HH, section_id, name, quantity: 1, unit: "un", note: null, on_list: false, checked: false, checked_at: null, is_staple: false, times_bought: 0, preferred_brand: null, accepted_brands: [], variety: null, pack_qty: 500, pack_unit: "g", brand_trusted: true, auto_price: true, price_query: null, ...more });
const linked = (id, item_id, name, brand, price, more = {}) => ({ id, household_id: HH, item_id, store_id: "confianca", location: "x", external_id: name, name, brand, url: null, image_url: null, pack_qty: 500, pack_unit: "g", last_price: price, last_list_price: null, last_available: true, last_checked_at: now, last_error: null, is_similar: false, accepted: false, auto: true, ean: null, created_at: now, ...more });
const tables = {
  members: [], purchases: [], price_snapshots: [], receipts: [], stores, grocery_list_items: [],
  household_stores: stores.map((s) => ({ household_id: HH, store_id: s.id, location: "x", store: { ...s, locations: [] } })),
  grocery_sections: ["Matinais", "Mercearia"].map((name, i) => ({ id: `s${i}`, household_id: HH, name, icon: null, position: i })),
  grocery_items: [
    item("c", "Café gourmet", "s0", { preferred_brand: "3 Corações", variety: "Em pó" }), item("a", "Aveia", "s0", { preferred_brand: "Quaker" }),
    item("f", "Feijão preto", "s1", { preferred_brand: "Camil" }), item("m", "Macarrão espaguete com ovos caipira número 8 integral", "s1"),
  ],
  grocery_lists: [{ id: "lista", household_id: HH, name: "Lista atual", is_default: true, position: 0, created_at: "2026-01-01", base_store_id: null }],
  store_products: [
    linked("1", "c", "Café Gourmet 3 Corações Em Pó 500g", "3 Corações", 28.9),
    linked("2", "f", "Feijão Preto Safra Sul 500g", "Safra Sul", 7.59, { is_similar: true }),
    linked("3", "m", "Macarrão Espaguete com Ovos Caipira Número 8 Integral 500g", "Barilla", 5.49),
  ],
};
const db = startMockSupabase(tables, { functions: { precos: () => ({ results: [], checked: 0, failed: 0 }) } });
tables.members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });
let page;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
const errors = [];
try {
  for (const mode of ["celular", "computador", "escuro"]) {
    const phone = mode === "celular";
    tables.store_products[1].accepted = false;
    const view = phone ? devices["iPhone 13"] : { viewport: { width: 1280, height: 860 }, colorScheme: mode === "escuro" ? "dark" : "light" };
    page = await (await browser.newContext({ ...view, locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.goto(`${BASE}/login?next=/mercado`);
    await page.getByLabel("E-mail").fill("carrinho@teste.local");
    await page.getByLabel("Senha").fill("senha-de-teste");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    const line = (name) => page.getByTestId("product-line").filter({ hasText: name });
    const tick = (name) => page.getByRole("checkbox", { name: `${name} no carrinho` });
    const press = (name) => line(name).locator("label").click();

    // Começa em cartões; a lista sem mercado tem só o nome
    await page.getByTestId("product-row").first().waitFor();
    await page.getByRole("button", { name: "Lista", exact: true }).click();
    await line("Café gourmet").waitFor();
    must((await page.getByTestId("product-row").count()) === 0, "os cartões continuam na tela");
    must((await line("Café gourmet").innerText()).trim() === "Café gourmet", "sem mercado deveria ter só o nome");

    if (phone) await page.getByRole("combobox", { name: "Supermercado" }).selectOption("confianca");
    else await page.getByRole("button", { name: "Confiança", exact: true }).click();
    await line("Café gourmet").getByText("R$ 28,90").waitFor();
    must((await line("Café gourmet").innerText()).replace(/\u00a0/g, " ").split("\n").map((t) => t.trim()).filter(Boolean).sort().join("|") === "Café gourmet|Disponível|R$ 28,90", "a linha tem mais que nome, preço e situação");
    must((await line("Aveia").innerText()).includes("Indisponível") && !(await line("Aveia").innerText()).includes("R$"), "a aveia não tem preço");
    must((await line("Feijão").getAttribute("data-status")) === "similar", "o feijão é similar");
    must((await page.getByTestId("product-line").locator("img").count()) === 0 && (await page.getByTestId("product-line").getByText("ADD").count()) === 0, "foto ou ADD na lista");
    must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "passou da largura");
    if (!phone) {
      await page.getByText("Marque o círculo de um produto").filter({ visible: true }).waitFor();
      // Janela estreita com o carrinho ao lado: o nome não pode quebrar no meio da palavra
      await page.setViewportSize({ width: 1024, height: 768 });
      const width = await page.getByRole("button", { name: "Detalhes de Café gourmet" }).evaluate((e) => e.getBoundingClientRect().width);
      must(width > 150, `nome espremido na janela estreita: ${width}`);
      await shot(`${mode}-estreita`);
      await page.setViewportSize({ width: 1280, height: 860 });
    }
    log(`${mode}: linha só com nome, preço e situação`);

    // Círculo: põe, tira e devolve a quantidade de antes
    await press("Café gourmet");
    must(await tick("Café gourmet").isChecked(), "não marcou");
    if (phone) await page.getByTestId("open-cart").click();
    const cart = page.getByTestId("cart").filter({ visible: true });
    await cart.getByRole("button", { name: /gourmet/ }).filter({ hasNotText: "Excluir" }).last().click();
    await cart.getByText("2", { exact: true }).waitFor();
    if (phone) await page.getByRole("dialog", { name: "Carrinho" }).getByRole("button", { name: "Fechar" }).click();
    await press("Café gourmet");
    must(!(await tick("Café gourmet").isChecked()), "não desmarcou");
    await tick("Café gourmet").focus();
    await page.keyboard.press("Space");
    must(await tick("Café gourmet").isChecked(), "o teclado não marcou");
    if (phone) await page.getByTestId("open-cart").getByText("R$ 57,80").waitFor();
    else must((await page.getByTestId("cart-total").innerText()).includes("57,80"), "a quantidade não voltou");
    await shot(mode);
    log(`${mode}: o círculo põe, tira e devolve a quantidade`);

    // Nome abre as opções; preço abre o anúncio, com o aceite do similar
    await page.getByRole("button", { name: "Detalhes de Café gourmet" }).click();
    const sheet = page.getByRole("dialog", { name: "Escolher produto" });
    await sheet.getByLabel("Produto").waitFor();
    await sheet.getByRole("button", { name: "Fechar" }).click();
    await page.getByRole("button", { name: /^Ver Café gourmet como/ }).click();
    await page.getByTestId("product-detail").waitFor();
    must((await page.getByRole("button", { name: "Serve para nós" }).count()) === 0, "o igual não precisa de aceite");
    await page.getByRole("dialog", { name: "No Confiança" }).getByRole("button", { name: "Fechar" }).click();
    await page.getByRole("button", { name: /^Ver Feijão preto como/ }).click();
    await page.getByRole("button", { name: "Serve para nós" }).click();
    await line("Feijão").getByText("Disponível").waitFor();
    must(tables.store_products[1].accepted === true, "não guardou o aceite");
    log(`${mode}: nome abre as opções, preço abre o anúncio e aceita o similar`);

    // Filtro, visualização lembrada e volta aos cartões
    await page.getByTestId("status-out").click();
    must((await page.getByTestId("product-line").count()) === 1, "o filtro não vale na lista");
    await page.reload();
    await line("Café gourmet").waitFor();
    must(await tick("Café gourmet").isChecked(), "perdeu a seleção");
    await page.getByRole("button", { name: "Cartões", exact: true }).click();
    await page.getByTestId("product-row").first().waitFor();
    must((await page.getByTestId("product-line").count()) === 0, "a lista continua na tela");
    log(`${mode}: filtra, lembra a visualização e volta aos cartões`);
  }
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} catch (e) {
  console.error(e.message, errors);
  await page?.screenshot({ path: `${OUT}/lista-falha.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  db.close?.();
}
async function shot(name) { await page.mouse.move(0, 0); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/lista-${name}.png`, fullPage: true }); }
