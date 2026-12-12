import { describe, expect, it } from "vitest";
import { cartTotals, estimateAt } from "../shopping";
import type { GroceryItem, StoreProduct } from "../types";

const sp = (store: string, price: number, name: string) => ({ store_id: store, last_price: price, name, pack_qty: null, pack_unit: null, last_available: true }) as StoreProduct;
const item = (id: string, extra: Partial<GroceryItem> = {}) => ({ id, name: id, quantity: null, unit: null, on_list: true, checked: false, ...extra }) as GroceryItem;

const info: Record<string, { products: StoreProduct[]; paid: { price: number } | null }> = {
  arroz: { products: [sp("t", 30, "Arroz 5kg"), sp("c", 27, "Arroz 5kg")], paid: null },
  leite: { products: [sp("t", 5, "Leite 1L")], paid: null },
  cafe: { products: [], paid: { price: 18 } },
};

describe("modo mercado", () => {
  it("preço do item no menor preço ou só na loja escolhida", () => {
    expect(estimateAt(item("arroz"), info.arroz, null)?.total).toBe(27);
    expect(estimateAt(item("arroz"), info.arroz, "t")?.total).toBe(30);
    expect(estimateAt(item("leite"), info.leite, "c")).toBeNull(); // a loja não tem: não inventa preço
  });
  it("sem loja escolhida, cai no último preço pago; com loja, não", () => {
    expect(estimateAt(item("cafe"), info.cafe, null)).toMatchObject({ total: 18, source: "pago" });
    expect(estimateAt(item("cafe"), info.cafe, "t")).toBeNull();
  });
  it("soma o que está no carrinho e o que falta", () => {
    const items = [item("arroz", { checked: true }), item("leite"), item("cafe"), item("agua", { on_list: false })];
    expect(cartTotals(items, (id) => info[id], null)).toEqual({ inCart: 27, left: 23, unpriced: 0 });
    expect(cartTotals(items, (id) => info[id], "t")).toEqual({ inCart: 30, left: 5, unpriced: 1 });
  });
});
