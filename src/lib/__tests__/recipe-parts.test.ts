import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { recipeText } from "../recipes/assistant";
import { recipeCost } from "../recipes/cost";
import { bySection, remapSteps, undoMessage } from "../recipes/parts";
import { siteDraft } from "../recipes/site";
import { checkParts, RecipeDraftSchema, type RecipeDraft } from "../recipes/extract";
import { stepIngredients } from "../recipes/step-ingredients";
import { weekItems } from "../recipes/week";
import type { StoreProduct } from "../types";

// Torta de frango: óleo no recheio e na massa
const items = ["óleo", "frango desfiado", "óleo", "farinha de trigo", "ovos"];
const steps = ["Aqueça o óleo e refogue o frango.", "Bata a farinha, os ovos e o óleo.", "Asse por 40 minutos."];
const seen = (used: number[][]) => stepIngredients(steps, items, used).map((s) => s.map((x) => `${x.index}${x.repeated ? "?" : ""}`));

describe("passo de cada ingrediente", () => {
  it("com o passo nas duas linhas, mostra só o óleo certo e sem aviso", () => {
    expect(seen([[1], [1], [2], [2], [2]])).toEqual([["0", "1"], ["2", "3", "4"], []]);
  });
  it("sem o passo em todas as linhas repetidas, continua avisando", () => {
    expect(seen([])).toEqual([["0?", "1", "2?"], ["0?", "2?", "3", "4"], []]);
    expect(seen([[1], [], [], [], []])).toEqual([["0?", "1", "2?"], ["0?", "2?", "3", "4"], []]);
  });
  it("passo que cita o óleo mas não está ligado a nenhuma linha mostra as duas, com aviso", () => {
    expect(stepIngredients([...steps, "Pincele com óleo."], items, [[1], [], [2], [], []])[3].map((x) => [x.index, x.repeated])).toEqual([[0, true], [2, true]]);
  });
  it("mostra o ingrediente ligado ao passo mesmo que o texto não o cite", () => {
    expect(stepIngredients(["Misture os secos."], ["farinha de trigo", "sal"], [[1], [1]])[0].map((x) => x.index)).toEqual([0, 1]);
  });
});

describe("conferência do que a IA leu", () => {
  const steps = ["Aqueça o óleo e refogue a cebola.", "Junte o frango e deixe secar.", "Bata o leite, o óleo e os ovos.", "Misture os secos."];
  const line = (item: string, section: string | null, used_in: number[]) => ({ quantity: 1, unit: "xícara", item, note: null, section, used_in, uncertain: false });
  const draft = (ingredients: RecipeDraft["ingredients"]): RecipeDraft => ({ is_recipe: true, title: "Torta", servings: null, total_minutes: null, steps, ingredients, tips: [], tags: [], category: null, uncertain_fields: [] });
  it("descarta o passo que não cita o ingrediente (leitura real do Gemini)", () => {
    const d = checkParts(draft([line("óleo", "RECHEIO", [1]), line("frango", "RECHEIO", [1]), line("óleo", "MASSA", [2]), line("farinha", "MASSA", [4, 9])]));
    expect(d.ingredients.map((i) => [i.section, i.used_in])).toEqual([["Recheio", [1]], ["Recheio", []], ["Massa", []], ["Massa", [4]]]);
    // O óleo da massa não aparece no passo errado, e o aviso volta onde há dúvida
    const shown = stepIngredients(steps, d.ingredients.map((i) => i.item), d.ingredients.map((i) => i.used_in));
    expect(shown[1].map((x) => x.index)).toEqual([1]);
    expect(shown[2].every((x) => x.repeated)).toBe(true);
  });
  it("mantém o passo certo", () => {
    expect(checkParts(draft([line("óleo", "Recheio", [1]), line("óleo", "Massa", [3])])).ingredients.map((i) => i.used_in)).toEqual([[1], [3]]);
  });
  it("a IA escreve os passos antes de numerar os ingredientes", () => {
    const keys = Object.keys(RecipeDraftSchema.shape);
    expect(keys.indexOf("steps")).toBeLessThan(keys.indexOf("ingredients"));
  });
});

describe("partes", () => {
  it("junta as linhas da mesma parte na ordem em que aparecem", () => {
    const l = (section: string | null, id: number) => ({ section, id });
    expect(bySection([l("Massa", 1), l("Recheio", 2), l("massa ", 3), l(null, 4)]).map((g) => [g.section, g.lines.map((x) => x.id)])).toEqual([["Massa", [1, 3]], ["Recheio", [2]], [null, [4]]]);
  });
  it("mover e tirar passo leva os números junto", () => {
    expect(remapSteps([1, 3], (n) => (n === 1 ? null : n - 1))).toEqual([2]);
    expect(remapSteps([1, 2], (n) => (n === 1 ? 2 : n === 2 ? 1 : n))).toEqual([1, 2]);
  });
  it("cabeçalho no meio da lista do site vira parte", () => {
    const d = siteDraft({ name: "Torta", author: null, image: null, servings: null, minutes: null, video: null, steps: [], ingredients: ["Para a massa:", "2 ovos", "Recheio:", "500 g de frango"] });
    expect(d.ingredients.map((i) => [i.section, i.item])).toEqual([["Massa", "ovos"], ["Recheio", "frango"]]);
  });
  it("o assistente recebe a parte e o passo, e só marca a repetição sem resposta", () => {
    const r = { title: "Torta", servings: null, total_minutes: null, steps, tips: [] };
    const oil = (section: string | null, used_in: number[]) => ({ quantity: 1, unit: "xícara", item: "óleo", note: null, section, used_in });
    const known = recipeText(r, [oil("Massa", [2]), oil("Recheio", [1])], null);
    expect(known).toContain("[parte: Massa] [usado no passo 2]");
    expect(known).not.toContain("[em mais de uma linha]");
    expect(recipeText(r, [oil(null, []), oil(null, [])], null)).toContain("[em mais de uma linha]");
  });
  it("conta o que o desfazer mudou", () => {
    expect(undoMessage([{ name: "Farinha", status: "removed" }, { name: "Ovos", status: "reduced" }, { name: "Leite", status: "bought" }], "Bolo"))
      .toBe("O envio de “Bolo” foi desfeito. Saiu da lista: Farinha. Diminuiu: Ovos. Já marcado como comprado, não mudou: Leite.");
  });
});

describe("semana dividida por receita", () => {
  const ing = (quantity: number | null, unit: string | null, item: string) => ({ quantity, unit, item, note: null });
  const one = (...ingredients: ReturnType<typeof ing>[]) => ({ base: null, servings: null, ingredients });
  it("as partes somam exatamente o total", () => {
    const list = weekItems([one(ing(1, "colher de sopa", "açúcar"), ing(777, "g", "farinha de trigo")), one(ing(1, "xícara", "farinha de trigo"), ing(333.3, "g", "farinha de trigo")), one(ing(null, null, "farinha de trigo"))], []);
    const flour = list.find((i) => i.name === "Farinha de trigo")!;
    expect([flour.quantity, flour.unit]).toEqual([1.24, "kg"]);
    expect(flour.parts.map((p) => p.from)).toEqual([0, 1, 2]);
    expect(flour.parts[2].quantity).toBeNull();
    expect(flour.parts.reduce((s, p) => s + (p.quantity ?? 0), 0)).toBeCloseTo(1.24, 6);
    expect(list.find((i) => i.name === "Açúcar")!.parts).toEqual([{ from: 0, quantity: null }]);
  });
});

describe("custo de xícaras e colheres", () => {
  const sp = (last_price: number, name: string) => ({ id: name, store_id: "a", name, last_price, pack_qty: null, pack_unit: null, available: true }) as unknown as StoreProduct;
  const products: Record<string, StoreProduct[]> = { farinha: [sp(5, "Farinha de trigo 1kg")], oleo: [sp(9, "Óleo de soja 900ml")], mel: [sp(20, "Mel 340ml")], coco: [sp(6, "Coco ralado 100g")] };
  const catalog = [{ id: "farinha", name: "Farinha de trigo" }, { id: "oleo", name: "Óleo" }, { id: "mel", name: "Mel" }, { id: "coco", name: "Coco ralado" }];
  const cost = (scaled: number, unit: string, item: string) => recipeCost([{ id: "1", item, scaled, unit }], catalog, (i) => products[i] ?? []).lines[0];
  it("usa o preço do pacote na proporção do peso", () => {
    expect(cost(2, "xícara", "farinha de trigo").used).toBe(1.2); // 240 g de 1 kg a R$ 5
    expect(cost(0.5, "xícara", "óleo").used).toBe(1.2); // 120 ml de 900 ml a R$ 9
    expect(cost(1, "xícara", "mel").used).toBe(14.12); // mel em g na tabela, frasco em ml
  });
  it("sem peso conhecido, continua fora da conta", () => {
    expect(cost(1, "xícara", "coco ralado")).toMatchObject({ used: null, reason: "sem-conversao" });
  });
});
