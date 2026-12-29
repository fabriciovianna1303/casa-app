/**
 * Fase 5: preços. Usa lojas falsas na porta 4020.
 * Precisa de: npx supabase functions serve --env-file <arquivo> com
 *   TAUSTE_BASE_URL=http://<gateway docker>:4020/tauste  CONFIANCA_BASE_URL=http://<gateway docker>:4020/confianca  CRON_SECRET=teste-cron
 * Rode: node tests/e2e/fluxo-fase5.mjs /tmp/telas
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, devices } from "playwright-core";
import { startMockStores } from "./mock-stores.mjs";

const BASE = "http://localhost:3000";
const API = "http://127.0.0.1:54321";
const DB = process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const local = JSON.parse(execSync("npx supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
const OUT = process.argv[2] ?? "/tmp/casa-telas";
mkdirSync(OUT, { recursive: true });
const log = (...x) => console.log("✓", ...x);
const sql = (q) => execSync(`psql ${DB} -Atc "${q}"`).toString().trim();
const mock = startMockStores(4020);

const email = `fase5-${Date.now()}@teste.local`;
const admin = createClient(API, local.SECRET_KEY, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email, password: "senha-forte-123", email_confirm: true });
await admin.from("stores").update({ status: "active" }).in("id", ["tauste", "confianca"]);
const u = createClient(API, local.PUBLISHABLE_KEY, { auth: { persistSession: false } });
await u.auth.signInWithPassword({ email, password: "senha-forte-123" });
const { data: hh } = await u.rpc("create_household", { p_name: "Casa F5", p_city: "Sorocaba" });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("PAGE ERROR:", e.message));
await p.goto(`${BASE}/login?next=/ajustes`);
await p.getByLabel("E-mail").fill(email);
await p.getByLabel("Senha").fill("senha-forte-123");
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL(/\/ajustes/);

// Supermercados + unidade (sugere a de Sorocaba)
await p.getByRole("checkbox", { name: /Tauste/ }).check();
await p.getByRole("checkbox", { name: /Confiança/ }).check();
if ((await p.getByLabel("Unidade do Tauste").inputValue()) !== "sorocaba1") throw new Error("unidade do Tauste não sugerida");
if ((await p.getByLabel("Unidade do Confiança").inputValue()) !== "ConfiancaSorocaba") throw new Error("unidade do Confiança não sugerida");
await p.getByText("Preços atualizados sozinhos 2 vezes por dia.").waitFor();
await p.getByText("Preços atualizados quando alguém da casa abre o item.").waitFor();
await p.getByLabel("Unidade do Tauste").selectOption("sorocaba2");
await p.getByRole("button", { name: "Salvar supermercados" }).click();
await p.getByText("Supermercados salvos.").waitFor();
const saved = sql(`select string_agg(store_id||':'||location, ',' order by store_id) from household_stores where household_id='${hh}'`);
if (saved !== "confianca:ConfiancaSorocaba,tauste:sorocaba2") throw new Error("lojas salvas erradas: " + saved);
await p.getByRole("heading", { name: "Supermercados" }).scrollIntoViewIfNeeded();
await p.screenshot({ path: `${OUT}/precos-01-lojas.png` });
log("casa escolhe Tauste e Confiança com a unidade de Sorocaba");

// Item e preço pago
await p.goto(`${BASE}/mercado`);
await p.getByLabel("Adicionar item à lista").fill("Leite integral");
await p.getByRole("button", { name: "Adicionar", exact: true }).click();
await p.getByRole("button", { name: "Editar Leite integral" }).waitFor();
const itemId = sql(`select id from grocery_items where household_id='${hh}' and name='Leite integral'`);
// Este fluxo testa o vínculo feito à mão: desliga a escolha automática do item (o automático tem fluxo-auto.mjs)
sql(`update grocery_items set auto_price=false where id='${itemId}'`);
await p.waitForTimeout(3000);
sql(`delete from store_products where item_id='${itemId}'`);
await p.reload();
sql(`insert into purchases (household_id, item_id, item_name, store_id, store_name, price_paid, purchased_at) values ('${hh}', '${itemId}', 'Leite integral', 'confianca', 'Confiança', 5.20, current_date - 7)`);

await p.getByRole("button", { name: "Editar Leite integral" }).click();
await p.getByRole("checkbox", { name: /Monitorar preço/ }).check();
await p.getByLabel("Marca preferida").fill("Jussara");
await p.getByLabel("Similares aceitas").fill("Italac, Parmalat");
await p.getByRole("button", { name: /^Salvar/ }).click();

// Confiança: vincula a marca preferida
const conf = p.getByTestId("store-confianca");
// Sem produto vinculado, a busca da loja já abre sozinha
const confResults = p.getByRole("list", { name: "Resultados no Confiança" });
await confResults.getByText("Leite Longa Vida Integral Jussara 1 Litro").waitFor();
await confResults.getByText("marca preferida").first().waitFor();
await p.screenshot({ path: `${OUT}/precos-02-busca.png` });
await confResults.getByRole("listitem").filter({ hasText: "Jussara 1 Litro" }).getByRole("button", { name: "Vincular" }).click();
await p.getByRole("button", { name: "Sim, salvar" }).click();
const confRow = conf.getByTestId("linked-product");
await confRow.getByText("R$ 4,79", { exact: true }).waitFor();
await confRow.getByText("R$ 5,18", { exact: true }).waitFor();
await confRow.getByText("R$ 4,79/L", { exact: true }).waitFor();
await confRow.getByText(/7,9% abaixo do que vocês pagaram/).waitFor();
log("vincula o produto do Confiança e mostra preço, preço 'de', preço por litro e diferença do pago");

// Tauste: a marca preferida não existe, vincula similar aceita
const tau = p.getByTestId("store-tauste");
const tauResults = p.getByRole("list", { name: "Resultados no Tauste" });
await tauResults.getByText("similar aceita").waitFor();
await tauResults.getByRole("listitem").filter({ hasText: "Italac" }).getByRole("button", { name: "Vincular" }).click();
await p.getByRole("button", { name: "Sim, salvar" }).click();
const tauRow = tau.getByTestId("linked-product");
await tauRow.getByText("R$ 5,38", { exact: true }).waitFor();
await tauRow.getByText("≈ similar", { exact: true }).waitFor();
await tauRow.getByText(/3,5% acima do que vocês pagaram/).waitFor();
const tSearch = mock.state.calls.find((c) => c.path.startsWith("/tauste/sorocaba2/catalogsearch"));
if (!tSearch) throw new Error("busca não usou a unidade sorocaba2");
await p.screenshot({ path: `${OUT}/precos-03-item.png`, fullPage: true });
log("Tauste sem a marca preferida: vínculo marcado como similar, na unidade escolhida");

const linked = sql(`select string_agg(store_id||':'||external_id||':'||is_similar, ',' order by store_id) from store_products where item_id='${itemId}'`);
if (linked !== "confianca:227250:false,tauste:599:true") throw new Error("vínculos errados: " + linked);

// Fecha e vê o preço na lista
await p.keyboard.press("Escape");
const chip = p.getByTestId("item-price");
await chip.getByText("R$ 4,79").waitFor();
await chip.getByText("Confiança").waitFor();
await p.screenshot({ path: `${OUT}/precos-04-lista.png` });
log("lista mostra o menor preço atual e a queda em relação ao pago");

// Reabrir o item consulta o Tauste de novo só depois do intervalo mínimo
sql(`update store_products set last_checked_at = now() - interval '1 hour' where item_id='${itemId}'`);
mock.state.tauste[599] = 5.38;
const before = mock.state.calls.length;
await p.getByRole("button", { name: "Editar Leite integral" }).click();
await p.getByTestId("store-tauste").getByText(/Consultado hoje/).waitFor();
await p.waitForTimeout(1500);
const reopenCalls = mock.state.calls.slice(before).map((c) => c.path);
if (!reopenCalls.some((x) => x.includes("/tauste/sorocaba2/"))) throw new Error("abrir o item não consultou o Tauste: " + reopenCalls.join(" "));
await p.keyboard.press("Escape");
log("abrir o item atualiza o preço do Tauste (sem robô)");

// Painel de preços
await p.goto(`${BASE}/mercado/precos`);
await p.getByTestId("price-row").first().waitFor();
await p.getByTestId("cart-total").waitFor();
await p.getByText(/abaixo do que vocês pagaram/).first().waitFor();
await p.getByTestId("store-option").filter({ hasText: "Confiança" }).getByText(/4,79/).first().waitFor();
const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 0) throw new Error(`painel mais largo que a tela (${overflow}px)`);
await p.screenshot({ path: `${OUT}/precos-05-painel.png`, fullPage: true });
await p.getByRole("button", { name: "Atualizar preços" }).click();
await p.getByText(/Os preços já estavam atualizados|preços? consultados?/).waitFor();
log("painel de preços com filtro, mercado de cada produto e atualizar preços");

// Nenhuma tela recomenda comprar
const body = (await p.locator("body").innerText()).toLowerCase();
if (/compre|vale a pena|recomend/.test(body)) throw new Error("texto de recomendação encontrado");
log("texto só factual");

await browser.close();
mock.close();
console.log("TUDO OK");
