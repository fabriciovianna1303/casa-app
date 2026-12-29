/** Plano da semana: dias, e a soma dos ingredientes de várias receitas numa lista só. Código puro. */
import { UNITS } from "../grocery";
import type { Meal } from "../types";
import { addDays } from "../dates";
import { measurable, unitMl } from "./grams";
import { scaleQuantity } from "./scale";
import { itemKey, toShopItems, type ShopItem } from "./shopping";
import { words } from "./words";

export const MEALS: { id: Meal; label: string }[] = [
  { id: "cafe", label: "Café da manhã" },
  { id: "almoco", label: "Almoço" },
  { id: "lanche", label: "Lanche" },
  { id: "jantar", label: "Jantar" },
];
export const mealLabel = (m: Meal) => MEALS.find((x) => x.id === m)?.label ?? m;
const order = (m: Meal) => MEALS.findIndex((x) => x.id === m);
export const byMeal = (a: { meal: Meal }, b: { meal: Meal }) => order(a.meal) - order(b.meal);

/** Segunda-feira da semana do dia */
export function weekStart(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

const dayFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long" });
/** "terça-feira" → "Terça" */
export function weekdayName(day: string): string {
  const s = dayFormat.format(new Date(`${day}T00:00:00Z`)).replace("-feira", "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

type PlannedRecipe = { base: number | null; servings: number | null; ingredients: { item: string; quantity: number | null; unit: string | null; note: string | null }[] };
/** `partial`: parte da receita não tem quantidade que dê para somar ("a gosto", "1 xícara de coco ralado") */
export type WeekItem = ShopItem & {
  key: string;
  partial: boolean;
  /** Quanto é de cada receita (posição na lista recebida), na unidade do item. Soma exatamente `quantity`. */
  parts: { from: number; quantity: number | null }[];
};

const SMALL = 50;
const FACTOR: Record<string, [string, number]> = { kg: ["g", 1000], g: ["g", 1], L: ["ml", 1000], ml: ["ml", 1], un: ["un", 1], dz: ["un", 12] };

/** Uma linha por produto, somada entre as receitas. Unidades que não se somam (2 un e 500 g) ficam em linhas separadas. */
export function weekItems(recipes: PlannedRecipe[], catalog: string[]): WeekItem[] {
  const lines = recipes.flatMap((r, from) =>
    r.ingredients.map((i) => {
      const m = measurable({ ...i, quantity: scaleQuantity(i.quantity, r.base, r.servings) });
      return { from, item: i.item, scaled: m.quantity, unit: m.unit, home: unitMl(i.unit) != null };
    }),
  ).filter((l) => !/^(agua|gelo)$/.test(words(l.item).filter((w) => !/^(quente|morna|gelada|fria|fervente|filtrada)$/.test(w)).join(" ")));
  const shop = toShopItems(lines, catalog);
  const groups = new Map<string, { name: string; sums: Map<string, Map<number, number>>; from: Set<number>; partial: boolean; home: boolean }>();
  shop.forEach((s, n) => {
    const k = itemKey(s.name);
    const g = groups.get(k) ?? { name: s.name, sums: new Map(), from: new Set(), partial: false, home: true };
    const { from } = lines[n];
    g.from.add(from);
    if (s.quantity == null) g.partial = true;
    else {
      const [base, f] = FACTOR[UNITS[(s.unit ?? "un").toLowerCase()] ?? ""] ?? [s.unit ?? "un", 1];
      const sum = g.sums.get(base) ?? new Map<number, number>();
      sum.set(from, (sum.get(from) ?? 0) + s.quantity * f);
      g.sums.set(base, sum);
      if (!lines[n].home) g.home = false;
    }
    groups.set(k, g);
  });
  const out: WeekItem[] = [];
  const total = (m: Map<number, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  for (const [k, g] of groups) {
    // Só colheradas (sal, fermento): o que importa é ter o produto, não comprar 6 g
    const tiny = g.home && [...g.sums.values()].every((m) => total(m) < SMALL);
    if (!g.sums.size || tiny) {
      out.push({ key: k, name: g.name, quantity: null, unit: null, partial: false, parts: [...g.from].map((from) => ({ from, quantity: null })) });
      continue;
    }
    // Receita que só tem "a gosto" deste item entra sem quantidade, na primeira linha
    let unmeasured = [...g.from].filter((from) => ![...g.sums.values()].some((m) => m.has(from)));
    for (const [base, m] of g.sums) {
      const q = total(m);
      const big = q >= 1000 && (base === "g" || base === "ml");
      const unit = big ? (base === "g" ? "kg" : "L") : base;
      const quantity = big ? Math.ceil(q / 10) / 100 : base === "g" || base === "ml" ? Math.ceil(q) : Math.round(q * 100) / 100;
      out.push({ key: `${k}|${base}`, name: g.name, quantity, unit, partial: g.partial, parts: [...split(m, big ? 1000 : 1, quantity), ...unmeasured.map((from) => ({ from, quantity: null }))] });
      unmeasured = [];
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/** Divide o total pelas receitas; a maior parte absorve o arredondamento, para a soma bater com o total. */
function split(m: Map<number, number>, factor: number, total: number) {
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const parts = [...m].map(([from, q]) => ({ from, quantity: r3(q / factor) }));
  const top = parts.reduce((a, b) => (b.quantity > a.quantity ? b : a));
  top.quantity = r3(top.quantity + total - parts.reduce((s, p) => s + p.quantity, 0));
  return parts;
}
