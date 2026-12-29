/**
 * Semana planejada gera uma lista única; assistente e nutrição na receita. Sem Docker: Supabase e Gemini falsos.
 * export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=teste
 * npm run build && GEMINI_API_KEY=teste GEMINI_BASE_URL=http://127.0.0.1:4010 npx next start -p 3105
 * Rode: CHROME_PATH=... node tests/e2e/fluxo-semana.mjs /tmp/telas
 */
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright-core";
import { startMockGemini } from "./mock-gemini.mjs";
import { startMockSupabase } from "./mock-supabase.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3105";
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const must = (ok, msg) => { if (!ok) throw new Error(msg); };

const HH = "00000000-0000-4000-8000-0000000000aa";
const id = (n) => `00000000-0000-4000-8000-00000000010${n}`;
const recipe = (n, title, servings, steps) => ({ id: id(n), household_id: HH, title, source_url: null, source_platform: "manual", source_author: null, source_text: null, photo_path: null, servings, total_minutes: null, steps, tips: [], tags: [], category: null, favorite: false, video_url: null, rating: null, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" });
const ing = (n, list) => list.map(([quantity, unit, item, note = null], position) => ({ id: `${n}-${position}`, recipe_id: id(n), household_id: HH, position, quantity, unit, item, note, section: null, used_in: [] }));
const tables = {
  members: [],
  recipes: [recipe(1, "Bolo de cenoura", 8, ["Bata tudo.", "Asse por 40 minutos."]), recipe(2, "Omelete", 2, ["Bata os ovos."]), recipe(3, "Panqueca", null, ["Misture."])],
  recipe_ingredients: [
    ...ing(1, [[3, null, "ovos"], [2, "xícara", "farinha de trigo"], [2, "xícara", "açúcar"], [0.5, "xícara", "óleo"], [1, "colher de chá", "sal"]]),
    ...ing(2, [[4, "un", "ovos"], [100, "g", "queijo prato"], [null, null, "sal", "a gosto"]]),
    ...ing(3, [[1, "un", "ovo"], [300, "g", "farinha de trigo"], [1, "xícara", "granola"]]),
  ],
  grocery_lists: [{ id: "lista", household_id: HH, name: "Lista atual", is_default: true, position: 0, created_at: "2026-01-01" }],
  meal_plans: [],
  recipe_sends: [],
};
const sent = [];
const db = startMockSupabase(tables, {
  rpc: {
    send_recipes_to_list: (a) => {
      sent.push(a);
      for (const s of a.p_sends) {
        tables.meal_plans.find((m) => m.id === s.meal).listed_at = new Date().toISOString();
        tables.recipe_sends.push({ id: `envio-${s.meal}`, meal_plan_id: s.meal });
      }
      return { sends: a.p_sends.map((s) => `envio-${s.meal}`), items: [...new Set(a.p_sends.flatMap((s) => s.items.map((i) => i.name)))].map((name) => ({ name, status: "added" })) };
    },
    undo_recipe_send: (a) => {
      const send = tables.recipe_sends.find((s) => s.id === a.p_send);
      tables.recipe_sends = tables.recipe_sends.filter((s) => s !== send);
      tables.meal_plans.find((m) => m.id === send.meal_plan_id).listed_at = null;
      return [{ name: "Ovos", status: "reduced" }, { name: "Queijo prato", status: "removed" }];
    },
  },
});
const ai = startMockGemini();
tables.members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(10_000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  // Terça-feira
  await p.clock.setFixedTime(new Date("2026-12-29T12:00:00-03:00"));
  await p.goto(`${BASE}/login?next=/receitas`);
  await p.getByLabel("E-mail").fill("semana@teste.local");
  await p.getByLabel("Senha").fill("senha-de-teste");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.getByRole("link", { name: "Bolo de cenoura" }).click();

  await p.getByText(/Nutrição estimada: \d+ kcal por porção/).click();
  await p.getByText("Fonte: TACO (Unicamp)").waitFor();
  await p.getByRole("button", { name: "Tirar dúvida" }).click();
  await p.getByRole("button", { name: "O que posso substituir?" }).click();
  await p.getByText("dá para trocar o óleo por manteiga").waitFor();
  must(JSON.stringify(ai.state.last.body).includes("Bolo de cenoura"), "a receita não foi para o assistente");
  must(tables.recipe_extractions?.at(-1)?.kind === "assistente", "uso do assistente não registrado");
  await p.screenshot({ path: `${OUT}/semana-1-duvida.png` });
  await p.getByRole("button", { name: "Fechar" }).click();
  // No modo cozinha, Esc fecha só o painel de dúvidas
  await p.getByRole("button", { name: "Modo cozinha" }).click();
  await p.getByLabel(/^Modo cozinha:/).getByRole("button", { name: "Tirar dúvida" }).click();
  await p.getByRole("textbox", { name: "Pergunta" }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByText("Passo 1 de 2").waitFor();
  await p.getByRole("button", { name: "Sair do modo cozinha" }).click();
  log("nutrição e assistente na receita e no modo cozinha");

  await p.getByRole("link", { name: "Planejar" }).click();
  await p.getByText("Toque em + no dia em que vai fazer “Bolo de cenoura”.").waitFor();
  const plan = async (day, meal, title, more = 0) => {
    await p.getByRole("button", { name: `Planejar refeição de ${day}` }).click();
    const sheet = p.locator("dialog[open]");
    await sheet.getByRole("radio", { name: meal }).click();
    await sheet.getByRole("radio", { name: title }).click();
    for (let i = 0; i < more; i++) await sheet.getByRole("button", { name: "Mais porções" }).click();
    await sheet.getByRole("button", { name: "Pôr na semana" }).click();
    await sheet.waitFor({ state: "detached" });
  };
  await plan("Segunda", "Jantar", "Omelete"); // já passou: não entra na compra
  await plan("Quarta", "Lanche", "Bolo de cenoura", 8);
  await plan("Quarta", "Café da manhã", "Panqueca");
  await plan("Sexta", "Jantar", "Omelete");
  const wed = await p.getByRole("listitem", { name: /^Quarta/ }).innerText();
  must(wed.indexOf("Panqueca") < wed.indexOf("Bolo"), "refeições fora de ordem");
  await p.screenshot({ path: `${OUT}/semana-2-plano.png`, fullPage: true });
  await p.reload();
  await p.getByRole("button", { name: "Gerar lista de 3 refeições" }).click();
  const list = p.getByRole("list", { name: "Lista da semana" }).getByRole("listitem");
  await list.first().waitFor();
  const rows = (await list.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  // Bolo dobrado (6 ovos, 480 g) + panqueca (1, 300 g) + omelete (4)
  must(JSON.stringify(rows) === JSON.stringify(["Açúcar 800 g", "Farinha de trigo 780 g", "Granola confira: falta medida em parte", "Óleo 240 ml", "Ovos 11 un", "Queijo prato 100 g", "Sal"]) || JSON.stringify(rows) === JSON.stringify(["Açúcar 800 g", "Farinha de trigo 780 g", "Granola", "Óleo 240 ml", "Ovos 11 un", "Queijo prato 100 g", "Sal"]), "lista errada: " + JSON.stringify(rows));
  await p.screenshot({ path: `${OUT}/semana-3-lista.png` });
  await list.filter({ hasText: "Sal" }).getByRole("checkbox").uncheck();
  await p.getByRole("button", { name: "Enviar 6 para “Lista atual”" }).click();
  await p.getByText("6 ingredientes foram para “Lista atual”.").waitFor();
  must(sent.length === 1 && sent[0].p_sends.length === 3 && sent[0].p_sends.every((s) => s.items.every((i) => !("key" in i) && i.name !== "Sal")), "envio errado: " + JSON.stringify(sent));
  const eggs = sent[0].p_sends.map((s) => s.items.find((i) => i.name === "Ovos").quantity);
  must(JSON.stringify(eggs.sort()) === "[1,4,6]", "ovos por receita errados: " + eggs);
  await p.getByText("Tudo o que foi planejado já está na lista.").waitFor();
  log("três refeições viram uma lista única, enviada uma vez só");
  await p.getByRole("button", { name: "Desfazer envio de Omelete de Sexta" }).click();
  await p.getByText("O envio de “Omelete” foi desfeito. Saiu da lista: Queijo prato. Diminuiu: Ovos.").waitFor();
  await p.getByRole("button", { name: "Gerar lista de 1 refeição" }).waitFor();
  must((await p.getByRole("button", { name: /^Desfazer envio/ }).count()) === 2, "as outras refeições deviam continuar na lista");
  await p.screenshot({ path: `${OUT}/semana-4-desfeito.png`, fullPage: true });
  log("desfazer uma refeição mantém as outras");

  await p.getByRole("button", { name: "Tirar Omelete de Sexta" }).click();
  await p.getByRole("button", { name: "Próxima semana" }).click();
  await p.getByText("04/01 a 10/01").waitFor();
  await p.getByText("Toque em + para planejar uma refeição.").waitFor();
  must(tables.meal_plans.length === 3, "não tirou do plano");
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} finally {
  await browser.close();
  db.close();
  ai.close();
}
