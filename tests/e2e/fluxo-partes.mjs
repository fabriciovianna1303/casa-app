/**
 * Partes da receita (óleo certo em cada passo), custo de xícaras e lista por receita com desfazer. Sem Docker: Supabase falso.
 * As contas do desfazer ficam no banco e não são testadas aqui.
 * export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=teste
 * npm run build && npx next start -p 3105
 * Rode: CHROME_PATH=... node tests/e2e/fluxo-partes.mjs /tmp/telas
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
const ID = "00000000-0000-4000-8000-0000000000cc";
const WARN = "Está mais de uma vez na lista: confira qual usar aqui.";
const lines = [[2, "colher de sopa", "óleo"], [500, "g", "frango desfiado"], [1, "xícara", "óleo"], [2, "xícara", "farinha de trigo"], [3, null, "ovos"]];
const tables = {
  members: [],
  recipes: [{ id: ID, household_id: HH, title: "Torta de frango", source_url: null, source_platform: "manual", source_author: null, source_text: null, photo_path: null, servings: 8, total_minutes: null, steps: ["Aqueça o óleo e refogue o frango.", "Bata a farinha, os ovos e o óleo.", "Asse por 40 minutos."], tips: [], tags: [], category: "salgados", favorite: false, video_url: null, rating: null, created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" }],
  recipe_ingredients: lines.map(([quantity, unit, item], position) => ({ id: `i${position}`, recipe_id: ID, household_id: HH, position, quantity, unit, item, note: null, section: null, used_in: [] })),
  grocery_lists: [{ id: "lista", household_id: HH, name: "Lista atual", is_default: true, position: 0, created_at: "2026-01-01" }],
  grocery_items: [{ id: "farinha", household_id: HH, name: "Farinha de trigo", section_id: null, on_list: false, checked: false, quantity: null, unit: null, times_added: 1, monitored: true, created_at: "2026-01-01" }],
  store_products: [{ id: "p1", household_id: HH, item_id: "farinha", store_id: "tauste", name: "Farinha de trigo 1kg", last_price: 5, pack_qty: 1000, pack_unit: "g", available: true, auto: true }],
  recipe_sends: [],
};
let n = 0;
const db = startMockSupabase(tables, {
  rpc: {
    send_recipes_to_list: (a) => {
      const id = `envio-${++n}`;
      const { recipe, items } = a.p_sends[0];
      tables.recipe_sends.push({ id, list_id: a.p_list, recipe_id: recipe, title: "Torta de frango", created_at: "2026-12-29T15:00:00Z", items: items.map((i, k) => ({ id: k, quantity: i.quantity, unit: i.unit, applied: true, item: { name: i.name } })) });
      return { sends: [id], items: [...new Set(items.map((i) => i.name))].map((name) => ({ name, status: "added" })) };
    },
    undo_recipe_send: (a) => {
      const s = tables.recipe_sends.find((x) => x.id === a.p_send);
      tables.recipe_sends = tables.recipe_sends.filter((x) => x !== s);
      return s.items.map((i) => ({ name: i.item.name, status: i.item.name === "Ovos" ? "reduced" : "removed" })).filter((x, i, all) => all.findIndex((y) => y.name === x.name) === i);
    },
  },
});
tables.members.push({ user_id: db.user.id, role: "owner", created_at: "2026-01-01", household: { id: HH, name: "Casa teste", city: null, state: null, cep: null, created_at: "2026-01-01", alert_threshold: 5 } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
  const p = await ctx.newPage();
  p.setDefaultTimeout(10_000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.goto(`${BASE}/login?next=/receitas/${ID}`);
  await p.getByLabel("E-mail").fill("partes@teste.local");
  await p.getByLabel("Senha").fill("senha-de-teste");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.getByTestId("recipe-cost").getByText("R$ 1,20", { exact: true }).waitFor();
  log("2 xícaras de farinha entram no custo pelo preço do pacote");

  const cook = p.getByRole("dialog", { name: /^Modo cozinha/ });
  const here = cook.getByRole("region", { name: "Ingredientes deste passo" }).getByRole("listitem");
  await p.getByRole("button", { name: "Modo cozinha" }).click();
  await cook.getByText(WARN).first().waitFor();
  must((await cook.getByText(WARN).count()) === 2, "sem partes, devia avisar nas duas linhas");
  await cook.getByRole("button", { name: "Sair do modo cozinha" }).click();

  await p.getByRole("button", { name: "Editar receita" }).click();
  const part = async (row, name, step) => {
    await p.getByRole("button", { name: `Parte e passos do ingrediente ${row}` }).click();
    await p.getByLabel(`Parte da receita do ingrediente ${row}`).fill(name);
    await p.getByRole("group", { name: `Passos do ingrediente ${row}` }).getByRole("button", { name: `Passo ${step}` }).click();
  };
  await part(1, "Recheio", 1);
  await p.screenshot({ path: `${OUT}/partes-1-edicao.png` });
  await part(2, "Recheio", 1);
  for (const row of [3, 4, 5]) await part(row, "Massa", 2);
  // Um passo novo no começo empurra os números dos ingredientes
  await p.getByRole("button", { name: "Passo", exact: true }).click();
  await p.getByLabel("Passo 4", { exact: true }).last().fill("Ligue o forno.");
  for (const from of [4, 3, 2]) await p.getByRole("button", { name: `Subir passo ${from}` }).click();
  await p.getByRole("button", { name: "Salvar receita" }).click();
  await p.getByRole("region", { name: "Recheio" }).waitFor();
  const saved = tables.recipe_ingredients.map((i) => [i.section, ...i.used_in].join(" "));
  must(JSON.stringify(saved) === JSON.stringify(["Recheio 2", "Recheio 2", "Massa 3", "Massa 3", "Massa 3"]), "partes salvas erradas: " + saved);
  await p.screenshot({ path: `${OUT}/partes-2-receita.png`, fullPage: true });
  log("partes e passos salvos, e acompanham a mudança de ordem");

  await p.getByRole("button", { name: "Modo cozinha" }).click();
  await cook.getByRole("button", { name: /Próximo/ }).click();
  await cook.getByText("Passo 2 de 4").waitFor();
  let text = (await here.allInnerTexts()).join(" ");
  must(/2 colheres de sopa de óleo/.test(text) && !/xícara de óleo/.test(text), "óleo errado no recheio: " + text);
  await cook.getByRole("button", { name: /Próximo/ }).click();
  await cook.getByText("Passo 3 de 4").waitFor();
  text = (await here.allInnerTexts()).join(" ");
  must(/1 xícara de óleo/.test(text) && !/colheres/.test(text), "óleo errado na massa: " + text);
  must((await cook.getByText(WARN).count()) === 0, "o aviso devia sumir");
  await p.screenshot({ path: `${OUT}/partes-3-cozinha.png` });
  await cook.getByRole("button", { name: "Sair do modo cozinha" }).click();
  log("cada passo mostra o óleo certo, sem aviso");

  const send = async () => {
    await p.getByRole("button", { name: "Enviar 5 para uma lista do mercado" }).click();
    await p.getByRole("button", { name: "Enviar 5 para “Lista atual”" }).click();
    await p.getByText(/foram para “Lista atual”/).waitFor();
  };
  await send();
  await p.getByRole("button", { name: "Desfazer", exact: true }).click();
  await p.getByText(/O envio de “Torta de frango” foi desfeito\./).waitFor();
  must(tables.recipe_sends.length === 0, "não desfez");
  await send();
  await p.getByRole("link", { name: "Ver lista" }).click();
  await p.getByTestId("edit-list").click();
  await p.getByRole("button", { name: "Receitas nesta lista: 1" }).click();
  const sheet = p.locator("dialog[open]");
  await sheet.getByRole("listitem", { name: "Torta de frango" }).getByText("3 un").waitFor();
  must((await sheet.getByText("Óleo", { exact: true }).count()) === 1, "óleo repetido na origem");
  await p.screenshot({ path: `${OUT}/partes-4-lista.png` });
  await sheet.getByRole("button", { name: "Desfazer envio de Torta de frango" }).click();
  await sheet.getByText(/foi desfeito\..*Diminuiu: Ovos\./).waitFor();
  await sheet.getByText("Nenhum item desta lista veio de receita.").waitFor();
  log("lista mostra a receita de origem e desfaz o envio");
  must(!errors.length, "erros na página: " + errors.join(" | "));
  console.log("TUDO OK");
} finally {
  await browser.close();
  db.close();
}
