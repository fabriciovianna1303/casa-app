import { describe, expect, it } from "vitest";
import { basketLines, basketWithout, compareBasket, type BasketLine } from "../market-compare";
import type { StoreProduct } from "../types";

/** Linha com o custo em cada mercado; "~" no custo marca similar. */
const line = (id: string, costs: Record<string, number | string>): BasketLine => ({
  id, name: id,
  offers: new Map(Object.entries(costs).map(([s, v]) => [s, { cost: Number(String(v).replace("~", "")), differences: String(v).startsWith("~") ? ["outra marca"] : [] }])),
});

describe("mesma cesta em todos os mercados", () => {
  it("soma só os itens que todos têm, e não a mesma quantidade de itens", () => {
    // Os dois têm 3 itens, mas só 2 em comum: somar 3 contra 3 daria o vencedor errado
    const b = compareBasket([line("arroz", { a: 20, b: 22 }), line("café", { a: 10, b: 11 }), line("picanha", { a: 90 }), line("sal", { b: 2 })]);
    expect(b.stores.map((s) => [s.storeId, s.total, s.covered])).toEqual([["a", 30, 3], ["b", 33, 3]]);
    expect(b.winner).toBe("a");
    expect(b.left.map((l) => [l.line.id, l.missingIn])).toEqual([["picanha", ["b"]], ["sal", ["a"]]]);
  });
  it("50 de 100 itens: compara os 50", () => {
    const all = Array.from({ length: 100 }, (_, i) => line(`i${i}`, i < 50 ? { a: 1, b: 2 } : {}));
    const b = compareBasket(all);
    expect([b.lines.length, b.left.length]).toEqual([50, 50]);
  });
  it("mercado com menos da metade dos itens do mais completo fica fora, a não ser que a pessoa inclua", () => {
    const all = Array.from({ length: 10 }, (_, i) => line(`i${i}`, { a: 5, b: 6, ...(i < 4 ? { c: 1 } : {}) }));
    const b = compareBasket(all);
    expect(b.out).toEqual([{ storeId: "c", covered: 4, reason: "few" }]);
    expect(b.lines).toHaveLength(10);
    const forced = compareBasket(all, { choice: { c: true } });
    expect(forced.lines).toHaveLength(4);
    expect(forced.winner).toBe("c");
    expect(basketWithout(all, "c", { choice: { c: true } })).toBe(10);
    // Exatamente a metade ainda entra
    expect(compareBasket(Array.from({ length: 10 }, (_, i) => line(`i${i}`, { a: 5, ...(i < 5 ? { c: 1 } : {}) }))).out).toEqual([]);
  });
  it("a pessoa pode tirar um mercado; a régua passa a ser o mais completo dos que ficaram", () => {
    const all = Array.from({ length: 10 }, (_, i) => line(`i${i}`, { a: 5, ...(i < 4 ? { b: 1, c: 2 } : {}) }));
    const b = compareBasket(all, { choice: { a: false } });
    expect(b.out).toEqual([{ storeId: "a", covered: 10, reason: "chosen" }]);
    expect(b.stores.map((s) => s.storeId)).toEqual(["b", "c"]);
  });
  it("conta os similares e pode comparar só os idênticos", () => {
    const all = [line("x", { a: 10, b: "~5" }), line("y", { a: 3, b: 4 })];
    const b = compareBasket(all);
    expect(b.stores.find((s) => s.storeId === "b")).toMatchObject({ total: 9, similar: 1 });
    expect([b.winner, b.identical]).toEqual(["b", 1]);
    const strict = compareBasket(all, { onlyIdentical: true });
    expect([strict.lines.length, strict.winner]).toEqual([1, "a"]);
  });
  it("empate, um mercado só e lista vazia não têm vencedor", () => {
    expect(compareBasket([line("x", { a: 100, b: 100.5 })]).winner).toBeNull();
    expect(compareBasket([line("x", { a: 100 })]).winner).toBeNull();
    expect(compareBasket([])).toMatchObject({ stores: [], lines: [], winner: null });
  });
});

const sp = (store_id: string, name: string, last_price: number | null, extra: Partial<StoreProduct> = {}) =>
  ({ store_id, name, last_price, brand: null, pack_qty: null, pack_unit: null, last_available: true, auto: true, ...extra }) as StoreProduct;
const item = (name: string, quantity: number | null = null, unit: string | null = null) => ({ id: name, name, quantity, unit, variety: null, preferred_brand: null });
const costs = (i: ReturnType<typeof item>, products: StoreProduct[]) => Object.fromEntries([...basketLines([i], () => products)[0].offers].map(([s, o]) => [s, o.cost]));

describe("da lista para a cesta", () => {
  it("o tipo do item libera a palavra dele, e produto trocado sai da conta", () => {
    const products = [sp("a", "Batata Doce 1kg", 6), sp("b", "Batata Doce Rosada 1kg", 5)];
    expect(Object.keys(costs({ ...item("Batata"), variety: "doce" } as never, products))).toEqual(["a", "b"]);
    expect(Object.keys(costs(item("Batata"), [sp("a", "Batata Asterix 1kg", 9), sp("b", "Batata Yacon 500g", 9)]))).toEqual(["a"]);
  });
  it("tamanhos diferentes viram a mesma quantidade", () => {
    const products = [sp("a", "Extrato de Tomate Elefante 300g", 6, { brand: "Elefante" }), sp("b", "Extrato de Tomate Elefante 200g", 5, { brand: "Elefante" })];
    const [l] = basketLines([item("Extrato de tomate", 2, "un")], () => products);
    const base = l.base!.includes("300g") ? 300 : 200;
    expect(l.offers.get("a")!.cost).toBeCloseTo((6 / 300) * base * 2, 2);
    expect(l.offers.get("b")!.cost).toBeCloseTo((5 / 200) * base * 2, 2);
    expect(l.offers.get("a")!.unit).toEqual({ value: 20, per: "kg" });
  });
  it("a granel: 200 g custam 200 g, venha do quilo ou do pacote", () => {
    expect(costs(item("Alho", 200, "g"), [sp("a", "Alho a granel Quilo", 18.9), sp("b", "Alho Premium 200g", 11.98)])).toEqual({ a: 3.78, b: 11.98 });
  });
  it("item ausente, sem preço, esgotado ou incompatível não conta para o mercado", () => {
    const products = [
      sp("a", "Batata Asterix 1kg", 9), sp("b", "Batata Doce Rosada 1kg", 4), sp("c", "Batata Asterix 1kg", null), sp("d", "Batata Asterix 1kg", 8, { last_available: false }),
    ];
    expect(costs(item("Batata"), products)).toEqual({ a: 9 });
  });
});
