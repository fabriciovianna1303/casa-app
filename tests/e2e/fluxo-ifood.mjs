/**
 * Mercados do iFood: comprar a lista item por item na busca do mercado, marcar só alguns, ligar, desligar e adicionar pelo link. Sem Docker: Supabase falso.
 * export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=teste
 * npm run build && npx next start -p 3105
 * Rode: CHROME_PATH=... node tests/e2e/fluxo-ifood.mjs /tmp/telas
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
const PATHS = {
  Assaí: "/delivery/sorocaba-sp/assai---sorocaba/00000000-0000-4000-8000-000000000001",
  "Pão de Açúcar": "/delivery/sorocaba-sp/pao-de-acucar/00000000-0000-4000-8000-000000000002",
  Extra: "/delivery/sorocaba-sp/extra/00000000-0000-4000-8000-000000000003",
};
const ITEMS = [["Arroz", "integral", "Camil", 1, "un"], ["Leite", null, null, 6, "un"], ["Banana", null, null, 1, "kg"]];
const tables = {
  members: [],
  grocery_sections: [{ id: "s1", household_id: HH, name: "Mercearia", position: 0 }],
  grocery_items: ITEMS.map(([name, variety, preferred_brand, quantity, unit], i) => ({ id: `item-${i}`, household_id: HH, section_id: "s1", name, variety, preferred_brand, quantity, unit, note: null, on_list: false, checked: false, checked_at: null, is_staple: false, times_added: 1, last_added_at: now, updated_at: now })),
  grocery_lists: [{ id: "l1", household_id: HH, name: "Semana", position: 0, is_default: true, created_at: now, base_store_id: null }],
  grocery_list_items: ITEMS.map(([, , , quantity, unit], i) => ({ list_id: "l1", item_id: `item-${i}`, household_id: HH, on_list: true, checked: false, checked_at: null, quantity, unit, store_id: null })),
  ifood_stores: Object.entries(PATHS).map(([name, path], i) => ({ id: `f${i}`, household_id: HH, name, path, active: name !== "Extra" })),
};
const db = startMockSupabase(tables, { functions: { precos: () => ({ results: [] }) } });
tables.members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let p;
try {
  const errors = [];
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
  // O iFood de verdade não é chamado no teste
  await ctx.route("https://www.ifood.com.br/**", (r) => r.fulfill({ contentType: "text/html", body: "iFood falso" }));
  p = await ctx.newPage();
  p.setDefaultTimeout(10_000);
  p.on("pageerror", (e) => errors.push(e.message));
  const fits = async (name) => must((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${name}: mais larga que a tela`);
  const shot = async (name) => { await p.waitForTimeout(350); await p.screenshot({ path: `${OUT}/ifood-${name}.png` }); };
  const opens = async (el) => { const [tab] = await Promise.all([ctx.waitForEvent("page"), el.click()]); await tab.waitForLoadState(); const u = new URL(tab.url()); await tab.close(); return u; };

  await p.goto(`${BASE}/login?next=/mercado`);
  await p.getByLabel("E-mail").fill("ifood@teste.local");
  await p.getByLabel("Senha").fill("senha-de-teste");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.getByRole("link", { name: "Listas" }).or(p.getByRole("tab", { name: "Listas" })).or(p.getByRole("button", { name: "Listas" })).first().click();

  // 1. Comprar item por item
  await p.getByTestId("open-ifood").click();
  const sheet = p.getByRole("dialog", { name: "Comprar no iFood" });
  const bought = sheet.getByTestId("ifood-bought");
  const tick = (name) => sheet.getByRole("checkbox", { name: `Comprei ${name}` });
  const flip = async (name) => { await tick(name).focus(); await p.keyboard.press("Space"); };
  await sheet.getByText("3 itens para comprar").waitFor();
  must((await sheet.getByRole("combobox").locator("option").allInnerTexts()).join() === "Assaí,Pão de Açúcar", "só os mercados ligados deveriam aparecer");
  must((await bought.count()) === 0, "nada marcado: não há o que comprar");
  await fits("comprar");
  await shot("1-comprar");
  const u = await opens(sheet.getByRole("link", { name: "Buscar Arroz no iFood" }));
  must(u.origin === "https://www.ifood.com.br" && u.pathname === PATHS["Assaí"] && u.searchParams.get("buscar") === "Arroz integral Camil", `endereço errado: ${u}`);
  must(await tick("Arroz").isChecked(), "abrir deveria marcar");
  await sheet.getByText("Marcar 1 item como comprado").waitFor();
  await opens(sheet.getByTestId("ifood-next"));
  await sheet.getByText("Marcar 2 itens como comprados").waitFor();
  await shot("2-abertos");
  await flip("Arroz");
  await sheet.getByText("Marcar 1 item como comprado").waitFor();
  log("Comprar: só mercados ligados, busca certa, abrir marca e o círculo desmarca");

  // O celular fechou o Hestia no meio: o andamento continua
  await p.reload();
  await p.getByTestId("open-ifood").click();
  await sheet.getByText("Marcar 1 item como comprado").waitFor();
  must(!(await tick("Arroz").isChecked()) && (await sheet.getByRole("link", { name: "Buscar Arroz no iFood, já aberto" }).count()) === 1, "o andamento se perdeu");
  await sheet.getByRole("combobox").selectOption({ label: "Pão de Açúcar" });
  must((await opens(sheet.getByTestId("ifood-next"))).pathname === PATHS["Pão de Açúcar"], "deveria abrir no mercado novo");
  await sheet.getByText("Marcar 2 itens como comprados").waitFor();
  log("Recarregar mantém o andamento; outro mercado procura o que não foi marcado");

  // 2. Escolher mercados
  await sheet.getByRole("button", { name: "Escolher mercados" }).click();
  await sheet.getByRole("switch", { name: "Extra" }).focus();
  await p.keyboard.press("Space");
  await p.waitForTimeout(300);
  must(tables.ifood_stores.find((s) => s.name === "Extra").active === true, "o Extra não foi ligado");
  await sheet.getByLabel("Link de outro mercado no iFood").fill("https://golpe.com/x");
  await sheet.getByRole("button", { name: "Adicionar" }).click();
  await sheet.getByText("Cole o link da página do mercado no iFood.").waitFor();
  await sheet.getByLabel("Link de outro mercado no iFood").fill("https://www.ifood.com.br/delivery/sorocaba-sp/giga---sorocaba/00000000-0000-4000-8000-000000000004?x=1");
  await sheet.getByRole("button", { name: "Adicionar" }).click();
  await sheet.getByRole("switch", { name: "Giga Sorocaba" }).waitFor({ state: "attached" });
  must(tables.ifood_stores.length === 4 && tables.ifood_stores[3].path.endsWith("000000000004"), "o Giga não foi guardado");
  await fits("mercados");
  await shot("3-mercados");
  await sheet.getByRole("button", { name: "Voltar para a lista" }).click();
  must((await sheet.getByRole("combobox").locator("option").count()) === 4, "os mercados novos deveriam aparecer");
  log("Mercados: ligar, link recusado e link aceito");

  // 3. Só os marcados viram comprados
  const done = () => tables.grocery_list_items.filter((r) => r.checked).length;
  await bought.click();
  await sheet.getByText("2 itens comprados.").waitFor();
  await sheet.getByText("1 item para comprar").waitFor();
  await p.waitForTimeout(300);
  must(done() === 2, "só os dois marcados deveriam ficar comprados");
  await shot("5-alguns");
  await sheet.getByRole("button", { name: "Desfazer" }).click();
  await sheet.getByText("3 itens para comprar").waitFor();
  await sheet.getByText("Marcar 2 itens como comprados").waitFor();
  await p.waitForTimeout(300);
  must(done() === 0, "desfazer não voltou os itens");
  while (await sheet.getByTestId("ifood-next").count()) await opens(sheet.getByTestId("ifood-next"));
  await sheet.getByText("Marcar 3 itens como comprados").click();
  await sheet.getByText("Tudo comprado nesta lista.").waitFor();
  await p.waitForTimeout(300);
  must(done() === 3, "todos deveriam ficar comprados");
  await sheet.getByRole("button", { name: "Fechar" }).click();
  must((await p.getByTestId("open-ifood").count()) === 0, "sem nada a comprar, o botão some");
  log("Marcar só alguns, desfazer e marcar o resto");

  // 4. Ajustes
  await p.goto(`${BASE}/ajustes`);
  await p.getByTestId("ifood-settings").click();
  await p.getByRole("dialog", { name: "Mercados do iFood" }).getByRole("switch", { name: "Assaí" }).waitFor({ state: "attached" });
  await shot("4-ajustes");
  // Tema escuro: a bolinha contrasta com o fundo, ligada e desligada
  tables.ifood_stores[2].active = false;
  await p.emulateMedia({ colorScheme: "dark" });
  await p.reload();
  await p.getByTestId("ifood-settings").click();
  const colors = (name) => p.getByRole("switch", { name }).evaluate((el) => [el.nextElementSibling, el.nextElementSibling.firstElementChild].map((x) => getComputedStyle(x).backgroundColor).join(" "));
  await p.getByRole("switch", { name: "Extra" }).waitFor({ state: "attached" });
  must((await colors("Assaí")) === "rgb(227, 245, 138) rgb(20, 20, 20)", `ligado no escuro: ${await colors("Assaí")}`);
  must((await colors("Extra")) === "rgb(108, 108, 115) rgb(242, 242, 240)", `desligado no escuro: ${await colors("Extra")}`);
  await shot("6-escuro");
  await p.emulateMedia({ colorScheme: "light" });
  must((await colors("Assaí")) === "rgb(20, 20, 20) rgb(255, 255, 255)" && (await colors("Extra")) === "rgb(140, 140, 145) rgb(255, 255, 255)", "o tema claro não deveria mudar");
  must(!errors.length, `erros na página: ${errors.join("; ")}`);
  log("Ajustes: mesma lista de mercados");
} catch (e) {
  await p?.screenshot({ path: `${OUT}/ifood-erro.png`, fullPage: true });
  throw e;
} finally {
  await browser.close();
  db.close();
}
