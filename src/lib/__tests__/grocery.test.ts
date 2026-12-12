import { describe, expect, it } from "vitest";
import { groupBySection, guessSection, parseQuickAdd } from "../grocery";
import { parseDecimal } from "../format";
import { safeNext } from "../paths";
import type { GroceryItem, GrocerySection } from "../types";

const sec = (id: string, name: string, position: number): GrocerySection => ({
  id, name, position, household_id: "h", icon: null, color: null,
});
const sections = [
  sec("1", "Hortifrúti", 1), sec("2", "Padaria", 2), sec("3", "Açougue e peixaria", 3),
  sec("4", "Frios e laticínios", 4), sec("5", "Mercearia", 5), sec("6", "Matinais", 6),
  sec("7", "Bebidas", 7), sec("8", "Limpeza", 8), sec("9", "Higiene pessoal e beleza", 9),
  sec("10", "Pet", 10), sec("11", "Bazar e utilidades", 11), sec("12", "Congelados", 12),
];

describe("parseQuickAdd", () => {
  it("lê quantidade e unidade no começo", () => {
    expect(parseQuickAdd("2 kg arroz")).toEqual({ name: "arroz", quantity: 2, unit: "kg" });
    expect(parseQuickAdd("1,5 L de suco de uva")).toEqual({ name: "suco de uva", quantity: 1.5, unit: "L" });
    expect(parseQuickAdd("2kg feijão")).toEqual({ name: "feijão", quantity: 2, unit: "kg" });
  });
  it("lê só a quantidade", () => {
    expect(parseQuickAdd("3 leite")).toEqual({ name: "leite", quantity: 3, unit: null });
  });
  it("lê quantidade no fim", () => {
    expect(parseQuickAdd("banana 6")).toEqual({ name: "banana", quantity: 6, unit: null });
    expect(parseQuickAdd("tomate 1kg")).toEqual({ name: "tomate", quantity: 1, unit: "kg" });
  });
  it("mantém nomes com números que não são quantidade", () => {
    expect(parseQuickAdd("Café")).toEqual({ name: "Café", quantity: null, unit: null });
    expect(parseQuickAdd("arroz tipo 1")).toEqual({ name: "arroz tipo 1", quantity: null, unit: null });
  });
});

describe("guessSection", () => {
  it("acerta setores comuns", () => {
    expect(guessSection("Banana prata", sections)).toBe("1");
    expect(guessSection("Pão francês", sections)).toBe("2");
    expect(guessSection("Peito de frango", sections)).toBe("3");
    expect(guessSection("Queijo mussarela", sections)).toBe("4");
    expect(guessSection("Arroz", sections)).toBe("5");
    expect(guessSection("Café 500g", sections)).toBe("6");
    expect(guessSection("Água com gás", sections)).toBe("7");
    expect(guessSection("Detergente", sections)).toBe("8");
    expect(guessSection("Papel higiênico", sections)).toBe("9");
    expect(guessSection("Ração do Salem", sections)).toBe("10");
    expect(guessSection("Pilhas AA", sections)).toBe("11");
    expect(guessSection("Sorvete", sections)).toBe("12");
  });
  it("prefere a expressão mais longa", () => {
    expect(guessSection("Creme de leite", sections)).toBe("5");
    expect(guessSection("Água sanitária", sections)).toBe("8");
  });
  it("devolve null quando não sabe", () => {
    expect(guessSection("xyz", sections)).toBeNull();
  });
});

describe("groupBySection", () => {
  const item = (p: Partial<GroceryItem>): GroceryItem => ({
    id: Math.random().toString(), household_id: "h", section_id: null, name: "x", quantity: null, unit: null,
    note: null, on_list: true, checked: false, checked_at: null, is_staple: false, times_added: 1,
    last_added_at: "", updated_at: "", ...p,
  });
  it("ordena por percurso e manda comprados para o fim do setor", () => {
    const groups = groupBySection(
      [
        item({ name: "Detergente", section_id: "8" }),
        item({ name: "Tomate", section_id: "1", checked: true, checked_at: "2026-01-01" }),
        item({ name: "Alface", section_id: "1" }),
        item({ name: "Sem setor" }),
        item({ name: "Fora", section_id: "1", on_list: false }),
      ],
      sections,
    );
    expect(groups.map((g) => g.section?.name ?? null)).toEqual(["Hortifrúti", "Limpeza", null]);
    expect(groups[0].items.map((i) => i.name)).toEqual(["Alface", "Tomate"]);
  });
});

describe("helpers", () => {
  it("parseDecimal aceita vírgula", () => {
    expect(parseDecimal("12,90")).toBe(12.9);
    expect(parseDecimal("R$ 1.234,50")).toBe(1234.5);
    expect(parseDecimal("7.5")).toBe(7.5);
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("1.299")).toBe(1299);
    expect(parseDecimal("1.299.000")).toBe(1299000);
    expect(parseDecimal("1299.90")).toBe(1299.9);
    expect(parseDecimal("-50")).toBeNull();
    expect(parseDecimal("abc")).toBeNull();
  });
  it("safeNext bloqueia redirecionamento externo", () => {
    expect(safeNext("/convite/abc")).toBe("/convite/abc");
    expect(safeNext("//evil.com")).toBe("/mercado");
    expect(safeNext("https://evil.com")).toBe("/mercado");
    expect(safeNext(null)).toBe("/mercado");
  });
});
