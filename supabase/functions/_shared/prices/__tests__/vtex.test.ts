import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FetchLike } from "../types.ts";
import { cleanCep, parseVtexSearch, parseVtexSimulation, splitRef, VTEX_STORES, vtexAdapter, vtexCartUrl } from "../vtex.ts";

const fx = (f: string) => readFileSync(join(__dirname, "fixtures", f), "utf8");
const store = VTEX_STORES.atacadao;
const ok = (body: string) => ({ ok: true, status: 200, text: async () => body });

describe("loja VTEX (Atacadão)", () => {
  it("lê a busca com preço e estoque da região", () => {
    const r = parseVtexSearch(JSON.parse(fx("vtex-busca.json")), store);
    expect(r[0]).toMatchObject({
      externalId: "13773",
      name: "Arroz Camil Parboilizado Tipo 1 5kg",
      brand: "Camil",
      price: 23.69,
      available: true,
      pack: { qty: 5000, unit: "g" },
    });
    expect(r[0].url).toMatch(/^https:\/\/www\.atacadao\.com\.br\/.+\/p$/);
    // Sem estoque na região: aparece como indisponível, sem preço
    expect(r[1]).toMatchObject({ available: false, price: null });
  });
  it("lê o preço da simulação (centavos)", () => {
    expect(parseVtexSimulation(JSON.parse(fx("vtex-simulacao.json")))).toEqual({ price: 23.69, listPrice: 23.69, onSale: false, available: true });
  });
  it.each([
    ["200 g de batata a R$ 9,50 o quilo", { price: 950, listPrice: 950, sellingPrice: 190, unitMultiplier: 0.2 }, 9.5, false],
    ["porção arredondada (150 g de cenoura)", { price: 875, listPrice: 875, sellingPrice: 131, unitMultiplier: 0.15 }, 8.75, false],
    ["vendido por peso com desconto", { price: 1000, listPrice: 1000, sellingPrice: 160, unitMultiplier: 0.2 }, 8, true],
    ["por unidade com desconto", { price: 1000, listPrice: 1000, sellingPrice: 900, unitMultiplier: 1 }, 9, true],
  ])("preço do quilo, não o da porção mínima: %s", (_, item, price, onSale) => {
    expect(parseVtexSimulation({ items: [{ ...item, availability: "available" }] })).toMatchObject({ price, onSale });
  });
  it("busca pelo CEP: pega a região e manda o regionId", async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      if (url.includes("/regions")) return ok(JSON.stringify([{ id: "v2.ABC" }]));
      return ok(fx("vtex-busca.json"));
    };
    const a = vtexAdapter(store);
    const r = await a.search("arroz parboilizado", "18035-000", fetchFn);
    expect(r.length).toBe(3);
    expect(urls[0]).toContain("postalCode=18035000");
    expect(urls[1]).toContain("regionId=v2.ABC");
    await a.search("feijão", "18035000", fetchFn);
    expect(urls.filter((u) => u.includes("/regions")).length).toBe(1); // região fica guardada
  });
  it("preço do produto vinculado: simulação por POST com o CEP", async () => {
    let sent: { method?: string; body?: string } | undefined;
    const fetchFn: FetchLike = async (_url, init) => {
      sent = init;
      return ok(fx("vtex-simulacao.json"));
    };
    const r = await vtexAdapter(store).getPrice({ externalId: "13773", url: null, location: "18035000" }, fetchFn);
    expect(r.price).toBe(23.69);
    expect(sent?.method).toBe("POST");
    expect(JSON.parse(sent!.body!)).toMatchObject({ items: [{ id: "13773", seller: "1" }], postalCode: "18035000" });
  });
  it("monta o link do carrinho com vários itens", () => {
    expect(vtexCartUrl(store, [{ externalId: "13773", quantity: 2 }, { externalId: "555@loja2", quantity: 1.4 }, { externalId: "x; drop", quantity: 1 }])).toBe(
      "https://secure.atacadao.com.br/checkout/cart/add?sku=13773&qty=2&seller=1&sku=555&qty=1&seller=loja2&sc=1",
    );
    expect(vtexCartUrl(store, [])).toBeNull();
    expect(cleanCep("18035-000")).toBe("18035000");
    expect(cleanCep("123")).toBeNull();
    expect(splitRef("1@2")).toEqual({ sku: "1", seller: "2" });
  });
});
