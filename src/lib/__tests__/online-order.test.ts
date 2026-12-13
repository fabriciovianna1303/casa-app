import { describe, expect, it } from "vitest";
import { cartQuantity, orderFor } from "../online-order";
import type { GroceryItem, StoreProduct } from "../types";

const item = (id: string, extra: Partial<GroceryItem> = {}) => ({ id, name: id, quantity: null, unit: null, on_list: true, checked: false, ...extra }) as GroceryItem;
const sp = (store: string, ext: string, price: number | null, available = true) =>
  ({ store_id: store, external_id: ext, last_price: price, last_available: available, name: ext }) as StoreProduct;

describe("compra online", () => {
  it("quantidade do carrinho: unidades contam, peso é o tamanho da embalagem", () => {
    expect(cartQuantity({ quantity: 3, unit: "un" })).toBe(3);
    expect(cartQuantity({ quantity: 2, unit: null })).toBe(2);
    expect(cartQuantity({ quantity: 5, unit: "kg" })).toBe(1);
    expect(cartQuantity({ quantity: null, unit: null })).toBe(1);
    expect(cartQuantity({ quantity: 500, unit: "un" })).toBe(99);
  });
  it("monta a lista da loja e separa o que não tem produto lá", () => {
    const items = [item("arroz", { quantity: 2, unit: "un" }), item("leite"), item("cafe", { checked: true }), item("sal", { on_list: false })];
    const prods: Record<string, StoreProduct[]> = {
      arroz: [sp("atacadao", "13773", 23.69), sp("atacadao", "999", 21, false), sp("tauste", "t1", 30)],
      leite: [sp("tauste", "t2", 5)],
      cafe: [sp("atacadao", "1", 18)],
    };
    const r = orderFor(items, (id) => prods[id] ?? [], "atacadao");
    expect(r.lines.map((l) => [l.item.id, l.product.external_id, l.quantity])).toEqual([["arroz", "13773", 2]]);
    expect(r.missing.map((i) => i.id)).toEqual(["leite"]);
    expect(r.total).toBe(47.38);
  });
});
