import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOODS, PIECES } from "../recipes/foods";
import { estimateNutrition, weightOf } from "../recipes/nutrition";
import { weekDays, weekdayName, weekItems, weekStart } from "../recipes/week";

const ing = (quantity: number | null, unit: string | null, item: string, note: string | null = null) => ({ quantity, unit, item, note, section: null, used_in: [] as number[] });

describe("semana", () => {
  it("começa na segunda e atravessa o ano", () => {
    expect(weekStart("2026-12-29")).toBe("2026-12-28");
    expect(weekStart("2027-01-03")).toBe("2026-12-28");
    expect(weekStart("2026-12-28")).toBe("2026-12-28");
    expect(weekDays("2026-12-28").at(-1)).toBe("2027-01-03");
    expect([weekdayName("2026-12-29"), weekdayName("2027-01-02")]).toEqual(["Terça", "Sábado"]);
  });

  const list = (r: Parameters<typeof weekItems>[0], catalog: string[] = []) => weekItems(r, catalog).map((x) => `${x.name}: ${x.quantity ?? "-"} ${x.unit ?? ""}${x.partial ? "+" : ""}`.trim());
  const one = (...ingredients: ReturnType<typeof ing>[]) => ({ base: null, servings: null, ingredients });

  it("soma o mesmo produto entre receitas, nas porções planejadas", () => {
    expect(list([{ base: 4, servings: 8, ingredients: [ing(3, null, "ovos"), ing(300, "g", "farinha de trigo")] }, one(ing(2, "un", "ovo"), ing(0.6, "kg", "Farinha de trigo"))], ["Ovos"]))
      .toEqual(["Farinha de trigo: 1.2 kg", "Ovos: 8 un"]);
  });
  it("xícara conhecida soma com gramas; líquido vira ml", () => {
    expect(list([one(ing(2, "xícara", "farinha de trigo"), ing(1, "xícara", "leite")), one(ing(500, "g", "farinha de trigo"), ing(250, "ml", "leite"))])).toEqual(["Farinha de trigo: 740 g", "Leite: 490 ml"]);
    expect(list([one(ing(1, "xícara", "leite condensado"))])).toEqual(["Leite condensado: 315 g"]);
  });
  it("não inventa: sem conversão fica sem quantidade ou marcado como parcial", () => {
    expect(list([one(ing(1, "xícara", "coco ralado"))])).toEqual(["Coco ralado: -"]);
    expect(list([one(ing(200, "g", "coco ralado")), one(ing(1, "xícara", "coco ralado"))])).toEqual(["Coco ralado: 200 g+"]);
    expect(list([one(ing(2, "un", "tomate")), one(ing(500, "g", "tomate"))])).toEqual(["Tomate: 2 un", "Tomate: 500 g"]);
  });
  it("colheradas pedem só o produto, e água não entra na compra", () => {
    expect(list([one(ing(1, "colher de chá", "sal"), ing(null, null, "sal", "a gosto"), ing(1, "xícara", "água morna"), ing(5, "g", "açafrão"))])).toEqual(["Açafrão: 5 g", "Sal: -"]);
  });
});

describe("nutrição estimada", () => {
  it("tabela coerente: a energia bate com proteína, carboidrato e gordura", () => {
    const names = FOODS.flatMap(([n]) => n);
    expect(new Set(names).size).toBe(names.length);
    for (const [n, kcal, p, c, f] of FOODS) expect(Math.abs(4 * p + 4 * c + 9 * f - kcal), n[0]).toBeLessThanOrEqual(Math.max(18, kcal * 0.14));
    for (const [n] of PIECES) for (const x of n) expect(names).toContain(x);
  });
  it("acha o peso da linha", () => {
    expect(weightOf(ing(2, "un", "ovos"))).toBe(100);
    expect(weightOf(ing(2, null, "ovos grandes"))).toBe(100);
    expect(weightOf(ing(1, "dente", "alho", "amassado"))).toBe(3);
    expect(weightOf(ing(0.5, "kg", "frango"))).toBe(500);
    expect(weightOf(ing(240, "ml", "leite"))).toBeCloseTo(245);
    expect(weightOf(ing(2, "xícara", "farinha de trigo"))).toBe(240);
    expect(weightOf(ing(1, "lata", "milho"))).toBeNull();
    expect(weightOf(ing(null, null, "óleo"))).toBeNull();
  });
  it("soma e avisa o que ficou de fora", () => {
    const e = estimateNutrition([ing(200, "g", "farinha de trigo"), ing(2, null, "ovos"), ing(1, "xícara", "açúcar"), ing(1, "colher de sopa", "fermento em pó"), ing(null, null, "sal", "a gosto"), ing(1, "xícara", "granola")]);
    expect(e.missing).toEqual(["granola"]);
    expect(e.total!.kcal).toBeCloseTo(2 * 360 + 143 + 2 * 387, -1);
  });
  it("com muito faltando, não estima", () => {
    expect(estimateNutrition([ing(200, "g", "farinha de trigo"), ing(1, "lata", "palmito"), ing(null, null, "óleo", "para fritar")])).toMatchObject({ total: null, found: 1, missing: ["palmito", "óleo"] });
    expect(estimateNutrition([ing(null, null, "sal")]).total).toBeNull();
  });
});

vi.mock("server-only", () => ({}));
const db = { recipe: null as object | null, count: 0, logged: [] as object[] };
vi.mock("@/lib/supabase/server", () => {
  const chain = (result: () => object): object => new Proxy({}, { get: (_, k) => (k === "then" ? (ok: (v: object) => void) => ok(result()) : k === "insert" ? async (row: object) => db.logged.push(row) : () => chain(result)) });
  return {
    createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
      from: (t: string) => chain(() => (t === "recipes" ? { data: db.recipe } : t === "recipe_extractions" ? { count: db.count } : { data: [ing(3, null, "ovos")] })),
    }),
  };
});

describe("assistente da receita", () => {
  let sent: { contents: { role: string; parts: { text: string }[] }[] } | null;
  const ask = async (messages: unknown, extra: object = {}) => {
    const { POST } = await import("@/app/api/receitas/assistente/route");
    const r = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ recipeId: "r", messages, ...extra }) }));
    return { status: r.status, body: await r.json() };
  };
  beforeEach(() => {
    sent = null;
    Object.assign(db, { recipe: { id: "r", household_id: "casa", title: "Bolo", servings: 4, total_minutes: null, steps: ["Bata."], tips: [] }, count: 0, logged: [] });
    vi.stubEnv("GEMINI_API_KEY", "teste");
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return Response.json({ candidates: [{ content: { parts: [{ text: "Use óleo." }] } }] });
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("manda a receita nas porções escolhidas e registra o uso à parte", async () => {
    expect(await ask([{ role: "user", text: "Posso trocar?" }], { servings: 8 })).toEqual({ status: 200, body: { answer: "Use óleo." } });
    expect(sent!.contents[0].parts[0].text).toMatch(/Porções: 8[\s\S]*- 6 ovos[\s\S]*Posso trocar\?/);
    expect(db.logged).toEqual([{ household_id: "casa", ok: true, kind: "assistente" }]);
  });
  it("marca para a IA o ingrediente que está em duas linhas", async () => {
    const { recipeText } = await import("../recipes/assistant");
    const text = recipeText({ title: "Torta", servings: null, total_minutes: null, steps: [], tips: [] }, [ing(4, "colher de sopa", "óleo"), ing(0.75, "xícara", "Óleo"), ing(2, null, "ovos"), ing(null, null, "sal"), ing(null, null, "sal")], null);
    expect(text.match(/.*\[em mais de uma linha\]/g)).toEqual(["- 4 colheres de sopa de óleo [em mais de uma linha]", "- 3/4 xícara de Óleo [em mais de uma linha]"]);
  });
  it("respeita limite, acesso e formato", async () => {
    const q = [{ role: "user", text: "Oi" }];
    db.count = 40;
    expect((await ask(q)).status).toBe(429);
    db.count = 0;
    for (const bad of [[], "x", [{ role: "assistant", text: "a" }], [{ role: "user", text: "a".repeat(501) }], [...q, { role: "assistant", text: "a" }]]) expect((await ask(bad)).status).toBe(400);
    db.recipe = null;
    expect((await ask(q)).status).toBe(404);
    expect(sent).toBeNull();
  });
});
