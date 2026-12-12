import { describe, expect, it } from "vitest";
import { categoryOf, guessCategory } from "../recipes/categories";

describe("tipo de receita", () => {
  it("adivinha pelo título e tags", () => {
    expect(guessCategory("Banoffee de travessa")).toBe("doces");
    expect(guessCategory("Bolo de cenoura fofinho")).toBe("bolos");
    expect(guessCategory("Frango cremoso na airfryer")).toBe("aves");
    expect(guessCategory("Lasanha à bolonhesa")).toBe("massas");
    expect(guessCategory("Pão de queijo de liquidificador")).toBe("paes");
    expect(guessCategory("Salmão com crosta", ["jantar"])).toBe("peixes");
    expect(guessCategory("Suco verde")).toBe("bebidas");
  });
  it("usa os ingredientes quando o título não diz", () => {
    expect(guessCategory("Receita da vó", [], ["leite condensado", "manteiga"])).toBe("doces");
    expect(guessCategory("Receita da vó", [], ["cebola", "alho"])).toBe("outros");
  });
  it("tipo desconhecido vira Outros", () => {
    expect(categoryOf("xyz").id).toBe("outros");
  });
});
