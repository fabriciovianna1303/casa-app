/**
 * Preço automático: ao abrir a lista, o app vincula sozinho o mesmo produto (ou o mais parecido) em cada loja e mostra marca e tamanho.
 * Pré-requisitos: Supabase local, `supabase functions serve --env-file` com lojas falsas (porta 4020), `npm start`.
 * Rode: node tests/e2e/fluxo-auto.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";
import { startMockStores } from "./mock-stores.mjs";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const email = `auto-${Date.now()}@teste.local`;
const mock = startMockStores(4020);

const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.from("stores").update({ status: "active" }).in("id", ["tauste", "confianca"]);
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "Auto" } });
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const house = (await u.rpc("create_household", { p_name: "Casa auto" })).data;
await u.from("household_stores").insert([
  { household_id: house, store_id: "tauste", location: "sorocaba1" },
  { household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" },
]);
await u.rpc("add_grocery_item", { p_household: house, p_name: "Leite", p_section: null, p_quantity: null, p_unit: null });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
await p.goto(`${BASE}/login?next=/mercado`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL((x) => x.pathname === "/mercado");

// Sem tocar em nada: a lista vincula o item nas duas lojas da casa e mostra o menor preço
await p.getByTestId("item-price").getByText(/Confiança/).waitFor({ timeout: 30000 });
await p.getByText("Jussara · 1 L", { exact: true }).first().waitFor({ timeout: 30000 });
log("lista aberta: item vinculado sozinho nas lojas da casa");

await p.getByRole("button", { name: "Editar Leite" }).click();
// O item vinculado passa a ser monitorado sozinho, e o automático já vem ligado
const autoBox = p.getByRole("checkbox", { name: /Procurar nas lojas sozinho/ });
await autoBox.waitFor({ timeout: 20000 });
if (!(await autoBox.isChecked())) throw new Error("automático deveria vir ligado");
if (!(await p.getByRole("checkbox", { name: /Monitorar preço/ }).isChecked())) throw new Error("item vinculado deveria ficar monitorado");
const labels = p.getByTestId("product-label");
await p.getByTestId("store-confianca").getByText("Jussara · 1 L").waitFor({ timeout: 20000 });
await p.getByTestId("store-tauste").getByText("Italac · 1 L").waitFor();
if ((await p.getByText("escolhido pelo app").count()) !== 2) throw new Error("selo do automático");
// Marcas diferentes: uma das lojas fica marcada como similar
if ((await p.getByText("≈ similar", { exact: true }).count()) !== 1) throw new Error("selo de similar");
await p.getByTestId("store-confianca").scrollIntoViewIfNeeded();
await p.screenshot({ path: `${OUT}/auto-01-item.png` });
log("no item: Jussara 1 L no Confiança e Italac 1 L no Tauste, com marca e tamanho");
console.log("  rótulos:", await labels.allInnerTexts());

// Marca preferida: Tauste fica sem produto e avisa
await p.getByLabel("Marca preferida").fill("Jussara");
await p.getByRole("button", { name: "Salvar e buscar de novo" }).click();
await p.getByText("Nenhum produto que bata com “Leite” no Tauste.").waitFor({ timeout: 20000 });
if (await p.getByTestId("store-tauste").getByTestId("product-label").count()) throw new Error("Tauste deveria ficar sem produto");
log("marca preferida sem produto na loja: avisa e não escolhe outra marca");
await p.keyboard.press("Escape");

// Na lista: preço, marca, tamanho e loja
await p.waitForTimeout(500);
await p.getByTestId("item-price").getByText(/Confiança/).waitFor({ timeout: 30000 });
await p.getByText("Jussara · 1 L", { exact: true }).first().waitFor({ timeout: 30000 });
await p.screenshot({ path: `${OUT}/auto-02-lista.png` });
log("na lista aparece R$ 4,79 · Jussara · 1 L · Confiança");

await browser.close();
mock.close();
console.log("TUDO OK");
