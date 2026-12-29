import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compatiblePack, parsePack, unitPrice } from "../units.ts";
import { parseTausteProduct, parseTausteSearch, tausteAdapter } from "../tauste.ts";
import { confiancaAdapter, parseConfiancaPrice, parseConfiancaSearch } from "../confianca.ts";
import { refreshPrices, type Linked } from "../collect.ts";
import type { FetchLike } from "../types.ts";

const fx = (f: string) => readFileSync(join(__dirname, "fixtures", f), "utf8");

describe("tamanho da embalagem", () => {
  it("lê peso, volume e unidades", () => {
    expect(parsePack("Arroz Tio João Pacote 5kg")).toEqual({ qty: 5000, unit: "g" });
    expect(parsePack("Leite Italac Tetra Pack 1000ml")).toEqual({ qty: 1000, unit: "ml" });
    expect(parsePack("Leite Integral Jussara 1 Litro")).toEqual({ qty: 1000, unit: "ml" });
    expect(parsePack("Sabão Líquido Omo 3L")).toEqual({ qty: 3000, unit: "ml" });
    expect(parsePack("Bombom Ferrero Caixa 158,9g")).toEqual({ qty: 158.9, unit: "g" });
    expect(parsePack("Cerveja Heineken 6x350ml")).toEqual({ qty: 2100, unit: "ml" });
    expect(parsePack("Papel Higiênico Neve 12 rolos")).toEqual({ qty: 12, unit: "un" });
    expect(parsePack("Ovos brancos dúzia")).toEqual({ qty: 12, unit: "un" });
    expect(parsePack("Banana nanica")).toBeNull();
  });
  it("calcula preço por kg, litro e unidade", () => {
    expect(unitPrice(24.9, { qty: 450, unit: "g" })).toEqual({ value: 55.3333, per: "kg" });
    expect(unitPrice(5.38, { qty: 1000, unit: "ml" })).toEqual({ value: 5.38, per: "L" });
    expect(unitPrice(18, { qty: 12, unit: "un" })).toEqual({ value: 1.5, per: "un" });
    expect(unitPrice(null, { qty: 1, unit: "un" })).toBeNull();
  });
  it("aceita similar com tamanho até 20% diferente", () => {
    expect(compatiblePack({ qty: 1000, unit: "ml" }, { qty: 900, unit: "ml" })).toBe(true);
    expect(compatiblePack({ qty: 1000, unit: "ml" }, { qty: 500, unit: "ml" })).toBe(false);
    expect(compatiblePack({ qty: 1000, unit: "ml" }, { qty: 1000, unit: "g" })).toBe(false);
  });
});

describe("Tauste", () => {
  it("lê a busca", () => {
    const r = parseTausteSearch(fx("tauste-busca.html"), "https://tauste.com.br");
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ externalId: "599", brand: "Italac", price: 5.38, listPrice: 5.38, onSale: false, available: true, pack: { qty: 1000, unit: "ml" } });
    expect(r[0].url).toBe("https://tauste.com.br/sorocaba1/leite-longa-vida-italac-integral-tetra-pack-1000ml.html");
    expect(r[1]).toMatchObject({ externalId: "8441", brand: "Finish", price: 24.9, listPrice: 29.37, onSale: true });
    expect(r[1].name).toBe("Detergente em Pó Finish para Máquina de Lava Louças Pote 450g");
  });
  it("lê o preço na página do produto", () => {
    expect(parseTausteProduct(fx("tauste-produto.html"), "8441")).toEqual({ price: 24.9, listPrice: 29.37, onSale: true, available: true });
    expect(() => parseTausteProduct("<html>mudou</html>", "8441")).toThrow(/mudou/);
  });
  it("consulta a unidade escolhida e recusa link de fora", async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      return { ok: true, status: 200, text: async () => fx("tauste-produto.html") };
    };
    const a = tausteAdapter();
    await a.getPrice({ externalId: "8441", location: "sorocaba3", url: "https://tauste.com.br/sorocaba1/detergente.html" }, fetchFn);
    expect(calls[0]).toBe("https://tauste.com.br/sorocaba3/detergente.html");
    await expect(a.getPrice({ externalId: "1", location: "sorocaba1", url: "https://evil.example/x.html" }, fetchFn)).rejects.toThrow(/fora do Tauste/);
    await expect(a.search("arroz", "../admin", fetchFn)).rejects.toThrow(/inválida/);
  });
});

describe("Confiança", () => {
  it("lê a busca e ignora produto inativo na unidade", () => {
    const r = parseConfiancaSearch(JSON.parse(fx("confianca-busca.json")), "ConfiancaSorocaba", "https://www.confianca.com.br");
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ externalId: "227250", brand: "Jussara", price: 4.79, listPrice: 5.18, onSale: true, pack: { qty: 1000, unit: "ml" } });
    expect(r[0].url).toBe("https://www.confianca.com.br/sorocaba/p/leite-longa-vida-integral-jussara-1-litro/227250");
    expect(r[0].imageUrl).toMatch(/^https:\/\/www\.confianca\.com\.br\/ccstore\/v1\/images\//);
    expect(r[1]).toMatchObject({ price: 5.45, onSale: false });
  });
  it("lê o preço com e sem promoção", () => {
    expect(parseConfiancaPrice(JSON.parse(fx("confianca-preco.json")))).toEqual({ price: 4.79, listPrice: 5.18, onSale: true, available: true });
    expect(parseConfiancaPrice({ list: 19.9 })).toEqual({ price: 19.9, listPrice: 19.9, onSale: false, available: true });
    expect(parseConfiancaPrice({})).toMatchObject({ price: null, available: false });
  });
  it("manda os cabeçalhos da unidade", async () => {
    let headers: Record<string, string> = {};
    const fetchFn: FetchLike = async (_url, init) => {
      headers = init?.headers ?? {};
      return { ok: true, status: 200, text: async () => fx("confianca-preco.json") };
    };
    await confiancaAdapter().getPrice({ externalId: "227250", location: "200001", url: null }, fetchFn);
    expect(headers["x-ccsite"]).toBe("200001");
    expect(headers["x-ccpricelistgroup"]).toBe("DefaultPriceListSorocaba183");
    await expect(confiancaAdapter().getPrice({ externalId: "../x", location: "200001", url: null }, fetchFn)).rejects.toThrow(/inválido/);
  });
});

describe("coleta", () => {
  const p = (id: string, ext: string, store = "confianca"): Linked => ({
    id, store_id: store, location: "ConfiancaSorocaba", external_id: ext, url: null, name: "Leite 1L", pack_qty: null, pack_unit: null,
  });
  it("não repete a mesma consulta e registra falhas por loja", async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      if (url.endsWith("/999")) return { ok: false, status: 500, text: async () => "erro" };
      return { ok: true, status: 200, text: async () => fx("confianca-preco.json") };
    };
    const { outcomes, stores } = await refreshPrices(
      [p("a", "227250"), p("b", "227250"), p("c", "999"), p("d", "1", "loja-x")],
      { confianca: confiancaAdapter() },
      fetchFn,
      { sleep: async () => {} },
    );
    expect(calls).toHaveLength(2);
    expect(outcomes.find((o) => o.id === "b")).toMatchObject({ ok: true, unitPrice: 4.79 });
    expect(outcomes.find((o) => o.id === "c")).toMatchObject({ ok: false, error: "Confiança respondeu 500" });
    expect(outcomes.find((o) => o.id === "d")).toMatchObject({ ok: false });
    expect(stores.find((s) => s.store_id === "confianca")).toMatchObject({ checked: 2, failed: 1 });
  });
  it("consulta dois por vez quando pedido, sem repetir nem passar do limite", async () => {
    let now = 0, most = 0;
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      return { ok: true, status: 200, text: async () => fx("confianca-preco.json") };
    };
    const list = ["1", "2", "3", "4", "5"].map((n) => p(n, n));
    const run = (parallel?: number) => refreshPrices(list, { confianca: confiancaAdapter() }, fetchFn, { parallel, sleep: async () => {} });
    const { outcomes, stores } = await run(2);
    expect(most).toBe(2);
    expect(new Set(calls).size).toBe(5);
    expect(calls).toHaveLength(5);
    expect(outcomes).toHaveLength(5);
    expect(stores).toMatchObject([{ checked: 5, failed: 0 }]);
    most = 0;
    await run();
    expect(most).toBe(1);
  });
  it("para quando a loja pede para esperar", async () => {
    let calls = 0;
    const fetchFn: FetchLike = async () => ({ ok: false, status: ++calls && 429, text: async () => "" });
    const list = Array.from({ length: 10 }, (_, n) => p(`${n}`, `${n}`));
    const r = await refreshPrices(list, { confianca: confiancaAdapter() }, fetchFn, { parallel: 2, sleep: async () => {} });
    expect(r.refused).toBe(true);
    expect(calls).toBeLessThanOrEqual(2);
    expect(r.outcomes.length).toBe(calls);
  });
});
