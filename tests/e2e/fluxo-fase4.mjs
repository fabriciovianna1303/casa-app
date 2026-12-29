/**
 * Fase 4: receitas. Usa uma API do Gemini falsa na porta 4010.
 * Suba o app com: GEMINI_API_KEY=teste GEMINI_BASE_URL=http://127.0.0.1:4010 npm start
 * Rode: node tests/e2e/fluxo-fase4.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";
import { startMockGemini } from "./mock-gemini.mjs";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const DB = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const mock = startMockGemini();

const email = `fase4-${Date.now()}@teste.local`;
const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const { data: hh } = await u.rpc("create_household", { p_name: "Casa F4" });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
p.on("dialog", (d) => d.accept());
await p.goto(`${BASE}/login?next=/receitas`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL(/\/receitas/);
await p.getByText("Cole um link de receita").waitFor();
await p.screenshot({ path: `${OUT}/receitas-01-vazio.png` });

// Link de site comum (o app não busca páginas fora das redes): pede para colar a legenda
await p.getByRole("link", { name: "Adicionar receita" }).click();
await p.getByLabel("Link da receita").fill("Olha esse bolo https://receitas.exemplo.com/bolo");
await p.getByRole("button", { name: "Ler receita" }).click();
await p.getByText(/Cole a legenda ou a receita abaixo/).waitFor();
const legenda = "Bolo de cenoura 🥕\nIngredientes: 3 cenouras, 1/2 xícara de óleo, 2 xícaras de açúcar, 3 ovos, 2 xícaras de farinha\nModo de preparo: bata tudo e asse. #bolo #receita";
await p.getByLabel("Legenda ou texto da receita").fill(legenda);
await p.screenshot({ path: `${OUT}/receitas-02-colar.png` });
// Modelo principal sobrecarregado: o app tenta o próximo modelo grátis sozinho
mock.state.busy = new Set(["gemini-3.8-flash"]);
mock.state.urls = [];
await p.getByRole("button", { name: "Ler receita" }).click();
await p.getByText("Confira antes de salvar").waitFor();
mock.state.busy = new Set();
if (mock.state.urls.length !== 2 || !mock.state.urls[1].includes("/models/gemini-3.6-flash:generateContent")) throw new Error("não tentou o modelo reserva: " + mock.state.urls.join(", "));
if (!/\/v1beta\/models\/gemini-[\w.-]+:generateContent$/.test(mock.state.last.url)) throw new Error("modelo errado: " + mock.state.last.url);
if (mock.state.last.headers["x-goog-api-key"] !== "teste") throw new Error("chave não enviada");
if (mock.state.last.body.generationConfig?.responseMimeType !== "application/json") throw new Error("sem saída JSON");
if (!JSON.stringify(mock.state.last.body).includes("Bolo de cenoura")) throw new Error("legenda não enviada");
const farinha = p.getByLabel("Ingrediente 5", { exact: true });
if ((await farinha.inputValue()) !== "farinha de trigo") throw new Error("ingrediente 5 errado");
await p.screenshot({ path: `${OUT}/receitas-03-revisao.png`, fullPage: true });
log("legenda colada vira receita para revisão, com o item incerto destacado");

await p.getByLabel("Nome", { exact: true }).fill("Bolo de cenoura da vó");
await p.getByRole("button", { name: "Salvar receita" }).click();
await p.waitForURL(/\/receitas\/[0-9a-f-]{36}/);
await p.getByRole("heading", { name: "Bolo de cenoura da vó" }).waitFor();
await p.getByText("1/2 xícara de óleo", { exact: true }).waitFor();
const saved = execSync(`psql ${DB} -Atc "select source_platform||'|'||(source_text is not null)||'|'||array_length(steps,1) from recipes where household_id='${hh}'"`).toString().trim();
if (saved !== "outro|true|3") throw new Error("receita salva errada: " + saved);
log("receita salva com link, legenda original e 3 passos");

// Porções
for (let i = 0; i < 8; i++) await p.getByRole("button", { name: "Mais porções" }).click();
await p.getByText("16 porções").waitFor();
await p.getByText("1 xícara de óleo", { exact: true }).waitFor();
await p.getByText("6 ovos", { exact: true }).waitFor();
log("dobrar porções recalcula as quantidades");
await p.screenshot({ path: `${OUT}/receitas-04-receita.png`, fullPage: true });

// Ingredientes para a lista (só alguns)
await p.getByRole("checkbox", { name: /açúcar/ }).uncheck();
await p.getByRole("button", { name: /Adicionar 4 à lista do mercado/ }).click();
await p.getByText("4 ingredientes foram para a lista do mercado.").waitFor();
const onList = execSync(`psql ${DB} -Atc "select string_agg(name||':'||coalesce((select name from grocery_sections s where s.id=section_id),'-'), ', ' order by name) from grocery_items where household_id='${hh}' and on_list"`).toString().trim();
if (!onList.includes("Ovos:Hortifrúti") || !onList.includes("Farinha de trigo:Mercearia") || onList.includes("Açúcar")) throw new Error("lista errada: " + onList);
log("ingredientes escolhidos caem nos setores certos da lista: " + onList);

// Modo cozinha
await p.getByRole("button", { name: "Modo cozinha" }).click();
await p.getByText("Passo 1 de 3").waitFor();
await p.getByRole("button", { name: "Próximo" }).click();
await p.getByRole("dialog").getByText("Misture a farinha e o fermento.").waitFor();
await p.screenshot({ path: `${OUT}/receitas-05-cozinha.png` });
await p.getByRole("button", { name: "Sair do modo cozinha" }).click();
log("modo cozinha passo a passo");

// Digitar à mão + busca e favorito
await p.goto(`${BASE}/receitas/nova`);
await p.getByRole("button", { name: /Digitar a receita/ }).click();
await p.getByLabel("Nome", { exact: true }).fill("Frango na airfryer");
await p.getByLabel("Ingrediente 1", { exact: true }).fill("coxa de frango");
await p.getByLabel("Passo 1", { exact: true }).fill("Tempere e asse por 25 minutos.");
await p.getByLabel(/Tags/).fill("jantar, airfryer");
await p.getByRole("button", { name: "Salvar receita" }).click();
await p.waitForURL(/\/receitas\/[0-9a-f-]{36}/);
await p.goto(`${BASE}/receitas`);
await p.getByLabel("Buscar receitas").fill("frango");
await p.getByText("Bolo de cenoura da vó").waitFor({ state: "detached" });
await p.getByLabel("Buscar receitas").fill("oleo");
await p.getByText("Bolo de cenoura da vó").waitFor();
await p.getByLabel("Buscar receitas").fill("");
await p.getByRole("button", { name: "Favoritar Bolo de cenoura da vó" }).click();
await p.getByRole("button", { name: "Favoritas", exact: true }).click();
await p.getByText("Frango na airfryer").waitFor({ state: "detached" });
await p.getByRole("button", { name: "Todas", exact: true }).click();
await p.screenshot({ path: `${OUT}/receitas-06-lista.png`, fullPage: true });
log("receita digitada, busca por ingrediente sem acento e favoritas");

await browser.close();
mock.close();
console.log("TUDO OK");
