/**
 * Importar lista: texto colado e arquivo .docx, com revisão antes de adicionar.
 * Pré-requisitos: `npx supabase start`, `npm run build && npm start`, Chrome instalado.
 * Rode: node tests/e2e/fluxo-importar.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const email = `importar-${Date.now()}@teste.local`;

const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
const { error } = await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true, user_metadata: { name: "Imp" } });
if (error) throw error;
const asU = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await asU.auth.signInWithPassword({ email, password: "senha-forte-123" });
await asU.rpc("create_household", { p_name: "Casa importar" });

// .docx mínimo
function zip(name, content) {
  const data = deflateRawSync(Buffer.from(content));
  const n = Buffer.from(name);
  const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(Buffer.byteLength(content), 22); l.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(Buffer.byteLength(content), 24); c.writeUInt16LE(n.length, 28);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + data.length, 16);
  return Buffer.concat([l, n, data, c, n, e]);
}
const docx = "/tmp/lista-teste.docx";
writeFileSync(docx, zip("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Limpeza:</w:t></w:r></w:p><w:p><w:r><w:t>2 detergente</w:t></w:r></w:p><w:p><w:r><w:t>esponja</w:t></w:r></w:p></w:body></w:document>"));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo", deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
await p.goto(`${BASE}/login?next=/mercado`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL(/\/mercado/);

// 1) Texto colado (como vem do app Notas)
await p.getByRole("button", { name: "Importar lista" }).click();
await p.getByLabel("Texto da lista").fill("Lista do mercado\nHortifrúti:\n☐ 6 bananas\n☐ 1 kg tomate\n✓ alface\nMercearia:\narroz, feijão; 1,5 L azeite");
await p.screenshot({ path: `${OUT}/importar-01-colar.png` });
await p.getByRole("button", { name: "Revisar 6 itens" }).click();
const list = p.getByRole("list", { name: "Itens para importar" });
await list.waitFor();
if (await p.getByRole("checkbox", { name: "Alface" }).isChecked()) throw new Error("item já comprado na nota deveria vir desmarcado");
if ((await p.getByLabel("Setor de Tomate").inputValue()) === "") throw new Error("setor do título não aplicado");
await p.screenshot({ path: `${OUT}/importar-02-revisar.png` });
await p.getByRole("button", { name: "Adicionar 5 itens" }).click();
for (const n of ["Bananas", "Tomate", "Arroz", "Feijão", "Azeite"]) await p.getByRole("button", { name: new RegExp(`^${n}`) }).waitFor();
if (await p.getByRole("button", { name: /^(?:Marcar|Desmarcar) Alface/ }).count()) throw new Error("alface não deveria entrar");
log("texto colado: 5 itens, setores pelos títulos, item marcado ficou de fora");

// 2) Arquivo .docx
await p.getByLabel("Mais opções").click();
await p.getByRole("button", { name: "Importar lista" }).click();
await p.getByLabel("Escolher arquivo da lista").setInputFiles(docx);
await p.getByText("lista-teste.docx").waitFor();
await p.getByRole("button", { name: "Revisar 2 itens" }).click();
await p.getByRole("button", { name: "Adicionar 2 itens" }).click();
await p.getByRole("button", { name: /^(?:Marcar|Desmarcar) Detergente/ }).waitFor();
await p.getByRole("region", { name: "Limpeza" }).getByRole("button", { name: /^(?:Marcar|Desmarcar) Esponja/ }).waitFor();
await p.waitForTimeout(800);
await p.screenshot({ path: `${OUT}/importar-03-lista.png`, fullPage: true });
log("arquivo .docx importado no setor Limpeza");

// Chegou ao banco
let rows = [];
for (let i = 0; i < 20 && rows.length < 7; i++) {
  ({ data: rows } = await asU.from("grocery_items").select("name,quantity,unit,on_list").eq("on_list", true));
  if (rows.length < 7) await p.waitForTimeout(500);
}
if (rows.length !== 7) throw new Error(`esperava 7 itens no banco, veio ${rows.length}: ${JSON.stringify(rows)}`);
log("7 itens salvos no Supabase");
await browser.close();
console.log("TUDO OK");
