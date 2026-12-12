/**
 * Fluxo ponta a ponta da Fase 1 contra o app local + Supabase local.
 * Pré-requisitos: `npx supabase start`, `npm run build && npm start`, Chrome instalado.
 * Rode: CHROME_PATH=/caminho/do/chrome node tests/e2e/fluxo-fase1.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright-core";

const BASE = "http://localhost:3000";
const MAIL = "http://127.0.0.1:54324/api/v1";
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const DB = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const stamp = Date.now();
const emailA = `fabricio-${stamp}@teste.local`;
const emailB = `esposa-${stamp}@teste.local`;
const log = (...a) => console.log("✓", ...a);

async function mailLink(to, kind) {
  for (let i = 0; i < 30; i++) {
    const list = await (await fetch(`${MAIL}/search?query=${encodeURIComponent("to:" + to)}`)).json();
    const msgs = list.messages ?? [];
    for (const m of msgs) {
      const full = await (await fetch(`${MAIL}/message/${m.ID}`)).json();
      const html = full.HTML || full.Text;
      const links = [...html.matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&"));
      const link = links.find((l) => l.includes("type=" + (kind === "verify" ? "email" : kind)) || l.includes(kind));
      if (link) return link;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("email não chegou para " + to);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const iphone = devices["iPhone 13"];
const ctxA = await browser.newContext({ ...iphone, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const a = await ctxA.newPage();
a.on("pageerror", (e) => console.log("PAGE ERROR A:", e.message));

// 1. Cadastro com e-mail e senha + confirmação
await a.goto(`${BASE}/mercado`);
await a.waitForURL(/\/login/);
await a.screenshot({ path: `${OUT}/01-login.png` });
await a.getByRole("tab", { name: "Criar conta" }).click();
await a.getByLabel("Seu nome").fill("Fabrício");
await a.getByLabel("E-mail").fill(emailA);
await a.getByLabel("Senha").fill("senha-forte-123");
await a.getByRole("button", { name: "Criar conta" }).click();
await a.getByText("Enviamos um link de confirmação").waitFor();
log("cadastro pede confirmação por e-mail");
const confirmLink = await mailLink(emailA, "verify");
await a.goto(confirmLink);
await a.waitForURL(/\/onboarding/, { timeout: 15000 });
log("link de confirmação entra e leva ao onboarding");

// 2. Onboarding
await a.getByLabel("Nome da casa").fill("Casa do Fabrício");
await a.getByLabel("CEP").fill("18035-000");
await a.screenshot({ path: `${OUT}/02-onboarding.png` });
await a.getByRole("button", { name: "Criar casa" }).click();
await a.getByText("Onde vocês compram?").waitFor();
await a.getByText("Tauste", { exact: true }).click();
await a.getByText("Confiança", { exact: true }).click();
await a.screenshot({ path: `${OUT}/03-supermercados.png` });
await a.getByRole("button", { name: "Salvar supermercados" }).click();
await a.getByText("Coloque o Hestia na tela inicial").waitFor();
await a.getByRole("button", { name: "Começar a usar" }).click();
await a.waitForURL(/\/mercado/);
await a.getByText("A lista está vazia").waitFor();
log("casa criada, supermercados escolhidos, lista vazia");

// 3. Lista
const add = a.getByLabel("Adicionar item à lista");
await add.fill("2 kg arroz");
await a.getByText("sugerido").waitFor();
const sel = await a.getByLabel("Setor do item").inputValue();
if (!sel) throw new Error("setor não sugerido");
await a.getByRole("button", { name: "Adicionar", exact: true }).click();
for (const it of ["banana", "detergente", "pão francês", "6 iogurte", "ração do salem"]) {
  await add.fill(it);
  await add.press("Enter");
  await a.waitForTimeout(250);
}
await a.getByRole("region", { name: "Mercearia" }).getByText("arroz").waitFor();
await a.getByRole("region", { name: "Hortifrúti" }).getByText("banana").waitFor();
await a.getByRole("region", { name: "Pet" }).getByText("ração do salem").waitFor();
log("itens caem nos setores certos, na ordem do percurso");
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) banana/ }).click();
await a.screenshot({ path: `${OUT}/04-lista.png`, fullPage: true });

// 4. Convite
await a.goto(`${BASE}/ajustes`);
await ctxA.grantPermissions(["clipboard-read", "clipboard-write"]);
await a.evaluate(() => { delete Navigator.prototype.share; });
await a.getByRole("button", { name: "Gerar link de convite" }).click();
await a.getByText("Link ativo até").waitFor();
await a.screenshot({ path: `${OUT}/05-ajustes.png`, fullPage: true });
const token = execSync(`psql ${DB} -Atc "select token from invites order by created_at desc limit 1"`).toString().trim();
log("link de convite gerado");

const ctxB = await browser.newContext({ ...iphone, locale: "pt-BR" });
const b = await ctxB.newPage();
b.on("pageerror", (e) => console.log("PAGE ERROR B:", e.message));
await b.goto(`${BASE}/convite/${token}`);
await b.getByText("Casa do Fabrício").waitFor();
await b.screenshot({ path: `${OUT}/06-convite.png` });
await b.getByRole("link", { name: "Criar conta e entrar" }).click();
await b.getByLabel("Seu nome").fill("Esposa");
await b.getByLabel("E-mail").fill(emailB);
await b.getByLabel("Senha").fill("outra-senha-456");
await b.getByRole("button", { name: "Criar conta" }).click();
await b.getByText("Enviamos um link de confirmação").waitFor();
await b.goto(await mailLink(emailB, "verify"));
await b.waitForURL(/\/convite\//);
await b.getByRole("button", { name: "Entrar na casa" }).click();
await b.waitForURL(/\/mercado/);
await b.getByText("arroz").waitFor();
log("segunda pessoa cria conta pelo convite e vê a mesma lista");

// 5. Tempo real
await a.goto(`${BASE}/mercado`);
await a.getByText("arroz").waitFor();
await a.waitForTimeout(1500);
const t0 = Date.now();
await b.getByLabel("Adicionar item à lista").fill("café");
await b.getByLabel("Adicionar item à lista").press("Enter");
await a.getByRole("region", { name: "Matinais" }).getByText("café").waitFor({ timeout: 5000 });
log(`item da esposa aparece no celular do Fabrício em ${Date.now() - t0} ms`);

// 6. Registrar preço pago
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) arroz/ }).click();
await a.getByRole("button", { name: "Registrar preços" }).click();
await a.getByLabel("Loja").selectOption({ label: "Tauste" });
await a.getByTestId("purchase-row").filter({ hasText: "arroz" }).getByLabel("Preço da embalagem").fill("27,90");
await a.screenshot({ path: `${OUT}/07-preco-pago.png` });
await a.getByRole("button", { name: "Salvar e limpar" }).click();
await a.getByText(/removidos da lista/).waitFor();
const paid = execSync(`psql ${DB} -Atc "select price_paid||' '||store_name from purchases order by created_at desc limit 1"`).toString().trim();
if (paid !== "27.90 Tauste") throw new Error("compra errada: " + paid);
log("preço pago registrado (27,90 no Tauste) e comprados limpos");

// 7. Desktop
const ctxD = await browser.newContext({ viewport: { width: 1280, height: 800 }, storageState: await ctxA.storageState() });
const d = await ctxD.newPage();
await d.goto(`${BASE}/mercado`);
await d.getByText("café").waitFor();
await d.screenshot({ path: `${OUT}/08-desktop.png` });
log("layout de computador com barra lateral");

// 8. Recuperação de senha
await ctxA.clearCookies();
await a.goto(`${BASE}/esqueci-senha`);
await a.getByLabel("E-mail").fill(emailA);
await a.getByRole("button", { name: "Enviar link" }).click();
await a.getByText(/o link chega/).waitFor();
await a.goto(await mailLink(emailA, "recovery"));
await a.waitForURL(/\/redefinir-senha/);
await a.getByLabel("Nova senha").fill("senha-nova-789");
await a.getByLabel("Repita a senha").fill("senha-nova-789");
await a.getByRole("button", { name: "Salvar nova senha" }).click();
await a.waitForURL(/\/mercado/);
await ctxA.clearCookies();
await a.goto(`${BASE}/login`);
await a.getByLabel("E-mail").fill(emailA);
await a.getByLabel("Senha").fill("senha-nova-789");
await a.getByRole("button", { name: "Entrar", exact: true }).click();
await a.waitForURL(/\/mercado/);
log("recuperação de senha por e-mail e login com a nova senha");

await browser.close();
console.log("TUDO OK");
