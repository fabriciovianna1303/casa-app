import { describe, expect, it } from "vitest";
import { estimateItem, packsNeeded, planSplit, projectList } from "../projection";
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

describe("onde comprar", () => {
  const li = (id: string, costs: Record<string, number> = {}) => ({ id, name: id, offers: new Map(Object.entries(costs).map(([s, cost]) => [s, { cost, differences: [] }])) });
  it("fica em uma loja quando dividir não compensa", () => {
    const r = planSplit([li("a", { t: 20, c: 19.5 }), li("b", { t: 10, c: 12 })])!;
    expect(r.stops).toHaveLength(1);
    expect(r.stops[0].storeId).toBe("t");
    expect(r.savings).toBe(0);
  });
  it("divide em duas lojas quando a economia compensa", () => {
    const r = planSplit([li("a", { t: 50, c: 30 }), li("b", { t: 20, c: 40 })])!;
    expect(r.stops.map((s) => s.storeId).sort()).toEqual(["c", "t"]);
    expect(r.total).toBe(50);
    expect(r.single).toEqual({ storeId: "c", total: 70 });
    expect(r.savings).toBe(20);
  });
  it("item que só uma loja tem obriga a loja e itens sem preço ficam de fora", () => {
    const r = planSplit([li("a", { t: 10 }), li("b", { t: 5, c: 4.9 }), li("c")])!;
    expect(r.stops).toHaveLength(1);
    expect(r.stops[0]).toMatchObject({ storeId: "t", total: 15 });
    expect(r.unpriced).toBe(1);
  });
  it("sem nenhum preço, não há plano", () => {
    expect(planSplit([li("a")])).toBeNull();
  });
});
