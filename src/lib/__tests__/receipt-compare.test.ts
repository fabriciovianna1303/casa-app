import { describe, expect, it } from "vitest";
import { changeLabel, compareReceipt, type ComparePurchase, type Quote } from "../receipt-compare";

const p = (id: string, price: number, quantity = 1, unit = "un"): ComparePurchase => ({
  id, item_name: id, receipt_name: null, brand: null, variety: null, pack_qty: null, pack_unit: null, price_paid: price, quantity, unit,
});
const q = (purchase_id: string, store_id: string, price: number | null): Quote => ({
  purchase_id, store_id, price, name: null, brand: null, list_price: price, on_sale: false, url: null, basis: "same", note: null, checked_at: "2026-12-13T12:00:00Z",
});

describe("comparativo da compra", () => {
  const purchases = [p("arroz", 28.9), p("detergente", 2.79, 3), p("banana", 6.98, 1.235, "kg"), p("sacola", 0.1)];
  const quotes = [
    q("arroz", "tauste", 30.5), q("arroz", "confianca", 27.9),
    q("detergente", "tauste", 2.99), q("detergente", "confianca", null),
    q("banana", "confianca", 7.49),
    q("sacola", "tauste", null), q("sacola", "confianca", null),
  ];
  const c = compareReceipt(purchases, quotes, "tauste");

  it("mais barato hoje por item e variação", () => {
    expect(c.items[0].cheapest?.store_id).toBe("confianca");
    expect(c.items[0].change).toBeCloseTo(-0.035, 3);
    expect(c.items[1].sameStore?.price).toBe(2.99);
    expect(c.items[1].paidTotal).toBe(8.37);
    expect(c.items[3]).toMatchObject({ cheapest: null, checked: true });
  });

  it("totais dos itens achados (mesmo conjunto pago × hoje)", () => {
    expect(c.found).toBe(3);
    expect(c.paidFound).toBe(Math.round((28.9 + 8.37 + 6.98 * 1.235) * 100) / 100);
    expect(c.cheapestToday).toBe(Math.round((27.9 + 2.99 * 3 + 7.49 * 1.235) * 100) / 100);
    expect(c.sameStore).toEqual({ found: 2, paid: 37.27, today: 39.47 });
    // Mesmo número de itens achados: a loja mais barata hoje vem primeiro
    expect(c.byStore.map((s) => [s.store_id, s.found, s.today])).toEqual([["confianca", 2, 37.15], ["tauste", 2, 39.47]]);
  });

  it("taxa e item sem marca/tamanho ficam marcados", () => {
    const x = compareReceipt([p("Taxa de entrega", 18.9), p("Pão de forma", 8.48), p("Banana", 9.95, 0.9, "kg")], [], null);
    expect(x.items.map((i) => [i.fee, i.missing, i.byWeight])).toEqual([[true, null, false], [false, "brand_size", false], [false, null, true]]);
  });

  it("rótulo da variação", () => {
    expect(changeLabel(0.123)).toBe("+12%");
    expect(changeLabel(-0.05)).toBe("−5%");
    expect(changeLabel(0.001)).toBe("igual");
    expect(changeLabel(null)).toBe("");
  });
});
