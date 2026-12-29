/**
 * Tarefas com rodízio e Linha do dia, no computador e no celular. Sem Docker: Supabase falso.
 * export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=teste
 * npm run build && npx next start -p 3105
 * Rode: CHROME_PATH=... node tests/e2e/fluxo-tarefas.mjs /tmp/telas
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
const TALLITA = "00000000-0000-4000-8000-000000000002";
// Terça, 29/12/2026, 17:40 em Brasília
const NOW = new Date("2026-12-29T20:40:00Z");
const day = (n) => new Date(Date.UTC(2026, 11, 29 + n)).toISOString().slice(0, 10);
const tables = {
  members: [], recipes: [], grocery_lists: [{ id: "lista", household_id: HH, name: "Lista atual", is_default: true, position: 0, created_at: "2026-01-01" }],
  rooms: [["cozinha", "Cozinha", "🍳"], ["banheiro", "Banheiro", "🛁"], ["servico", "Área de serviço", "🧺"]].map(([id, name, icon], position) => ({ id, household_id: HH, name, icon, position })),
  tasks: [], routines: [], task_completions: [],
  meal_plans: [{ id: "janta", household_id: HH, day: day(0), meal: "jantar", recipe_id: "risoto", recipe: { title: "Risoto de limão" } }],
  pet_reminders: [{ event_id: "v4", household_id: HH, pet_id: "salem", pet_name: "Salem", kind: "vacina", title: "Vacina V4", next_date: day(3), due: true, overdue: false }],
};
// Versão mínima das funções do banco: as regras completas estão na migração 28
const db = startMockSupabase(tables, {
  rpc: {
    complete_task: ({ p_task, p_due }) => {
      const t = tables.tasks.find((x) => x.id === p_task);
      must(t.due_on === p_due, "data vista diferente da data da tarefa");
      const c = { id: `feita-${tables.task_completions.length}`, household_id: HH, task_id: t.id, done_by: db.user.id, done_on: day(0), created_at: new Date().toISOString(), due_on: t.due_on, turn_user: t.turn_user };
      tables.task_completions.push(c);
      if (!t.repeat_unit) { t.done_at = NOW.toISOString(); return { completion: c.id, next_due: null, turn_user: null }; }
      t.due_on = day(t.repeat_every * (t.repeat_unit === "week" ? 7 : 1));
      if (t.rotates) t.turn_user = TALLITA;
      return { completion: c.id, next_due: t.due_on, turn_user: t.turn_user };
    },
    undo_task_completion: ({ p_completion }) => {
      const c = tables.task_completions.find((x) => x.id === p_completion);
      Object.assign(tables.tasks.find((x) => x.id === c.task_id), { due_on: c.due_on, turn_user: c.turn_user, done_at: null });
      tables.task_completions = tables.task_completions.filter((x) => x !== c);
      return null;
    },
  },
});
tables.members.push({ household_id: HH, user_id: db.user.id, role: "owner", created_at: "2026-01-01", profile: { display_name: "Fabricio Teste" }, household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });
const other = { household_id: HH, user_id: TALLITA, role: "member", created_at: "2026-01-02", profile: { display_name: "Tallita" }, household: tables.members[0].household };

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errors = [];
async function open(options) {
  const ctx = await browser.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...options });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  await p.clock.setFixedTime(NOW);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.goto(`${BASE}/login`);
  await p.getByLabel("E-mail").fill("cozinha@teste.local");
  await p.getByLabel("Senha", { exact: true }).fill("senha-forte-123");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL(/\/hoje/);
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

try {
  // O login usa a lista de casas da pessoa: a segunda moradora entra depois
  const p = await open({ viewport: { width: 1280, height: 900 } });
  tables.members.push(other);
  await p.getByRole("region", { name: "Linha do dia" }).getByText("Risoto de limão").waitFor();
  await p.getByRole("region", { name: "Sem horário" }).getByText("Vacina V4").waitFor();
  await check(p, "dia-1-vazio");
  await p.getByRole("link", { name: "Tarefas", exact: true }).click();
  await p.waitForURL(/\/hoje\/tarefas/);
  await p.reload();
  await p.getByRole("button", { name: "Lavar o banheiro" }).waitFor();
  await check(p, "tarefas-1-vazio");

  // Sugestão abre preenchida
  await p.getByRole("button", { name: "Limpar a cozinha" }).click();
  let sheet = p.getByRole("dialog", { name: "Nova tarefa" });
  await sheet.getByRole("button", { name: "Rodízio", pressed: true }).waitFor();
  must((await sheet.getByLabel("De quem é a vez").inputValue()) === `r:${db.user.id}`, "sugestão sem rodízio");
  // A sugestão traz a duração: a parte de baixo já vem aberta
  await sheet.getByLabel("Hora", { exact: true }).fill("18:00");
  await sheet.getByLabel("Cômodo").selectOption("cozinha");
  await check(p, "tarefas-2-editor");
  await sheet.getByRole("button", { name: "Adicionar tarefa" }).click();
  await p.getByText("“Limpar a cozinha” adicionada").waitFor();
  await p.getByRole("button", { name: "Editar Limpar a cozinha" }).waitFor();

  // Pelo "Adicionar" do menu: abre em Tarefa e a lista por trás atualiza sozinha
  await p.getByRole("button", { name: "Adicionar", exact: true }).click();
  sheet = p.getByRole("dialog", { name: "Adicionar" });
  await sheet.getByRole("button", { name: "Tarefa", exact: true, pressed: true }).waitFor();
  await sheet.getByRole("button", { name: "Adicionar tarefa" }).click();
  await sheet.getByRole("alert").waitFor();
  await sheet.getByLabel("Tarefa", { exact: true }).fill("Lavar o banheiro");
  await sheet.getByLabel("Repete").selectOption("1 week");
  await sheet.getByRole("button", { name: "Rodízio" }).click();
  await sheet.getByLabel("De quem é a vez").selectOption(`r:${TALLITA}`);
  await check(p, "adicionar-tarefa");
  await sheet.getByRole("button", { name: "Adicionar tarefa" }).click();
  await p.getByRole("button", { name: "Editar Lavar o banheiro" }).waitFor();
  const row = tables.tasks.find((t) => t.name === "Lavar o banheiro");
  must(row.repeat_every === 1 && row.repeat_unit === "week" && row.rotates && row.turn_user === TALLITA && row.due_on === day(0), "o Adicionar gravou errado: " + JSON.stringify(row));

  // Rotina criada no editor, e outra tarefa na mesma rotina
  for (const [i, name] of ["Levar o lixo", "Trocar a areia do Salem"].entries()) {
    await p.getByRole("link", { name: "Dia", exact: true }).click();
    await p.getByRole("button", { name: "Adicionar", exact: true }).click();
    sheet = p.getByRole("dialog", { name: "Adicionar" });
    await sheet.getByLabel("Tarefa", { exact: true }).fill(name);
    await sheet.getByLabel("Repete").selectOption("1 day");
    await sheet.getByRole("button", { name: "Hora, cômodo e rotina" }).click();
    if (i === 0) {
      await sheet.getByRole("combobox", { name: "Rotina" }).selectOption("nova");
      await sheet.getByLabel("Nome da rotina").fill("Rotina da noite");
      await sheet.getByLabel("Hora da rotina").fill("21:00");
    } else await sheet.getByRole("combobox", { name: "Rotina" }).selectOption({ label: "Rotina da noite, 21:00" });
    await sheet.getByRole("button", { name: "Adicionar tarefa" }).click();
    await sheet.waitFor({ state: "detached" });
  }
  must(tables.routines.length === 1 && tables.tasks.filter((t) => t.routine_id === tables.routines[0].id).length === 2, "rotina errada");
  tables.tasks.push({ id: "aspirador", household_id: HH, name: "Passar aspirador", room_id: null, routine_id: null, due_on: day(-2), start_time: "09:00:00", minutes: 20, repeat_every: 3, repeat_unit: "day", turn_user: TALLITA, rotates: true, done_at: null });
  log("cria tarefa por sugestão e pelo Adicionar, com rotina");

  await p.reload();
  const line = p.getByRole("region", { name: "Linha do dia" });
  await line.getByText("2 dias atrasada").waitFor();
  await line.getByText("Faltam 5").waitFor();
  await p.getByRole("region", { name: "A seguir" }).getByText("Passar aspirador").waitFor();
  await p.getByRole("region", { name: "Sem horário" }).getByText("Lavar o banheiro").waitFor();
  const text = await line.innerText();
  must(["Manhã", "Passar aspirador", "Tarde", "Agora", "Noite", "Limpar a cozinha", "Risoto de limão", "Rotina da noite"].every((w, i, a) => i === 0 || text.indexOf(a[i - 1]) < text.indexOf(w)), "ordem do dia errada: " + text);
  await check(p, "dia-2-cheio");

  // Concluir passa a vez; desmarcar volta
  await line.getByRole("checkbox", { name: "Concluir Limpar a cozinha" }).click();
  await p.getByText("“Limpar a cozinha” concluída. Próxima vez: amanhã, com Tallita.").waitFor();
  await line.getByText("1 de 3 feitas").waitFor();
  await check(p, "aviso");
  await line.getByRole("checkbox", { name: "Desmarcar Limpar a cozinha" }).click();
  await line.getByRole("checkbox", { name: "Concluir Limpar a cozinha" }).waitFor();
  must(tables.tasks[0].turn_user === db.user.id && tables.task_completions.length === 0, "desmarcar não voltou a vez");
  await line.getByRole("checkbox", { name: "Concluir Levar o lixo" }).click();
  await line.getByRole("region", { name: "Rotina da noite" }).getByText("1 de 2").waitFor();
  await line.getByRole("checkbox", { name: "Concluir Passar aspirador" }).click();
  await line.getByRole("button", { name: /Manhã/, expanded: false }).waitFor();
  log("linha do dia: atrasada, rotina, passar a vez, desmarcar e período que fecha");

  // Rotina muda de hora e some sem levar as tarefas
  await line.getByRole("button", { name: "Editar a rotina Rotina da noite" }).click();
  sheet = p.getByRole("dialog", { name: "Editar rotina" });
  await sheet.getByLabel("Hora (opcional)").fill("20:30");
  await sheet.getByRole("button", { name: "Salvar" }).click();
  await line.getByText("20:30").waitFor();
  await check(p, "dia-3-feitas");

  await p.getByRole("link", { name: "Tarefas", exact: true }).click();
  await p.getByRole("region", { name: "Divisão da semana" }).getByText("Fabricio 2").waitFor();
  await p.getByRole("checkbox", { name: "Concluir Lavar o banheiro" }).click();
  await p.getByRole("button", { name: "Desfazer" }).click();
  await p.getByRole("region", { name: "Divisão da semana" }).getByText("2 feitas").waitFor();
  await check(p, "tarefas-3-cheio");
  await p.getByRole("button", { name: "Editar Lavar o banheiro" }).click();
  await p.getByRole("dialog", { name: "Editar tarefa" }).getByRole("button", { name: "Excluir" }).click();
  await p.getByRole("button", { name: "Editar Lavar o banheiro" }).waitFor({ state: "detached" });
  must(!tables.tasks.some((t) => t.name === "Lavar o banheiro"), "não excluiu");
  log("tarefas: divisão da semana, desfazer e excluir");

  tables.members.pop();
  const m = await open({ ...devices["iPhone 13"], defaultBrowserType: undefined });
  tables.members.push(other);
  await m.reload();
  await m.getByRole("region", { name: "Linha do dia" }).getByText("Rotina da noite").waitFor();
  await check(m, "celular-dia");
  await m.getByRole("link", { name: "Tarefas", exact: true }).click();
  await m.getByRole("region", { name: "Próximos dias" }).waitFor();
  await check(m, "celular-tarefas");
  await m.getByRole("button", { name: "Adicionar", exact: true }).click();
  await m.getByRole("dialog", { name: "Adicionar" }).getByLabel("Tarefa", { exact: true }).fill("Regar as plantas");
  await check(m, "celular-adicionar");
  await m.getByRole("dialog", { name: "Adicionar" }).getByRole("button", { name: "Outro dia" }).click();
  await m.getByRole("dialog", { name: "Adicionar" }).getByLabel("Dia", { exact: true }).fill(day(4));
  await m.getByRole("dialog", { name: "Adicionar" }).getByRole("button", { name: "Adicionar tarefa" }).click();
  await m.getByRole("button", { name: "Editar Regar as plantas" }).waitFor();
  must(tables.tasks.at(-1).due_on === day(4), "dia escolhido não foi gravado");
  const dark = await open({ ...devices["iPhone 13"], defaultBrowserType: undefined, colorScheme: "dark" });
  await dark.getByRole("region", { name: "Linha do dia" }).getByText("Rotina da noite").waitFor();
  await check(dark, "celular-dia-escuro");
  log("celular, claro e escuro");
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} finally {
  await browser.close();
  db.close();
}
