/**
 * Todas as telas no celular (320 e 390 px): título e descrição próprios, nenhum link quebrado,
 * favicon da Hestia, nenhuma faixa que rola para o lado e nada mais largo que a tela. Sem Docker: Supabase falso.
 * Mesmo preparo do fluxo-tarefas.mjs. Rode: CHROME_PATH=... node tests/e2e/fluxo-telas.mjs
 */
import { chromium } from "playwright-core";
import { startMockSupabase } from "./mock-supabase.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3105";
const HH = "00000000-0000-4000-8000-0000000000aa";
const now = "2026-12-29T12:00:00Z";
const recipe = (id, title, extra = {}) => ({ id, household_id: HH, title, tags: ["jantar", "rápida"], steps: ["Misture tudo.", "Asse por 40 minutos."], tips: [], servings: 6, total_minutes: 45, favorite: false, rating: 4, photo_path: null, category: "massas", periods: [], source_url: null, source_platform: "manual", source_author: null, source_text: null, video_url: null, created_at: now, ...extra });
const tables = {
  members: [],
  recipes: [recipe("r1", "Arroz de forno com frango desfiado, milho e requeijão da vovó"), recipe("r2", "Bolo de cenoura", { category: "bolos" }), recipe("r3", "Sopa", { category: "sopas" })],
  recipe_ingredients: [{ id: "i1", recipe_id: "r1", household_id: HH, position: 0, quantity: 3, unit: "xícara", item: "arroz cozido", note: null, section: null, used_in: [] }],
  grocery_lists: ["Lista atual", "Farmácia", "Churrasco de domingo"].map((name, position) => ({ id: `l${position}`, household_id: HH, name, is_default: !position, position, created_at: now })),
  rooms: ["Cozinha", "Banheiro", "Área de serviço", "Quarto de hóspedes"].map((name, position) => ({ id: `c${position}`, household_id: HH, name, icon: null, position })),
  home_items: [{ id: "h1", household_id: HH, room_id: "c0", name: "Prateleira", status: "a_comprar", estimated_price: 120, created_at: now }],
  tasks: [{ id: "t1", household_id: HH, name: "Limpar a cozinha e organizar os armários de cima", due_on: "2026-12-29", start_time: null, minutes: 25, repeat_every: 1, repeat_unit: "week", turn_user: null, rotates: false, room_id: "c0", routine_id: null, done_at: null, created_at: now }],
};
const db = startMockSupabase(tables);
tables.members.push({ household_id: HH, user_id: db.user.id, role: "owner", created_at: now, profile: { display_name: "Pessoa Teste" }, household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: now, alert_threshold: 5 } });

const PAGES = ["/hoje", "/hoje/tarefas", "/casa", "/mercado", "/mercado/precos", "/mercado/gastos", "/receitas", "/receitas/nova", "/receitas/semana", "/receitas/r1", "/salem", "/alertas", "/ajustes", "/privacidade", "/termos"];
const PUBLIC = ["/login", "/esqueci-senha", "/redefinir-senha", "/convite/abc", "/onboarding"];
const problems = [];
const rows = [];
const links = new Set();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });

async function visit(ctx, path, width) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width, height: 844 });
  p.on("pageerror", (e) => problems.push(`${path}: erro na página: ${e.message}`));
  const res = await p.goto(BASE + path, { timeout: 15000 });
  if (!res.ok()) problems.push(`${path}: resposta ${res.status()}`);
  await p.waitForTimeout(900);
  const r = await p.evaluate(() => {
    const de = document.documentElement;
    const rows = [...document.querySelectorAll("body *")].filter((e) => ["auto", "scroll"].includes(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0);
    return {
      url: location.pathname, title: document.title, h1: document.querySelector("h1")?.textContent ?? "",
      desc: document.querySelector("meta[name=description]")?.content ?? "",
      wide: de.scrollWidth - de.clientWidth,
      scrollers: rows.map((e) => e.getAttribute("aria-label") ?? e.className.toString().slice(0, 40)),
      links: [...document.querySelectorAll("a[href^='/']")].map((a) => a.getAttribute("href")),
    };
  });
  await p.close();
  r.links.forEach((l) => links.add(l));
  if (r.wide > 0) problems.push(`${path} em ${width}px: a tela rola para o lado (${r.wide}px)`);
  if (r.scrollers.length) problems.push(`${path} em ${width}px: faixa que rola para o lado: ${r.scrollers.join(", ")}`);
  rows.push({ path, width, ...r, links: undefined });
}

try {
  const ctx = await browser.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await Promise.all(PUBLIC.map((x) => visit(ctx, x, 320)));
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await p.getByLabel("E-mail").fill("telas@teste.local");
  await p.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL(/\/hoje/, { timeout: 15000 });
  for (const width of [320, 390]) for (let i = 0; i < PAGES.length; i += 5) await Promise.all(PAGES.slice(i, i + 5).map((x) => visit(ctx, x, width)));

  const at = rows.filter((r) => r.width === 320);
  for (const r of at) {
    if (!r.title.includes("Hestia") || r.title === "Hestia") problems.push(`${r.path}: sem título próprio ("${r.title}")`);
    if (at.some((o) => o !== r && o.url !== r.url && o.desc === r.desc)) problems.push(`${r.path}: descrição repetida`);
  }
  for (const l of links) {
    const s = (await ctx.request.get(BASE + l)).status();
    if (s >= 400) problems.push(`link quebrado: ${l} (${s})`);
  }
  const ico = await ctx.request.get(`${BASE}/favicon.ico`);
  if (!ico.ok()) problems.push("sem favicon");
  if (process.env.DETALHES) for (const r of rows) console.log(r.width, r.path, r.url === r.path ? "" : `→ ${r.url}`, "|", r.title, "|", r.wide, "|", r.scrollers.join(" ; "));
  console.log(`${rows.length} telas abertas, ${links.size} links conferidos`);
  if (problems.length) throw new Error(problems.join("\n"));
  console.log("✓ telas");
} finally {
  await browser.close();
  db.close?.();
}
process.exit(0);
