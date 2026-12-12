/**
 * Fase 2: a lista funciona sem internet e sincroniza quando a conexão volta.
 * Pré-requisitos: `npx supabase start`, `npm run build && npm start`, Chrome instalado.
 * Rode: node tests/e2e/fluxo-offline.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
// Chaves do Supabase local, lidas do próprio CLI (nunca use as de produção aqui)
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const PUB = local.PUBLISHABLE_KEY;
const SECRET = local.SECRET_KEY;
const DB = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const stamp = Date.now();
const log = (...x) => console.log("✓", ...x);
const sql = (q) => execSync(`psql ${DB} -Atc "${q}"`).toString().trim();

// Duas contas já confirmadas, na mesma casa
const admin = createClient(API, SECRET, { auth: { persistSession: false } });
const users = [];
for (const who of ["a", "b"]) {
  const email = `offline-${who}-${stamp}@teste.local`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: who } });
  if (error) throw error;
  users.push({ email, id: data.user.id });
}
const asA = createClient(API, PUB, { auth: { persistSession: false } });
await asA.auth.signInWithPassword({ email: users[0].email, password: "senha-forte-123" });
const { data: hh, error: hhErr } = await asA.rpc("create_household", { p_name: "Casa offline" });
if (hhErr) throw hhErr;
const hhId = typeof hh === "string" ? hh : hh.id;
sql(`insert into members (household_id, user_id, role) values ('${hhId}', '${users[1].id}', 'member')`);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const iphone = devices["iPhone 13"];

async function login(email) {
  const ctx = await browser.newContext({ ...iphone, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
  await p.goto(`${BASE}/login?next=/mercado`);
  await p.getByLabel("E-mail").fill(email);
  await p.getByLabel("Senha").fill("senha-forte-123");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL(/\/mercado/);
  return { ctx, p };
}

const { ctx: ctxA, p: a } = await login(users[0].email);
const { p: b } = await login(users[1].email);

// Garante que o service worker já controla a página (cache do app)
await a.evaluate(() => navigator.serviceWorker.ready);
await a.reload();
await a.waitForFunction(() => !!navigator.serviceWorker.controller);

const add = (page, text) => page.getByLabel("Adicionar item à lista").fill(text).then(() => page.getByLabel("Adicionar item à lista").press("Enter"));
await add(a, "arroz");
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) arroz/ }).waitFor();
await a.waitForTimeout(800);
log("lista online com arroz");

// Sem internet
await ctxA.setOffline(true);
await a.getByText(/Sem internet/).waitFor();
await add(a, "feijão");
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) feijão/ }).waitFor();
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) arroz/ }).click();
await a.getByText(/2 mudanças guardadas/).waitFor();
await a.screenshot({ path: `${OUT}/offline-01-sem-internet.png` });
log("sem internet: adiciona e marca itens, com aviso de mudanças guardadas");

// Fecha e abre o app ainda sem internet
await a.reload();
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) feijão/ }).waitFor({ timeout: 10000 });
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) arroz/, pressed: true }).waitFor();
await a.getByText(/2 mudanças guardadas/).waitFor();
log("app reabre sem internet com a lista e as mudanças");

// Enquanto isso, a outra pessoa adiciona algo online
await add(b, "leite");
await b.getByRole("button", { name: /^(?:Marcar|Desmarcar) leite/ }).waitFor();

// Internet volta
await ctxA.setOffline(false);
await a.getByTestId("offline-status").waitFor({ state: "detached", timeout: 15000 });
await a.getByRole("button", { name: /^(?:Marcar|Desmarcar) leite/ }).waitFor({ timeout: 10000 });
const feijao = sql(`select on_list from grocery_items where household_id='${hhId}' and name='feijão'`);
const arroz = sql(`select checked from grocery_items where household_id='${hhId}' and name='arroz'`);
if (feijao !== "t" || arroz !== "t") throw new Error(`sincronização errada: feijão=${feijao} arroz=${arroz}`);
await b.getByRole("button", { name: /^(?:Marcar|Desmarcar) feijão/ }).waitFor({ timeout: 10000 });
await b.getByRole("button", { name: /^(?:Marcar|Desmarcar) arroz/, pressed: true }).waitFor({ timeout: 10000 });
await a.screenshot({ path: `${OUT}/offline-02-sincronizado.png` });
log("conexão volta: mudanças enviadas, a outra pessoa vê tudo, e o item dela chega");

// Sair apaga a cópia local
await a.goto(`${BASE}/ajustes`);
await a.getByRole("button", { name: "Sair" }).click();
await a.waitForURL(/\/login/);
const left = await a.evaluate(() => Object.keys(localStorage).filter((k) => /^casa:(lista|fila|casas):/.test(k)));
if (left.length) throw new Error("dados locais ficaram depois de sair: " + left.join(","));
log("sair da conta apaga a lista guardada no aparelho");

await browser.close();
console.log("TUDO OK");
