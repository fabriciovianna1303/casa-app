import { describe, expect, it } from "vitest";
import { estimateItem, packsNeeded, projectByStore, projectList } from "../projection";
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

describe("total da lista por loja", () => {
  const at = (store: string, price: number, name: string) => sp(price, name, { store_id: store, last_available: true });
  const items = [
    { id: "a", quantity: 5, unit: "kg" },
    { id: "b", quantity: 2, unit: "un" },
  ];
  const products: Record<string, StoreProduct[]> = {
    a: [at("tauste", 27.9, "Arroz Camil 5kg"), at("confianca", 25.5, "Arroz Camil 5kg")],
    b: [at("tauste", 4, "Leite 1L"), at("tauste", 3.5, "Leite 1L Outra"), at("confianca", 4.2, "Leite 1L")],
  };
  it("soma cada loja com o menor preço do item nela", () => {
    const r = projectByStore(items, (i) => products[i.id]);
    expect(r.find((x) => x.storeId === "tauste")).toMatchObject({ total: 34.9, covered: 2, missing: 0 });
    expect(r.find((x) => x.storeId === "confianca")).toMatchObject({ total: 33.9, covered: 2, missing: 0 });
    expect(r[0].storeId).toBe("confianca");
  });
  it("loja que não tem um item fica com a falta marcada e vai para o fim", () => {
    const r = projectByStore(items, (i) => (i.id === "b" ? products.b.filter((p) => p.store_id === "tauste") : products[i.id]));
    expect(r[0].storeId).toBe("tauste");
    expect(r[1]).toMatchObject({ storeId: "confianca", covered: 1, missing: 1 });
  });
});
