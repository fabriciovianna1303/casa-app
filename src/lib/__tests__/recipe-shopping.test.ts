import { describe, expect, it } from "vitest";
import { itemKey, shopMessage, toShopItems } from "../recipes/shopping";

describe("ingredientes para a lista", () => {
  it("leva a quantidade que se compra e usa o nome do catálogo", () => {
    expect(toShopItems([
      { item: "ovo", scaled: 3, unit: null },
      { item: "farinha de trigo", scaled: 2, unit: "xícara" },
      { item: "batatas", scaled: 1.5, unit: "kg" },
      { item: "leite", scaled: 1, unit: "l" },
      { item: "sal", scaled: null, unit: null },
    ], ["Ovos", "Batata"])).toEqual([
      { name: "Ovos", quantity: 3, unit: "un" },
      { name: "Farinha de trigo", quantity: null, unit: null },
      { name: "Batata", quantity: 1.5, unit: "kg" },
      { name: "Leite", quantity: 1, unit: "L" },
      { name: "Sal", quantity: null, unit: null },
    ]);
  });
  it("repetidos na mesma receita ficam com um nome só", () => {
    expect(toShopItems([{ item: "ovos", scaled: 2, unit: "un" }, { item: "ovo", scaled: 1, unit: null }], []).map((x) => x.name)).toEqual(["Ovos", "Ovos"]);
  });
  it("junta plurais sem misturar itens diferentes", () => {
    for (const [a, b] of [["Limões", "limão"], ["pães", "pão"], ["amendoins", "amendoim"], ["colheres", "colher"], ["Vegetais", "vegetal"], ["ovos", "ovo"]]) expect(itemKey(a)).toBe(itemKey(b));
    expect(itemKey("leite")).not.toBe(itemKey("leite condensado"));
    expect(itemKey("arroz")).not.toBe(itemKey("arroz integral"));
  });
  it("explica o que somou e o que ficou em outra unidade", () => {
    expect(shopMessage([{ name: "Ovos", status: "summed" }, { name: "Queijo", status: "kept" }, { name: "Sal", status: "added" }], "Lista atual"))
      .toBe("3 ingredientes foram para “Lista atual”. 1 somou com o que já estava lá. Confira a quantidade de Queijo: já estava na lista em outra unidade.");
  });
});
