import { describe, expect, it } from "vitest";
import { differsText, marketOptions, optionQueries, type Prefs } from "./market-options";
import type { PriceCandidate } from "./types";

const c = (name: string, brand: string, price: number, g: number, available = true): PriceCandidate => ({ externalId: name, name, brand, url: null, imageUrl: null, price, listPrice: null, onSale: false, available, pack: { qty: g, unit: "g" } });
const none: Prefs = { variety: null, brand: null, pack: null };
const names = (l: { c: PriceCandidate }[]) => l.map((o) => o.c.name);

// Resultados reais do Confiança em 29/12/2026
const PATINHO = [
  c("Patinho Bovino Bife Resfriado Bandeja 500g", "Confy", 27.95, 500),
  c("Carne Moída Patinho Bovino Resfriado Bandeja 500g", "Confy", 27.95, 500),
  c("Patinho Bovino Strogonoff Bandeja 500g", "Confy", 28.95, 500),
  c("Patinho Angus Bife Bandeja 500g", "Confy", 33.4, 500, false),
  c("Patinho Desfiado Clean Foods Fit com Purê 225g", "Clean Foods", 29.9, 225),
  c("Macarrão Clean Foods Fit com Patinho Moído 225g", "Clean Foods", 28.9, 225),
];
const AVEIA = [
  c("Aveia em Flocos Yoki 170g", "Yoki", 3.69, 170),
  c("Aveia em Flocos 400g", "Confy", 7.95, 400),
  c("Aveia em Flocos Finos Natural Life 500g", "Natural Life", 10.3, 500),
  c("Aveia em Flocos Finos Quaker Caixa 450g", "Quaker", 13.85, 450, false),
  c("Nestlé Aveia em Flocos Finos 170g", "Nestlé", 3.98, 170),
];

describe("opções do mercado", () => {
  it("Patinho traz todos os cortes; prato pronto fica à parte e o esgotado no fim", () => {
    const r = marketOptions(PATINHO, "Patinho", none, none);
    expect(names(r.live)).toEqual(PATINHO.slice(0, 3).map((x) => x.name));
    expect(names(r.out)).toEqual(["Patinho Angus Bife Bandeja 500g"]);
    expect(r.other).toHaveLength(2);
  });
  it("Patinho moído traz só a carne moída", () => {
    expect(names(marketOptions(PATINHO, "Patinho Moído", none, none).live)).toEqual(["Carne Moída Patinho Bovino Resfriado Bandeja 500g"]);
  });
  it("marca em falta: outras marcas, com o peso mais parecido primeiro, ditas como similares", () => {
    const mine: Prefs = { variety: "flocos", brand: "Quaker", pack: { qty: 450, unit: "g" } };
    const r = marketOptions(AVEIA, "Aveia", mine, mine);
    expect(r.brand).toBe("out");
    expect(names(r.live).slice(0, 2)).toEqual(["Aveia em Flocos Finos Natural Life 500g", "Aveia em Flocos 400g"]);
    expect(differsText(r.live[0])).toBe("Outra marca, outro peso");
  });
  it("tirar a preferência muda a ordem, não o que é similar", () => {
    const mine: Prefs = { variety: null, brand: "Nestlé", pack: { qty: 170, unit: "g" } };
    expect(names(marketOptions(AVEIA, "Aveia", mine, mine).live)[0]).toBe("Nestlé Aveia em Flocos Finos 170g");
    const free = marketOptions(AVEIA, "Aveia", mine, none);
    expect(names(free.live)[0]).toBe("Aveia em Flocos 400g");
    expect(free.live[0].differs).toEqual(["marca", "peso"]);
    expect(marketOptions(AVEIA.slice(0, 2), "Aveia", mine, mine).brand).toBe("none");
  });
  it("busca pelo produto e pela marca, sem repetir", () => {
    expect(optionQueries("Aveia", { variety: "flocos", brand: "Nestlé", pack: null })).toEqual(["Aveia flocos", "Aveia flocos Nestlé", "Aveia"]);
    expect(optionQueries("Patinho", none)).toEqual(["Patinho"]);
  });
});
