import { describe, expect, it } from "vitest";
import { amountIn, recipeCost } from "../recipes/cost";
import type { StoreProduct } from "../types";

const sp = (price: number, name: string, store = "t", extra: Partial<StoreProduct> = {}) =>
  ({ store_id: store, last_price: price, name, pack_qty: null, pack_unit: null, last_available: true, ...extra }) as StoreProduct;

const catalog = [
  { id: "arroz", name: "Arroz" },
  { id: "ovos", name: "Ovos" },
  { id: "leite", name: "Leite" },
  { id: "sal", name: "Sal" },
];
const products: Record<string, StoreProduct[]> = {
  arroz: [sp(30, "Arroz Camil 5kg")],
  ovos: [sp(12, "Ovos brancos 12 unidades")],
  leite: [sp(5, "Leite integral 1L")],
  sal: [],
};

describe("custo da receita", () => {
  it("converte medidas para g, ml e unidades", () => {
    expect(amountIn(200, "g")).toEqual({ qty: 200, unit: "g" });
    expect(amountIn(1.5, "kg")).toEqual({ qty: 1500, unit: "g" });
    expect(amountIn(500, "ml")).toEqual({ qty: 500, unit: "ml" });
    expect(amountIn(3, null)).toEqual({ qty: 3, unit: "un" });
    expect(amountIn(1, "dz")).toEqual({ qty: 12, unit: "un" });
    expect(amountIn(2, "xícara")).toBeNull();
  });
  it("calcula a parte da embalagem que a receita usa", () => {
    const r = recipeCost(
      [
        { id: "1", item: "arroz", scaled: 500, unit: "g" }, // 500 g de 5 kg a R$ 30 = R$ 3
        { id: "2", item: "ovos", scaled: 3, unit: null }, // 3 de 12 a R$ 12 = R$ 3
        { id: "3", item: "leite", scaled: 200, unit: "ml" }, // 200 de 1000 a R$ 5 = R$ 1
      ],
      catalog,
      (id) => products[id] ?? [],
    );
    expect(r.lines.map((x) => x.used)).toEqual([3, 3, 1]);
    expect(r.total).toBe(7);
    expect(r.priced).toBe(3);
    expect(r.lines[0].pack).toBe(30);
  });
  it("explica o que ficou de fora", () => {
    const r = recipeCost(
      [
        { id: "1", item: "sal", scaled: 1, unit: "colher de chá" }, // item sem preço
        { id: "2", item: "farinha de trigo", scaled: 200, unit: "g" }, // sem produto
        { id: "3", item: "arroz", scaled: 2, unit: "copo" }, // sem conversão: o tamanho varia
        { id: "4", item: "pimenta", scaled: null, unit: null }, // a gosto
      ],
      catalog,
      (id) => products[id] ?? [],
    );
    expect(r.lines.map((x) => x.reason)).toEqual(["sem-produto", "sem-produto", "sem-conversao", "a-gosto"]);
    expect(r.total).toBe(0);
    expect(r.countable).toBe(3);
    expect(r.lines[2].pack).toBe(30);
  });
});
