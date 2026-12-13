import { describe, expect, it } from "vitest";
import { filterCatalog, listTotal, qtyStep, startQty, stepQty } from "../catalog";
import type { StoreProduct } from "../types";

describe("tela Produtos do Mercado", () => {
  it("passo da quantidade conforme a unidade", () => {
    expect([qtyStep(null), qtyStep("un"), qtyStep("kg"), qtyStep("L"), qtyStep("g"), qtyStep("pct")]).toEqual([1, 1, 0.5, 0.5, 100, 1]);
    expect(stepQty(1, null, 1)).toBe(2);
    expect(stepQty(1, null, -1)).toBe(0); // tira da lista
    expect(stepQty(1, "kg", -1)).toBe(0.5);
    expect(stepQty(500, "g", 1)).toBe(600);
  });
  it("quantidade inicial é a de sempre do item", () => {
    expect(startQty({ quantity: 5, unit: "kg" })).toEqual({ quantity: 5, unit: "kg" });
    expect(startQty({ quantity: null, unit: null })).toEqual({ quantity: 1, unit: null });
  });
  it("busca por nome, marca ou tipo, sem acento, e por setor", () => {
    const items = [
      { name: "Arroz", section_id: "a", preferred_brand: "Camil", variety: "parboilizado" },
      { name: "Feijão", section_id: "a", preferred_brand: null, variety: "carioca" },
      { name: "Sabão", section_id: "b", preferred_brand: "Omo", variety: null },
    ];
    expect(filterCatalog(items, "feijao", null).map((i) => i.name)).toEqual(["Feijão"]);
    expect(filterCatalog(items, "camil", null).map((i) => i.name)).toEqual(["Arroz"]);
    expect(filterCatalog(items, "", "b").map((i) => i.name)).toEqual(["Sabão"]);
  });
  it("total da lista com o menor preço e os itens sem preço à parte", () => {
    const sp = (price: number, name: string) => ({ last_price: price, name, pack_qty: null, pack_unit: null }) as StoreProduct;
    const prices: Record<string, { best: StoreProduct | null; paid: null }> = { arroz: { best: sp(23.69, "Arroz 5kg"), paid: null }, leite: { best: sp(4.79, "Leite 1L"), paid: null } };
    const r = listTotal(
      [
        { item_id: "arroz", quantity: 5, unit: "kg" },
        { item_id: "leite", quantity: 12, unit: null },
        { item_id: "sal", quantity: 1, unit: null },
      ],
      (id) => prices[id],
    );
    expect(r).toEqual({ total: 81.17, priced: 2, missing: 1 });
  });
});
