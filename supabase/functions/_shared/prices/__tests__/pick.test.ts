import { describe, expect, it } from "vitest";
import { brandAndSize, matchesQuery, searchTerms, wantedPack } from "../pick.ts";

describe("o produto é do item", () => {
  it("o produto precisa ser do item procurado", () => {
    expect(matchesQuery("Leite Integral Italac 1L", "leite")).toBe(true);
    expect(matchesQuery("Leite Condensado Moça 395g", "leite integral")).toBe(false);
    expect(matchesQuery("Doce de Leite Aviação 400g", "leite")).toBe(false);
    expect(matchesQuery("Biscoito de Arroz Camil", "arroz")).toBe(false);
    expect(matchesQuery("Bananas Prata kg", "banana")).toBe(true);
    expect(matchesQuery("Feijão Carioca Kicaldo 1kg", "feijao")).toBe(true);
    expect(matchesQuery("Kit Sabonete Dove 6 un", "sabonete")).toBe(true);
  });

  it("tamanho pedido na lista e rótulo de marca e tamanho", () => {
    expect(wantedPack(2, "un")).toBeNull();
    expect(wantedPack(500, "g")).toEqual({ qty: 500, unit: "g" });
    expect(brandAndSize("Camil", { qty: 5000, unit: "g" })).toBe("Camil · 5 kg");
    expect(brandAndSize(null, { qty: 395, unit: "g" })).toBe("395 g");
    expect(brandAndSize("Ypê", { qty: 500, unit: "ml" })).toBe("Ypê · 500 ml");
  });
});

describe("busca com marca e tipo", () => {
  it("junta nome, tipo e marca sem repetir palavras", () => {
    expect(searchTerms("Arroz", "parboilizado")).toBe("Arroz parboilizado");
    expect(searchTerms("Arroz parboilizado", "Parboilizado")).toBe("Arroz parboilizado");
    expect(searchTerms("Lustra-móveis", null)).toBe("Lustra-móveis");
    expect(searchTerms("Lustra-móveis lavanda", "Poliflor")).toBe("Lustra-móveis lavanda Poliflor");
  });
  it("o tipo vira exigência: só entram produtos daquele tipo", () => {
    const q = searchTerms("Arroz", "parboilizado");
    expect(matchesQuery("Arroz Parboilizado Camil 5kg", q)).toBe(true);
    expect(matchesQuery("Arroz Branco Camil Tipo 1 5kg", q)).toBe(false);
  });
});

describe("nome do produto não aceita palavra curta de outro produto", () => {
  it("sal grosso não é salsicha nem salgadinho", () => {
    expect(matchesQuery("Sal grosso Marfim 1kg para temperar preparos", "Salsicha")).toBe(false);
    expect(matchesQuery("Sal grosso Marfim 1kg", "Salgadinho")).toBe(false);
    expect(matchesQuery("Salsicha Hot Dog Perdigão kg", "Salsicha")).toBe(true);
    expect(matchesQuery("Refrig Coca Cola 2L", "Refrigerante")).toBe(true);
  });
});

describe("nome fora de ordem", () => {
  it.each([
    ["Carne Moída Patinho Bovino Resfriado 500g", "Patinho", null],
    ["Carne Moída Patinho Bovino Resfriado 500g", "Patinho moído", null],
    ["Nestlé Aveia em Flocos Finos 170g", "Aveia", "Nestlé"],
    ["Biscoito Maizena Bauducco 170g", "Biscoito Maisena", "Bauducco"],
  ])("%s é %s", (name, query, brand) => expect(matchesQuery(name, query, brand)).toBe(true));
  it.each([
    ["Macarrão Clean Foods Fit com Patinho Moído 225g", "Patinho", "Clean Foods"],
    ["Biscoito Nestlé de Aveia 170g", "Aveia", "Nestlé"],
    ["Coca Cola 2L", "Coco", "Coca Cola"],
  ])("%s não é %s", (name, query, brand) => expect(matchesQuery(name, query, brand)).toBe(false));
});
