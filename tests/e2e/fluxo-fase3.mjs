/**
 * Fase 3: compras da casa por cômodo e cuidados do Salem, no navegador.
 * Pré-requisitos: `npx supabase start`, `npm run build && npm start`, Chrome instalado.
 * Rode: node tests/e2e/fluxo-fase3.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const iso = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const email = `fase3-${Date.now()}@teste.local`;
const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
const { error } = await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
if (error) throw error;
const asUser = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await asUser.auth.signInWithPassword({ email, password: "senha-forte-123" });
await asUser.rpc("create_household", { p_name: "Casa do Fabrício" });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
p.on("dialog", (d) => d.accept());
await p.goto(`${BASE}/login?next=/casa`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL(/\/casa/);

// ---------- Casa ----------
await p.getByText("Nada anotado ainda").waitFor();
await p.screenshot({ path: `${OUT}/casa-01-vazia.png` });
async function addHome(name, room, priority, price, url) {
  await p.getByRole("button", { name: "Adicionar", exact: true }).click();
  await p.getByLabel("O que comprar").fill(name);
  await p.getByLabel("Cômodo", { exact: true }).selectOption({ label: room });
  await p.getByRole("radio", { name: priority }).click();
  if (price) await p.getByLabel("Preço estimado").fill(price);
  if (url) await p.getByLabel("Link do produto").fill(url);
  await p.getByRole("button", { name: "Salvar" }).click();
  await p.getByRole("region", { name: room.replace(/^\S+ /, "") }).getByText(name).waitFor();
}
await addHome("Cortina blackout", "🛏️ Quarto", "Precisa", "189,90", "loja.exemplo.com/cortina");
await addHome("Panela de pressão", "🍳 Cozinha", "Quero", "249,00");
await addHome("Tapete", "🛋️ Sala", "Um dia", "");
await p.getByText("R$ 438,90").first().waitFor();
await p.getByText("1 sem preço").waitFor();
log("itens por cômodo com prioridade e total estimado (R$ 438,90)");
await p.screenshot({ path: `${OUT}/casa-02-lista.png`, fullPage: true });

await p.getByRole("navigation", { name: "Filtrar por cômodo" }).getByRole("button", { name: /Quarto/ }).click();
await p.getByRole("region", { name: "Cozinha" }).waitFor({ state: "detached" });
await p.getByRole("button", { name: "Todos" }).click();
log("filtro por cômodo");

await p.getByRole("button", { name: "Marcar Panela de pressão como comprado" }).click();
await p.getByText("R$ 189,90").first().waitFor();
await p.getByText("Comprados").click();
await p.getByRole("button", { name: "Voltar para a lista" }).waitFor();
log("marcar como comprado tira do total e vai para Comprados");

// ---------- Salem ----------
await p.goto(`${BASE}/salem`);
await p.getByText("Cadastre o Salem").waitFor();
await p.screenshot({ path: `${OUT}/salem-01-vazio.png` });
await p.getByRole("button", { name: "Criar ficha" }).click();
await p.getByLabel("Nome", { exact: true }).fill("Salem");
await p.getByLabel("Nascimento").fill("2022-09-15");
await p.getByLabel("Raça").fill("SRD");
await p.getByLabel("Castrado").selectOption("sim");
await p.getByLabel("Nome ou clínica").fill("Clínica Miau");
await p.getByLabel("Telefone").fill("(15) 99999-0000");
await p.getByRole("button", { name: "Salvar" }).click();
await p.getByRole("link", { name: /Clínica Miau/ }).waitFor();
log("ficha do Salem com veterinário (toque para ligar)");

async function newEvent(kind, fill) {
  await p.getByRole("button", { name: "Registro", exact: true }).click();
  await p.getByRole("radio", { name: kind }).click();
  await fill();
  await p.getByRole("button", { name: "Salvar" }).click();
  await p.getByRole("dialog").waitFor({ state: "hidden" });
}
await newEvent("Vacina", async () => {
  await p.getByLabel("Qual vacina").fill("V4");
  await p.getByLabel("Data", { exact: true }).fill(iso(-360));
  await p.getByLabel("Próxima data").fill(iso(5));
  await p.getByLabel("Veterinário").fill("Dra. Ana");
  const pdf = "/tmp/carteira.pdf";
  writeFileSync(pdf, "%PDF-1.4\n% carteira de vacina\n");
  await p.locator('input[type="file"]').setInputFiles(pdf);
  await p.getByText("Abrir PDF").waitFor();
});
await newEvent("Vermífugo", async () => {
  await p.getByLabel("Produto ou motivo").fill("Drontal");
  await p.getByRole("button", { name: "Repetir em 3 meses" }).click();
});
await newEvent("Peso", async () => {
  await p.getByLabel(/Peso \(kg\)/).fill("4,1");
  await p.getByLabel("Data", { exact: true }).fill(iso(-120));
});
await newEvent("Peso", async () => {
  await p.getByLabel(/Peso \(kg\)/).fill("4,4");
});
const reminders = p.getByRole("region", { name: "Próximos cuidados" });
await reminders.getByText("Vacina · V4").waitFor();
await reminders.getByText(/em 5 dias/).waitFor();
await reminders.getByText("Vermífugo · Drontal").waitFor();
await p.getByText("4,4 kg").first().waitFor();
await p.getByRole("img", { name: /Peso de 4,1 kg/ }).waitFor();
log("vacina com próxima data vira lembrete; vermífugo em 3 meses; gráfico de peso");

await p.getByRole("button", { name: "Registrar", exact: true }).click();
await p.getByLabel("Produto").fill("Ração Golden castrados");
await p.getByLabel("Qtd.").fill("10");
await p.getByLabel("Preço pago").fill("249,90");
await p.getByLabel("Data da compra").fill(iso(-25));
await p.getByLabel(/Costuma durar/).fill("30");
await p.getByRole("button", { name: "Salvar" }).click();
await p.getByText("acabando").waitFor();
await p.getByText(/Acaba por volta de/).waitFor();
log("compra de ração com aviso de acabando");
await p.screenshot({ path: `${OUT}/salem-02-ficha.png`, fullPage: true });

// "Feito" no lembrete registra a nova dose e fecha o lembrete
await reminders.getByRole("listitem").filter({ hasText: "V4" }).getByRole("button", { name: "Feito" }).click();
await p.getByLabel("Qual vacina").inputValue().then((v) => { if (v !== "V4") throw new Error("não preencheu a vacina"); });
await p.getByRole("button", { name: "Repetir em 1 ano" }).click();
await p.getByRole("button", { name: "Salvar" }).click();
await p.getByRole("dialog").waitFor({ state: "hidden" });
await reminders.getByText(/em 365 dias|em 364 dias|em 366 dias/).waitFor();
log("lembrete resolvido com o novo registro (próximo em 1 ano)");

const d = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, storageState: await ctx.storageState() })).newPage();
await d.goto(`${BASE}/salem`);
await d.getByText("Histórico", { exact: true }).waitFor();
await d.screenshot({ path: `${OUT}/salem-03-desktop.png`, fullPage: true });
await d.goto(`${BASE}/casa`);
await d.getByText("Cortina blackout").waitFor();
await d.screenshot({ path: `${OUT}/casa-03-desktop.png`, fullPage: true });
log("telas de computador");

await browser.close();
console.log("TUDO OK");
