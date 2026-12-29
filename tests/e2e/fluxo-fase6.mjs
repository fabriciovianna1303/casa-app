/**
 * Fase 6: tela de Alertas, preferências, limite e ligar avisos (push) no aparelho.
 * Pré-requisitos: `npx supabase start`, `npx supabase functions serve --env-file` (PUSH_TEST_ORIGINS=http://172.18.0.1:4030),
 * segredo "teste-cron" no Vault local, `npm run build && npm start`, Chrome instalado.
 * Rode: node tests/e2e/fluxo-fase6.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";
import { startMockPush } from "./mock-push.mjs";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const stamp = Date.now();
const email = `alertas-${stamp}@teste.local`;
const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() - 3 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "Fabi" } });
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const house = (await u.rpc("create_household", { p_name: "Casa alertas" })).data;
await u.from("household_stores").insert([{ household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" }, { household_id: house, store_id: "tauste", location: "sorocaba1" }]);
async function priced(name, paid, now, store) {
  const item = (await u.rpc("add_grocery_item", { p_household: house, p_name: name, p_section: null, p_quantity: null, p_unit: null })).data.id;
  await u.from("grocery_items").update({ monitored: true }).eq("id", item);
  await u.from("purchases").insert({ household_id: house, item_id: item, item_name: name, price_paid: paid, store_name: "Confiança", purchased_at: inDays(-20) });
  const sp = (await u.from("store_products").insert({ household_id: house, item_id: item, store_id: store, location: store === "tauste" ? "sorocaba1" : "ConfiancaSorocaba", external_id: `${name}${stamp}`, name }).select("id").single()).data.id;
  await admin.from("store_products").update({ last_price: now, last_available: true, last_checked_at: new Date().toISOString() }).eq("id", sp);
}
await priced("Azeite 500 ml", 42.9, 36.5, "confianca");
await priced("Café 500 g", 24.9, 27.9, "tauste");
await priced("Arroz 5 kg", 28.9, 29.5, "confianca"); // 2%: não avisa
const pet = (await u.from("pets").insert({ household_id: house, name: "Salem" }).select("id").single()).data.id;
await u.from("pet_events").insert({ household_id: house, pet_id: pet, kind: "vermifugo", title: "Milbemax", event_date: inDays(-85), next_date: inDays(5), remind_days: 7 });
const r = await fetch(`${API}/functions/v1/alertas`, { method: "POST", headers: { "content-type": "application/json", "x-cron-secret": "teste-cron" }, body: '{"action":"dispatch"}' }).then((x) => x.json());
const mineAlerts = (await u.from("alerts").select("kind").eq("household_id", house)).data;
if (r.error || mineAlerts.length !== 3) throw new Error(`esperava 3 alertas, veio ${JSON.stringify(r)} ${JSON.stringify(mineAlerts)}`);
log("3 alertas gerados (queda, alta e Salem; variação de 2% ficou de fora)");

const push = await startMockPush(4030);
const device = await push.device("fabi-mac");
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });

async function login(ctx) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
  await p.goto(`${BASE}/login?next=/alertas`);
  await p.getByLabel("E-mail").fill(email);
  await p.getByLabel("Senha").fill("senha-forte-123");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL(/\/alertas/);
  return p;
}

// iPhone no Safari (fora da Tela de Início): explica como instalar
const phone = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const ph = await login(phone);
await ph.getByText("Adicionar à Tela de Início").waitFor();
await ph.getByRole("listitem").filter({ hasText: "Azeite 500 ml: caiu 14,9%" }).waitFor();
await ph.getByText("R$ 36,50 no Confiança. Vocês pagaram R$ 42,90").waitFor();
await ph.getByText("Café 500 g: subiu 12%").waitFor();
await ph.getByText("Salem: Milbemax").waitFor();
await ph.waitForTimeout(500);
await ph.screenshot({ path: `${OUT}/alertas-01-iphone.png`, fullPage: true });
const overflow = await ph.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
if (overflow) throw new Error("tela de alertas mais larga que o celular");
log("iPhone: feed com os 3 alertas e instruções da Tela de Início");

// Computador: liga os avisos (assinatura do navegador simulada apontando para o push falso)
const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo", deviceScaleFactor: 2 });
await desk.grantPermissions(["notifications"], { origin: BASE });
await desk.addInitScript((dev) => {
  const toBuf = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0)).buffer;
  let sub = null;
  const make = (key) => ({
    endpoint: dev.endpoint,
    options: { applicationServerKey: key },
    toJSON: () => ({ endpoint: dev.endpoint, keys: { p256dh: dev.p256dh, auth: dev.auth } }),
    getKey: (n) => toBuf(n === "p256dh" ? dev.p256dh : dev.auth),
    unsubscribe: async () => { sub = null; return true; },
  });
  PushManager.prototype.subscribe = async function (opts) { sub = make(opts.applicationServerKey.buffer ?? opts.applicationServerKey); return sub; };
  PushManager.prototype.getSubscription = async function () { return sub; };
}, device);
const d = await login(desk);
await d.getByRole("button", { name: "Ligar avisos" }).click();
await d.getByText("Pronto. Mandamos um aviso de teste.").waitFor();
const got = push.received.filter((m) => m.device === "fabi-mac");
if (got.length !== 1 || got[0].title !== "Casa" || got[0].error) throw new Error(`push de teste: ${JSON.stringify(push.received)}`);
log("computador: avisos ligados e aviso de teste chegou cifrado e assinado");

// Preferências e limite
await d.getByRole("switch", { name: /Quedas e altas/ }).click();
await d.getByRole("radio", { name: "10%" }).click();
await d.waitForTimeout(800);
const prefs = (await u.from("alert_prefs").select("price, pet").eq("household_id", house).single()).data;
const th = (await u.from("households").select("alert_threshold").eq("id", house).single()).data.alert_threshold;
if (prefs.price !== false || prefs.pet !== true || Number(th) !== 10) throw new Error(`preferências não salvas: ${JSON.stringify(prefs)} ${th}`);
await d.screenshot({ path: `${OUT}/alertas-02-computador.png` });
log("preferência de preço desligada e limite da casa em 10%");

// Excluir um alerta
await d.getByRole("button", { name: "Excluir alerta Salem: Milbemax" }).click();
await d.getByText("Salem: Milbemax").waitFor({ state: "detached" });
log("alerta apagado");

await d.getByRole("button", { name: "Desligar" }).click();
await d.getByText("Avisos desligados neste aparelho.").waitFor();
const left = (await u.from("push_subscriptions").select("id")).data;
if (left.length) throw new Error("aparelho deveria sair da lista");
log("desligar remove o aparelho");

await browser.close();
await push.close();
console.log("TUDO OK");
