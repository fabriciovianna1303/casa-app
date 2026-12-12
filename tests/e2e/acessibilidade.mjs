/**
 * Acessibilidade (axe-core, WCAG 2.1 AA) em todas as telas e Lighthouse no celular nas principais.
 * Pré-requisitos: `npx supabase start`, `npm run build && npm start`, Chrome instalado.
 * Rode: node tests/e2e/acessibilidade.mjs [/tmp/relatorios]   (LIGHTHOUSE=0 para pular o Lighthouse)
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";

const require = createRequire(import.meta.url);
const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-a11y";
mkdirSync(OUT, { recursive: true });
const stamp = Date.now();
const email = `a11y-${stamp}@teste.local`;

// Casa com um pouco de tudo, para as telas não ficarem vazias
const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "A11y" } });
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const house = (await u.rpc("create_household", { p_name: "Casa acessível" })).data;
await u.from("household_stores").insert({ household_id: house, store_id: "confianca", location: "ConfiancaSorocaba" });
for (const n of ["Arroz", "Feijão", "Detergente", "Banana"]) {
  const it = (await u.rpc("add_grocery_item", { p_household: house, p_name: n, p_section: null, p_quantity: 1, p_unit: "un" })).data;
  await u.from("purchases").insert({ household_id: house, item_id: it.id, item_name: n, price_paid: 9.9, store_name: "Confiança" });
}
const pet = (await u.from("pets").insert({ household_id: house, name: "Salem" }).select("id").single()).data;
await u.from("pet_events").insert({ household_id: house, pet_id: pet.id, kind: "vacina", title: "V4", event_date: "2026-01-10", next_date: "2027-01-10" });
await u.from("recipes").insert({ household_id: house, title: "Bolo de cenoura", steps: ["Bater", "Assar"] }).then(() => {});
await admin.from("alerts").insert({ household_id: house, kind: "price_down", title: "Arroz: caiu 8%", body: "R$ 9,10 no Confiança.", dedupe_key: `a-${stamp}` });

const PAGES = ["/login", "/mercado", "/mercado/precos", "/mercado/gastos", "/receitas", "/casa", "/salem", "/alertas", "/ajustes", "/privacidade"];
const axe = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox", "--remote-debugging-port=9223"] });
let failed = 0;
for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", colorScheme: scheme });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login?next=/mercado`);
  await p.getByLabel("E-mail").fill(email);
  await p.getByLabel("Senha").fill("senha-forte-123");
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL((u) => u.pathname === "/mercado");
  for (const path of PAGES) {
    if (path === "/login") continue;
    await p.goto(BASE + path);
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(600);
    await p.addScriptTag({ content: axe });
    const res = await p.evaluate(async () =>
      // eslint-disable-next-line no-undef
      axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } }),
    );
    const bad = res.violations.filter((v) => ["serious", "critical"].includes(v.impact) || v.id === "target-size");
    const rest = res.violations.filter((v) => !bad.includes(v));
    console.log(`${bad.length ? "✗" : "✓"} axe ${scheme} ${path}${rest.length ? `  (menores: ${rest.map((v) => v.id).join(", ")})` : ""}`);
    for (const v of bad) {
      failed++;
      console.log(`   ${v.impact} ${v.id}: ${v.help}`);
      for (const n of v.nodes.slice(0, 4)) console.log(`     ${n.target.join(" ")} — ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`);
    }
  }
  // Tela de login sem sessão
  const anon = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", colorScheme: scheme });
  const lp = await anon.newPage();
  await lp.goto(`${BASE}/login`);
  await lp.addScriptTag({ content: axe });
  // eslint-disable-next-line no-undef
  const lr = await lp.evaluate(() => axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } }));
  const lbad = lr.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  console.log(`${lbad.length ? "✗" : "✓"} axe ${scheme} /login`);
  for (const v of lbad) { failed++; console.log(`   ${v.impact} ${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`); }
  await anon.close();
  if (scheme === "dark") await ctx.close();
}

// Lighthouse no celular, com a sessão do contexto claro (mesmo navegador, porta de depuração)
if (process.env.LIGHTHOUSE !== "0") {
  const { default: lighthouse } = await import("lighthouse");
  const scores = [];
  for (const path of ["/login", "/mercado", "/mercado/gastos", "/alertas", "/salem"]) {
    const r = await lighthouse(BASE + path, { port: 9223, output: "json", logLevel: "error", onlyCategories: ["performance", "accessibility", "best-practices", "seo"], formFactor: "mobile", disableStorageReset: true });
    const c = r.lhr.categories;
    const row = { path, desempenho: Math.round(c.performance.score * 100), acessibilidade: Math.round(c.accessibility.score * 100), boas_praticas: Math.round(c["best-practices"].score * 100), seo: Math.round(c.seo.score * 100) };
    scores.push(row);
    const low = Object.values(r.lhr.audits).filter((a) => a.score !== null && a.score < 0.9 && a.scoreDisplayMode === "binary").map((a) => a.id);
    console.log(`  lighthouse ${path}: ${JSON.stringify(row)}${low.length ? `  falhas: ${low.join(", ")}` : ""}`);
    writeFileSync(`${OUT}/lighthouse${path.replace(/\//g, "_")}.json`, JSON.stringify(r.lhr));
  }
  if (scores.some((s) => s.acessibilidade < 90 || s.boas_praticas < 90)) failed++;
}

await browser.close();
console.log(failed ? `FALHOU (${failed})` : "TUDO OK");
process.exit(failed ? 1 : 0);
