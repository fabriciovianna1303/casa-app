/**
 * Receitas por período, filtros, exclusão com "Desfazer" e o botão Adicionar. Sem Docker: Supabase falso.
 * Mesmo preparo do fluxo-tarefas.mjs. Rode: CHROME_PATH=... node tests/e2e/fluxo-receitas.mjs /tmp/telas
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, devices } from "playwright-core";
import { startMockSupabase } from "./mock-supabase.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3105";
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const log = (...x) => console.log("✓", ...x);
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const HH = "00000000-0000-4000-8000-0000000000aa";
const now = "2026-12-29T12:00:00Z";
const recipe = (id, title, extra = {}) => ({ id, household_id: HH, title, tags: ["jantar"], steps: ["Misture tudo.", "Asse por 40 minutos."], tips: [], servings: 6, total_minutes: 45, favorite: false, rating: null, photo_path: null, category: "massas", periods: [], source_url: null, source_platform: "manual", source_author: null, source_text: null, video_url: null, created_at: now, ...extra });
const tables = {
  members: [], rooms: [{ id: "c0", household_id: HH, name: "Cozinha", icon: null, position: 0 }], home_items: [],
  recipes: [
    recipe("r1", "Arroz de forno com frango", { periods: ["almoco", "jantar"], favorite: true, rating: 5 }),
    recipe("r2", "Bolo de cenoura", { category: "bolos", periods: ["lanche"] }),
    recipe("r3", "Panqueca de banana", { periods: ["cafe"], total_minutes: 15 }),
    recipe("r4", "Sopa de abóbora"),
  ],
  recipe_ingredients: [{ id: "i1", recipe_id: "r1", household_id: HH, position: 0, quantity: 3, unit: "xícara", item: "arroz cozido", note: null, section: null, used_in: [] }],
  grocery_lists: [{ id: "l0", household_id: HH, name: "Lista atual", is_default: true, position: 0, created_at: now }],
};
const db = startMockSupabase(tables);
tables.members.push({ household_id: HH, user_id: db.user.id, role: "owner", created_at: now, profile: { display_name: "Pessoa Teste" }, household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: now, alert_threshold: 5 } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errors = [];
async function open(options) {
  const p = await (await browser.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...options })).newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => { errors.push("pergunta inesperada: " + d.message()); d.accept(); });
  await p.goto(`${BASE}/login`);
  await p.getByLabel("E-mail").fill("receitas@teste.local");
  await p.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL(/\/hoje/);
  await p.goto(`${BASE}/receitas`);
  await p.getByRole("link", { name: /Arroz de forno/ }).waitFor();
  return p;
}
async function check(p, name) {
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  must(wide <= 0, `${name}: a tela rola para o lado (${wide}px)`);
  await p.evaluate(axe);
  const bad = await p.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] }).then((r) => r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 110)).join(" ")}`)));
  must(!bad.length, `${name}: acessibilidade: ${bad.join(" | ")}`);
}
const inDb = (id) => tables.recipes.some((r) => r.id === id);

try {
  const p = await open({ ...devices["iPhone 13"], defaultBrowserType: undefined });
  await check(p, "receitas-celular");
  const periods = p.getByRole("group", { name: "Filtrar receitas por período" });
  await periods.getByRole("button", { name: "Almoço" }).click();
  await p.getByText("1 receita", { exact: true }).waitFor();
  await p.getByRole("link", { name: /Arroz de forno/ }).waitFor();
  await p.getByRole("button", { name: "Filtros" }).click();
  await check(p, "receitas-filtros");
  await p.getByRole("button", { name: "Só favoritas" }).click();
  await p.getByRole("button", { name: "Ver 1 receita" }).click();
  await p.getByRole("button", { name: "Filtros, 1 ligado" }).waitFor();
  await p.getByRole("button", { name: "Filtros, 1 ligado" }).click();
  await p.getByRole("button", { name: "Limpar", exact: true }).click();
  await p.getByRole("button", { name: "Ver 1 receita" }).click();
  await periods.getByRole("button", { name: "Todas" }).click();
  // Organizar as que ainda não têm período
  await p.getByRole("button", { name: "1 sem período" }).click();
  await check(p, "receitas-sem-periodo");
  await p.getByRole("button", { name: "Escolher período de Sopa de abóbora" }).click();
  const sheet = p.getByRole("dialog", { name: "Quando servir" });
  await sheet.getByRole("button", { name: "Data especial" }).click();
  await sheet.getByRole("button", { name: "Jantar" }).click();
  await sheet.getByRole("button", { name: "Salvar" }).click();
  await p.getByText("“Sopa de abóbora” está em Jantar, Data especial").waitFor();
  must(tables.recipes.find((r) => r.id === "r4").periods.join() === "jantar,especial", "período não gravou");
  await p.getByRole("button", { name: "Ver todas" }).first().click();
  log("períodos e filtros");

  // Excluir: some na hora, volta com Desfazer, e só depois sai do banco
  await p.getByRole("button", { name: "Excluir Bolo de cenoura" }).click();
  await p.getByRole("link", { name: /Bolo de cenoura/ }).waitFor({ state: "detached" });
  await check(p, "receitas-excluida");
  must(inDb("r2"), "saiu do banco antes da hora");
  await p.getByRole("button", { name: "Desfazer" }).click();
  await p.getByRole("link", { name: /Bolo de cenoura/ }).waitFor();
  await p.getByRole("button", { name: "Excluir Bolo de cenoura" }).click();
  // A segunda exclusão confirma a primeira
  await p.getByRole("button", { name: "Excluir Panqueca de banana" }).click();
  await p.waitForTimeout(400);
  must(!inDb("r2") && inDb("r3"), "a primeira deveria ter saído e a segunda, esperar");
  await p.waitForTimeout(7200);
  must(!inDb("r3"), "não excluiu depois do aviso");
  log("excluir com desfazer");

  // Tela da receita
  await p.getByRole("link", { name: /Arroz de forno/ }).click();
  await p.getByRole("heading", { name: "Arroz de forno com frango" }).waitFor();
  must((await p.title()).startsWith("Arroz de forno com frango"), "título da aba sem o nome da receita");
  await p.getByRole("group", { name: "Quando servir" }).getByRole("button", { name: "Almoço", pressed: true }).click();
  await p.getByText("Salva em Jantar").waitFor();
  await check(p, "receita-aberta");
  await p.getByRole("button", { name: "Editar receita" }).click();
  await p.getByLabel("Quantidade do ingrediente 1").waitFor();
  await check(p, "receita-editar");
  await p.getByRole("button", { name: "Salvar receita" }).click();
  await p.getByText("Receita salva").waitFor();
  must(tables.recipes.find((r) => r.id === "r1").periods.join() === "jantar", "salvar perdeu o período");
  await p.getByRole("button", { name: "Excluir receita" }).last().click();
  await p.waitForURL(/\/receitas$/);
  await p.getByRole("button", { name: "Desfazer" }).click();
  await p.getByRole("link", { name: /Arroz de forno/ }).waitFor();
  must(inDb("r1"), "Desfazer não segurou a exclusão");
  log("receita aberta: período, edição e exclusão");

  // Adicionar: abre em Receita nesta tela; digitar leva ao formulário; Casa grava
  await p.getByRole("button", { name: "Adicionar", exact: true }).click();
  const add = p.getByRole("dialog", { name: "Adicionar" });
  await add.getByRole("button", { name: "Receita", pressed: true }).waitFor();
  await check(p, "adicionar-receita");
  await add.getByRole("button", { name: "Mercado" }).click();
  await check(p, "adicionar-mercado");
  await add.getByRole("button", { name: "Casa" }).click();
  await add.getByLabel("Modelo").fill("Prateleira");
  await check(p, "adicionar-casa");
  await add.getByRole("button", { name: "Salvar" }).click();
  await p.getByText("Item adicionado em Casa").waitFor();
  must(tables.home_items.length === 1, "item da casa não gravou");
  await p.getByRole("button", { name: "Adicionar", exact: true }).click();
  await add.getByRole("link", { name: /Digitar/ }).click();
  await p.getByLabel("Nome", { exact: true }).waitFor();
  await p.getByRole("link", { name: "Voltar para Receitas" }).click();
  await p.waitForURL(/\/receitas$/);
  log("botão Adicionar");

  const d = await open({ viewport: { width: 1280, height: 900 } });
  await check(d, "receitas-computador");
  const dark = await open({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  await check(dark, "receitas-computador-escuro");
  await dark.getByRole("link", { name: "Hestia, ir para Hoje" }).click();
  await dark.waitForURL(/\/hoje/);
  log("computador, claro e escuro, logo leva para Hoje");
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} finally {
  await browser.close();
  db.close();
}
