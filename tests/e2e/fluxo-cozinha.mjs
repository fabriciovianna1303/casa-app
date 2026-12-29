/**
 * Uma receita feita do início ao fim no modo cozinha. Não precisa de Docker: usa um Supabase falso na porta 54399.
 * export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=teste
 * npm run build && npx next start -p 3105
 * Rode: CHROME_PATH=... node tests/e2e/fluxo-cozinha.mjs /tmp/telas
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
const ID = "00000000-0000-4000-8000-0000000000bb";
const ing = [[3, null, "cenouras médias", "picadas"], [0.5, "xícara", "óleo", null], [2, "xícara", "açúcar", null], [3, null, "ovos", null], [2, "xícara", "farinha de trigo", null], [1, "colher de sopa", "fermento em pó", null], [4, "colher de sopa", "chocolate em pó", null], [2, "colher de sopa", "óleo", "para a cobertura"], [null, null, "sal", "a gosto"], [null, null, "sal", "a gosto"]];
const members = [];
const db = startMockSupabase({
  members,
  recipes: [{
    id: ID, household_id: HH, title: "Bolo de cenoura", source_url: null, source_platform: "manual", source_author: null, source_text: null, photo_path: null, servings: 8, total_minutes: 60,
    steps: ["Bata as cenouras, o óleo, os ovos e metade do açúcar por 3 minutos.", "Misture a farinha, o sal e o fermento.", "Asse a 180 °C por 35 a 40 minutos.", "Derreta o chocolate com o restante do açúcar e cubra o bolo."],
    tips: [], tags: [], category: null, favorite: false, video_url: null, rating: null, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z",
  }],
  recipe_ingredients: ing.map(([quantity, unit, item, note], position) => ({ id: `i${position}`, recipe_id: ID, household_id: HH, position, quantity, unit, item, note, section: null, used_in: [] })),
});
members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  let asked = 0;
  p.on("dialog", (d) => { asked++; d.accept(); });
  await p.addInitScript(() => {
    window.beeps = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...a) { window.beeps++; return start.apply(this, a); };
  });
  await p.clock.install();
  await p.goto(`${BASE}/login?next=/receitas/${ID}`);
  await p.getByLabel("E-mail").fill("cozinha@teste.local");
  await p.getByLabel("Senha").fill("senha-de-teste");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL(new RegExp(`/receitas/${ID}`));
  await p.getByText("2 xícaras de farinha de trigo ≈ 240 g").waitFor();
  await p.getByText("4 colheres de sopa de chocolate em pó", { exact: true }).waitFor();
  log("gramas só onde o peso é conhecido");

  await p.getByRole("button", { name: "Modo cozinha" }).click();
  const cook = p.getByRole("dialog");
  const here = cook.getByRole("region", { name: "Ingredientes deste passo" }).getByRole("listitem");
  await cook.getByText("Passo 1 de 4").waitFor();
  must((await here.count()) === 5, "passo 1 devia ter 5 ingredientes: " + (await here.allInnerTexts()));
  await cook.getByText("total da receita, usado também no passo 4").waitFor();
  must((await cook.getByText("Está mais de uma vez na lista: confira qual usar aqui.").count()) === 2, "faltou avisar do óleo repetido");
  await p.screenshot({ path: `${OUT}/cozinha-1.png` });
  log("passo 1 mostra só o que usa");

  await cook.getByRole("button", { name: "Marcar 3 min" }).click();
  await p.clock.runFor(60_000);
  await cook.getByText(/^(2:00|1:59)$/).waitFor();
  await cook.getByRole("button", { name: /Próximo/ }).click();
  await cook.getByText("Passo 2 de 4").waitFor();
  must((await here.count()) === 3, "passo 2 devia ter 3 ingredientes, com o sal uma vez só");
  must((await p.evaluate(() => window.beeps)) === 0, "tocou antes da hora");
  await p.clock.runFor(125_000);
  await cook.getByText("Passo 1: 3 min. Tempo!").waitFor();
  must((await p.evaluate(() => window.beeps)) > 0, "não tocou");
  await p.screenshot({ path: `${OUT}/cozinha-2-alarme.png` });
  await cook.getByRole("button", { name: "Parar" }).click();
  const after = await p.evaluate(() => window.beeps);
  await p.clock.runFor(10_000);
  must((await p.evaluate(() => window.beeps)) === after, "continuou tocando depois de parar");
  log("cronômetro segue em outro passo, toca e para");

  await cook.getByRole("button", { name: /Próximo/ }).click();
  await cook.getByRole("button", { name: "Marcar 35 min a 40 min" }).click();
  await cook.getByRole("button", { name: "Outro tempo" }).click();
  await cook.getByLabel("Minutos").fill("10");
  await cook.getByRole("button", { name: "Iniciar" }).click();
  await cook.getByRole("button", { name: "Pausar cronômetro do passo 3" }).nth(1).click();
  await cook.getByText("Passo 3, pausado").waitFor();
  await p.screenshot({ path: `${OUT}/cozinha-3.png` });
  await p.clock.runFor(60_000);

  await p.reload();
  await p.getByRole("button", { name: "Continuar no passo 3" }).click();
  await cook.getByText("Passo 3 de 4").waitFor();
  await cook.getByText(/^(33:|34:0)\d+$/).waitFor();
  await cook.getByText("Passo 3, pausado").waitFor();
  log("recarregar não perde o passo nem os cronômetros");
  await cook.getByRole("button", { name: "Tirar cronômetro do passo 3" }).nth(1).click();
  await p.clock.runFor(35 * 60_000);
  await cook.getByText("A receita diz até 40 min: confira o ponto.").waitFor();
  await cook.getByRole("button", { name: "Parar" }).click();

  await cook.getByRole("button", { name: /Próximo/ }).click();
  await cook.getByText("total da receita, usado também no passo 1").waitFor();
  await cook.getByRole("button", { name: "Terminei" }).click();
  await cook.waitFor({ state: "detached" });
  await p.getByRole("button", { name: "Modo cozinha" }).waitFor();
  must(asked === 0, "não devia perguntar nada ao terminar sem cronômetro");
  log("receita terminada e sessão limpa");

  await p.getByRole("button", { name: "Mais porções" }).click({ clickCount: 8 });
  await p.getByText("4 xícaras de farinha de trigo ≈ 480 g").waitFor();
  await p.getByRole("button", { name: "Modo cozinha" }).click();
  await cook.getByText(/Quantidades para 16 porções/).waitFor();
  await cook.getByRole("button", { name: /Próximo/ }).click();
  await p.reload();
  await p.getByRole("button", { name: "Continuar no passo 2" }).click();
  await cook.getByText("4 xícaras de farinha de trigo ≈ 480 g").waitFor();
  log("porções escolhidas valem no modo cozinha, também ao voltar");
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} finally {
  await browser.close();
  db.close();
}
