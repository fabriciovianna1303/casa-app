import { describe, expect, it } from "vitest";
import { estimateItem, packsNeeded, projectList } from "../projection";
import type { StoreProduct } from "../types";

const sp = (price: number, name: string, extra: Partial<StoreProduct> = {}) => ({ last_price: price, name, pack_qty: null, pack_unit: null, ...extra }) as StoreProduct;

describe("total previsto da lista", () => {
  it("conta embalagens pelo tamanho", () => {
    expect(packsNeeded(5, "kg", { qty: 5000, unit: "g" })).toBe(1);
    expect(packsNeeded(6, "L", { qty: 1000, unit: "ml" })).toBe(6);
    expect(packsNeeded(2, "kg", { qty: 1000, unit: "g" })).toBe(2);
    expect(packsNeeded(1.5, "kg", { qty: 1000, unit: "g" })).toBe(2);
    expect(packsNeeded(3, "un", null)).toBe(3);
    expect(packsNeeded(500, "g", null)).toBe(1);
    expect(packsNeeded(null, null, null)).toBe(1);
  });
  it("usa o preço atual da loja e, sem ele, o último pago", () => {
    expect(estimateItem({ quantity: 6, unit: "L" }, sp(4.79, "Leite Jussara 1 Litro"), null)).toMatchObject({ total: 28.74, packs: 6, source: "loja" });
    expect(estimateItem({ quantity: 2, unit: "un" }, null, { price: 3.5 })).toMatchObject({ total: 7, source: "pago" });
    expect(estimateItem({ quantity: 1, unit: "kg" }, null, null)).toBeNull();
  });
  it("soma a lista e separa o que está sem preço", () => {
    const items = [
      { id: "a", quantity: 5, unit: "kg" },
      { id: "b", quantity: 2, unit: "un" },
      { id: "c", quantity: null, unit: null },
    ];
    const r = projectList(items, (i) =>
      i.id === "a" ? { best: sp(27.9, "Arroz Camil 5kg"), paid: null } : i.id === "b" ? { best: null, paid: { price: 4 } } : undefined,
    );
    expect(r).toMatchObject({ total: 35.9, priced: 2, fromStores: 1 });
    expect(r.missing.map((m) => m.id)).toEqual(["c"]);
  });
});
