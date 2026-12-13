import { describe, expect, it } from "vitest";
import { canCompare, missingForCompare, pickSame, soldByKg, soldByUnit, unitWeightG } from "../compare.ts";
import type { Candidate } from "../types.ts";
import { parsePack } from "../units.ts";

const c = (name: string, price: number | null, brand: string | null = null, available = true): Candidate => ({
  externalId: name, name, brand, url: null, imageUrl: null, price, listPrice: price, onSale: false, available, pack: parsePack(name),
});

describe("como a loja vende", () => {
  it("por kg ou por unidade", () => {
    expect(soldByKg("Banana Prata Quilo")).toBe(true);
    expect(soldByKg("Lombo Suíno Aurora Congelado Preço por quilo na peça")).toBe(true);
    expect(soldByKg("Banana Prata 1kg - Aproximadamente 8 Unidades")).toBe(false);
    expect(soldByUnit("Banana Prata Unidade")).toBe(true);
    expect(soldByUnit("Papel Higiênico 12 unidades")).toBe(false);
    expect(unitWeightG("Banana prata")).toBe(125);
    expect(unitWeightG("Arroz")).toBeNull();
  });
});

describe("comparativo: o mesmo produto hoje", () => {
  it("a granel: preço do kg da loja, do pacote convertido ou estimado pela unidade", () => {
    const banana = [c("Banana Prata Quilo", 9.9, "Atacadão"), c("Banana Prata Unidade", 1.48, "FLV"), c("Banana Prata 1kg - Aproximadamente 8 Unidades", 9.95)];
    const r = pickSame(banana, { product: "Banana prata", byWeight: true });
    expect(r).toMatchObject({ price: 9.9, basis: "per_kg" });
    // Só por unidade: estima pelo peso médio (1,48 / 125 g = 11,84/kg), nunca 1,48 como se fosse o kg
    const unit = pickSame([c("Banana Prata Unidade", 1.48, "FLV")], { product: "Banana prata", byWeight: true });
    expect(unit).toMatchObject({ price: 11.84, basis: "estimated" });
  });

  it("salsicha a granel da mesma marca: pacote vira preço do kg; outra marca e sal grosso ficam de fora", () => {
    const list = [
      c("Sal grosso Marfim 1kg para temperar preparos", 2.09, "Marfim"),
      c("Salsicha Hot Dog Seara 500g", 6.99, "Seara"),
      c("Salsicha Hot Dog Perdigão 500g", 7.49, "Perdigão"),
      c("Salsicha Hot Dog Perdigão kg", 13.9, "Perdigão"),
    ];
    expect(pickSame(list, { product: "Salsicha", brand: "Perdigão", byWeight: true })).toMatchObject({ price: 13.9, basis: "per_kg" });
    expect(pickSame(list.slice(0, 3), { product: "Salsicha", brand: "Perdigão", byWeight: true })).toMatchObject({ price: 14.98, basis: "converted", note: "convertido do pacote de 500 g" });
  });

  it("embalado: mesma marca e tamanho; sem o tamanho, outro tamanho da marca convertido", () => {
    const list = [c("Sabonete Líquido Dove Original 250ml", 11.9, "Dove"), c("Sabonete Líquido Dove Refil 500ml", 19.9, "Dove"), c("Sabonete Líquido Lux 250ml", 6.5, "Lux")];
    expect(pickSame(list, { product: "Sabonete líquido", brand: "Dove", pack: { qty: 250, unit: "ml" } })).toMatchObject({ price: 11.9, basis: "same" });
    expect(pickSame(list.slice(1), { product: "Sabonete líquido", brand: "Dove", pack: { qty: 250, unit: "ml" } })).toMatchObject({ price: 9.95, basis: "converted", note: "convertido de 500 ml" });
  });

  it("sem marca ou sem tamanho não compara (pede para completar)", () => {
    expect(missingForCompare({ product: "Pão de forma" })).toBe("brand_size");
    expect(missingForCompare({ product: "Salgadinho", brand: "Elma Chips" })).toBe("size");
    expect(missingForCompare({ product: "Banana", byWeight: true })).toBeNull();
    expect(canCompare({ product: "Taxa de entrega", byWeight: false, brand: "x", pack: { qty: 1, unit: "un" } })).toBe(false);
    expect(pickSame([c("Pão de Forma Visconti 400g", 3.99, "Visconti")], { product: "Pão de forma" })).toBeNull();
  });
});
