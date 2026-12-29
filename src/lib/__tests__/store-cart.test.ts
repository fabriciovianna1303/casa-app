import { describe, expect, it } from "vitest";
import { cartLines, otherBrand, splitCart, storeReference, storeSpread, storeTotals } from "../store-cart";
import type { GroceryItem, StoreProduct } from "../types";

let n = 0;
const sp = (store_id: string, name: string, last_price: number, brand: string) =>
  ({ id: `p${n++}`, store_id, name, last_price, brand, last_available: true, auto: true, pack_qty: null, pack_unit: null, last_checked_at: null }) as unknown as StoreProduct;
const item = (id: string, name: string, quantity: number | null = 1, unit: string | null = "un") => ({ id, name, quantity, unit, variety: null, preferred_brand: null }) as GroceryItem;

const items = [item("sals", "Salsicha", 2), item("palm", "Palmito"), item("til", "Filé de tilápia"), item("sal", "Sal rosa")];
const products: Record<string, StoreProduct[]> = {
  sals: [sp("confianca", "Salsicha Perdigão 500g", 6.48, "Perdigão"), sp("tauste", "Salsicha Perdigão 500g", 12.87, "Perdigão")],
  palm: [sp("confianca", "Palmito Lapap 270g", 21, "Lapap"), sp("tauste", "Palmito Lapap 270g", 19.39, "Lapap")],
  til: [sp("tauste", "Filé de Tilápia Copacol 800g", 39.9, "Copacol"), sp("atacadao", "Filé de Tilápia Copacol 800g", 37.9, "Copacol")],
};
const lines = cartLines(items, (id) => products[id] ?? []);

describe("mercado de referência", () => {
  it("mostra o preço de lá e quem sai mais barato", () => {
    const r = storeReference(lines[0], "tauste");
    expect(r.offer?.product.last_price).toBe(12.87);
    expect(r).toMatchObject({ cheaper: { storeId: "confianca", pct: 49.7 }, isLowest: false, compared: 2 });
    expect(storeReference(lines[0], "confianca")).toMatchObject({ cheaper: null, isLowest: true });
  });
  it("menor preço compara a mesma quantidade: a granel e por unidade (casos reais)", () => {
    const [alho, laranja] = cartLines([item("a", "Alho", 200, "g"), item("l", "Laranja", 1, "kg")], (id) =>
      id === "a"
        ? [sp("atacadao", "Alho a granel Quilo", 19.9, ""), sp("tauste", "Alho Selecionado Roxito Pacote 200g", 11.98, "Roxito"), sp("tenda", "Alho Select 200g", 9.39, "Select")]
        : [sp("tenda", "Laranja Pera Unidade", 1, ""), sp("tauste", "Laranja 1000g", 2.95, ""), sp("confianca", "Laranja Pera 1kg - Aproximadamente 4 Unidades", 4.98, "")],
    );
    expect(storeReference(alho, null)).toMatchObject({ storeId: "atacadao", isLowest: true, compared: 3 });
    expect(storeReference(laranja, null).storeId).toBe("tauste");
    // Hortifrúti: a marca não conta
    expect(storeReference(alho, "tauste").cheaper).toMatchObject({ storeId: "atacadao", otherBrand: null });
  });
  it("avisa quando o mais barato é de outra marca, também nas trocas", () => {
    const [k] = cartLines([item("k", "Ketchup")], () => [sp("tauste", "Ketchup Hellmann's Tradicional Frasco 380g", 12.75, "Hellmann'S"), sp("tenda", "Ketchup Hellmanns Tradicional 380g", 10.59, "Hellmanns"), sp("atacadao", "Ketchup Bonare Tradicional 360g", 4.79, "Bonare")]);
    expect(storeReference(k, "tauste").cheaper).toMatchObject({ storeId: "atacadao", otherBrand: "Bonare" });
    expect(splitCart([k], { base: "tauste" }).swaps[0]).toMatchObject({ to: "atacadao", otherBrand: "Bonare" });
    expect(splitCart(lines, { base: "tauste" }).swaps.every((s) => s.otherBrand === null)).toBe(true);
    const a = sp("x", "Ketchup Hellmann's 380g", 1, "Hellmann's");
    expect(otherBrand("Ketchup", a, sp("y", "Ketchup Hellmanns 380g", 1, "Hellmanns"))).toBeNull();
    expect(otherBrand("Ketchup", a, sp("y", "Ketchup 380g", 1, ""))).toBeNull();
  });
  it("sem preço lá ou sem outro mercado para comparar, não diz que é o menor", () => {
    expect(storeReference(lines[1], "atacadao")).toEqual({ storeId: "atacadao", offer: null, compared: 0, cheaper: null, isLowest: false });
    expect(storeReference(undefined, "tauste").offer).toBeNull();
    const [only] = cartLines([item("x", "Palmito")], () => [sp("tauste", "Palmito Lapap 270g", 19.39, "Lapap")]);
    expect(storeReference(only, "tauste")).toMatchObject({ isLowest: false, cheaper: null });
  });
  it("embalagem maior mais cara no caixa não vira “mais barato em outro”", () => {
    const [l] = cartLines([item("x", "Palmito", 540, "g")], () => [sp("tauste", "Palmito Lapap 540g", 30, "Lapap"), sp("confianca", "Palmito Lapap 270g", 20, "Lapap")]);
    expect(storeReference(l, "tauste").cheaper).toBeNull();
  });
});

describe("maior diferença entre mercados", () => {
  it("do mais barato ao mais caro, na mesma quantidade", () => {
    expect(storeSpread(lines[0])).toEqual({ diff: 12.78, low: "confianca", high: "tauste", brands: null });
    const [alho] = cartLines([item("a", "Alho", 200, "g")], () => [sp("atacadao", "Alho a granel Quilo", 19.9, ""), sp("tauste", "Alho Selecionado Roxito Pacote 200g", 11.98, "Roxito")]);
    expect(storeSpread(alho)).toMatchObject({ diff: 8, low: "atacadao", high: "tauste" });
  });
  it("diz as duas marcas, e na mesma marca acha o maior par", () => {
    const [k] = cartLines([item("k", "Ketchup")], () => [sp("atacadao", "Ketchup Bonare Tradicional 380g", 4.79, "Bonare"), sp("tenda", "Ketchup Hellmann's Tradicional 380g", 10.59, "Hellmann's"), sp("tauste", "Ketchup Hellmann's Tradicional 380g", 12.75, "Hellmann'S"), sp("paodeacucar", "Ketchup Hellmanns Tradicional 380g", 16.99, "Hellmanns")]);
    expect(storeSpread(k)).toEqual({ diff: 12.2, low: "atacadao", high: "paodeacucar", brands: { low: "Bonare", high: "Hellmanns" } });
    expect(storeSpread(k, true)).toEqual({ diff: 6.4, low: "tenda", high: "paodeacucar", brands: null });
  });
  it("sem marca informada não afirma que é a mesma; em hortifrúti a marca não conta", () => {
    const [k, alho] = cartLines([item("k", "Ketchup"), item("a", "Alho", 200, "g")], (id) =>
      id === "k"
        ? [sp("tenda", "Ketchup Tradicional 380g", 5, ""), sp("tauste", "Ketchup Hellmann's Tradicional 380g", 12.75, "Hellmann's")]
        : [sp("atacadao", "Alho a granel Quilo", 19.9, ""), sp("tauste", "Alho Selecionado Roxito Pacote 200g", 11.98, "Roxito")],
    );
    expect(storeSpread(k)).not.toBeNull();
    expect(storeSpread(k, true)).toBeNull();
    expect(storeSpread(alho, true)).toMatchObject({ diff: 8, brands: null });
  });
  it("precisa de dois mercados e de preços diferentes", () => {
    expect(storeSpread(lines[3])).toBeNull();
    expect(storeSpread(undefined)).toBeNull();
    const [igual] = cartLines([item("x", "Palmito")], () => [sp("tauste", "Palmito Lapap 270g", 19, "Lapap"), sp("confianca", "Palmito Lapap 270g", 19, "Lapap")]);
    expect(storeSpread(igual)).toBeNull();
  });
});

describe("um carrinho por mercado", () => {
  it("sem escolha, tudo começa no mercado que tem mais itens", () => {
    expect(storeTotals(lines)).toEqual([
      { storeId: "tauste", covered: 3, total: 85.03 },
      { storeId: "confianca", covered: 2, total: 33.96 },
      { storeId: "atacadao", covered: 1, total: 37.9 },
    ]);
    const s = splitCart(lines);
    expect(s.base).toBe("tauste");
    expect(s.carts).toHaveLength(1);
    expect([s.total, s.priced, s.versusBase.saved]).toEqual([85.03, 3, 0]);
    expect(s.unpriced).toEqual([{ id: "sal", name: "Sal rosa", elsewhere: [] }]);
  });
  it("cada escolha muda os dois carrinhos, o total e a economia", () => {
    const s = splitCart(lines, { base: "tauste", choices: new Map([["sals", "confianca"]]) });
    expect(s.carts.map((c) => [c.storeId, c.items.length, c.total])).toEqual([["tauste", 3, 59.29], ["confianca", 1, 12.96]]);
    expect(s.total).toBe(72.25);
    expect(s.versusBase).toEqual({ saved: 12.78, compared: 3, onlyElsewhere: 0 });
    expect(s.swaps).toEqual([{ id: "til", name: "Filé de tilápia", from: "tauste", to: "atacadao", saving: 2, otherBrand: null }]);
    expect(s.bestTotal).toBe(70.25);
  });
  it("escolha mais cara é respeitada e aparece como diferença negativa", () => {
    const s = splitCart(lines, { base: "tauste", choices: new Map([["palm", "confianca"]]) });
    expect(s.versusBase.saved).toBe(-1.61);
    expect(s.storeOf.get("palm")).toBe("confianca");
  });
  it("item sem preço na base continua nela e mostra onde tem; comprado fora não vira economia", () => {
    const s = splitCart(lines, { base: "confianca" });
    expect(s.unpriced.map((u) => [u.id, u.elsewhere])).toEqual([["til", ["tauste", "atacadao"]], ["sal", []]]);
    const t = splitCart(lines, { base: "confianca", choices: new Map([["til", "atacadao"]]) });
    expect(t.versusBase).toEqual({ saved: 0, compared: 2, onlyElsewhere: 1 });
  });
  it("embalagem menor custa menos, mas não é sugerida como economia", () => {
    const l = cartLines([item("m", "Molho de tomate")], () => [sp("a", "Molho de Tomate Heinz 340g", 4, "Heinz"), sp("b", "Molho de Tomate Heinz 200g", 3, "Heinz")]);
    expect(l[0].offers.size).toBe(2);
    expect(splitCart(l, { base: "a" }).swaps).toEqual([]);
  });
  it("lista vazia ou sem preços não quebra", () => {
    expect(splitCart([]).total).toBe(0);
    expect(splitCart(cartLines([item("x", "Xis")], () => [])).base).toBeNull();
  });
});
