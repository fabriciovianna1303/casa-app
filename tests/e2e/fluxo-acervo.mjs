/**
 * Acervo de vídeos de receita: miniaturas por tipo de receita, toque abre o link de origem, e "Guardar só o vídeo".
 * Pré-requisitos: Supabase local e `npm start`.
 * Rode: node tests/e2e/fluxo-acervo.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const sql = (q) => execSync(`psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -tAc ${JSON.stringify(q)}`).toString().trim();
const RUN = Date.now();
const email = `acervo-${RUN}@teste.local`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "Acervo" } });
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const house = (await u.rpc("create_household", { p_name: "Casa acervo" })).data;
const cover = `${house}/receitas/capa.png`;
const up = await u.storage.from("anexos").upload(cover, PNG, { contentType: "image/png" });
if (up.error) throw up.error;
const ins = await u.from("recipes").insert([
  { household_id: house, title: "Banoffee de travessa", source_url: "https://www.instagram.com/reel/abc123/", source_platform: "instagram", photo_path: cover },
  { household_id: house, title: "Receita da Ana", category: "aves", source_url: "https://www.tiktok.com/@ana/video/1", source_platform: "tiktok" },
  { household_id: house, title: "Bolo de cenoura", source_url: "https://youtu.be/xyz", source_platform: "youtube" },
  { household_id: house, title: "Arroz da casa", source_platform: "manual" },
]);
if (ins.error) throw ins.error;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
await p.goto(`${BASE}/login?next=/receitas`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL((x) => x.pathname === "/receitas");

// Filtro por tipo de receita na lista
await p.getByRole("button", { name: "🍗 Frango e aves" }).click();
await p.getByText("Receita da Ana").waitFor();
if (await p.getByText("Bolo de cenoura").count()) throw new Error("filtro por tipo não filtrou");
await p.getByRole("button", { name: "Todas" }).click();
log("filtro por tipo de receita (Frango e aves)");

// Acervo de vídeos
await p.getByRole("button", { name: /Vídeos salvos · 3/ }).click();
await p.getByRole("region", { name: "Doces e sobremesas" }).getByTestId("video-card").waitFor();
await p.getByRole("region", { name: "Bolos e tortas" }).getByRole("link", { name: /^Bolo de cenoura salvo/ }).waitFor();
await p.getByRole("region", { name: "Frango e aves" }).getByRole("link", { name: /^Receita da Ana salvo/ }).waitFor();
if ((await p.getByTestId("video-card").count()) !== 3) throw new Error("receita sem link entrou no acervo");
const thumb = p.getByRole("link", { name: "Abrir o vídeo de Banoffee de travessa no Instagram" });
if ((await thumb.getAttribute("href")) !== "https://www.instagram.com/reel/abc123/") throw new Error("miniatura não aponta para o vídeo");
if ((await thumb.getAttribute("target")) !== "_blank") throw new Error("miniatura não abre fora do app");
await thumb.locator("img").waitFor();
await p.getByText(/salvo em \d\d\/\d\d\/\d\d/).first().waitFor();
await p.screenshot({ path: `${OUT}/acervo-01-videos.png`, fullPage: true });
log("acervo: 3 vídeos em Doces, Bolos e Frango, miniatura abre o link de origem, data em que foi salvo");

// Link sem legenda: guardar só o vídeo
await p.goto(`${BASE}/receitas/nova`);
await p.getByLabel("Link da receita").fill(`https://www.instagram.com/reel/semlegenda${RUN}/`);
await p.getByRole("button", { name: "Ler receita" }).click();
await p.getByRole("button", { name: /Guardar só o vídeo/ }).click({ timeout: 40000 });
await p.waitForURL((x) => /^\/receitas\/[0-9a-f-]{36}$/.test(x.pathname));
const saved = sql(`select source_platform||'|'||category from recipes where source_url='https://www.instagram.com/reel/semlegenda${RUN}/'`);
if (saved !== "instagram|outros") throw new Error("vídeo guardado errado: " + saved);
await p.goto(`${BASE}/receitas`);
await p.getByRole("button", { name: /Vídeos salvos · 4/ }).click();
await p.getByRole("region", { name: "Outros" }).getByRole("link", { name: /^Vídeo do Instagram salvo/ }).waitFor();
log("link sem legenda: 'Guardar só o vídeo' põe no acervo");

await browser.close();
console.log("TUDO OK");
