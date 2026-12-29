/** Plano da semana: dias, e a soma dos ingredientes de várias receitas numa lista só. Código puro. */
import { UNITS } from "../grocery";
import type { Meal } from "../types";
import { addDays } from "../dates";
import { toGrams, unitMl } from "./grams";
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
export type WeekItem = ShopItem & { key: string; partial: boolean };

const LIQUID = /^(leite|oleo|azeite)\b/;
const SMALL = 50;
const FACTOR: Record<string, [string, number]> = { kg: ["g", 1000], g: ["g", 1], L: ["ml", 1000], ml: ["ml", 1], un: ["un", 1], dz: ["un", 12] };

/** Xícaras e colheres viram g (ou ml, nos líquidos) para somar com o resto; o que não converte fica sem quantidade. */
function measurable(l: { item: string; quantity: number | null; unit: string | null; note: string | null }) {
  const ml = unitMl(l.unit);
  if (l.quantity == null || ml == null) return { quantity: l.quantity, unit: l.unit };
  if (LIQUID.test(words(l.item).join(" ")) && !/ (condensado|po)\b/.test(words(l.item).join(" "))) return { quantity: l.quantity * ml, unit: "ml" };
  const g = toGrams(l.quantity, l.unit, l.item, l.note);
  return g == null ? { quantity: l.quantity, unit: l.unit } : { quantity: g, unit: "g" };
}

/** Uma linha por produto, somada entre as receitas. Unidades que não se somam (2 un e 500 g) ficam em linhas separadas. */
export function weekItems(recipes: PlannedRecipe[], catalog: string[]): WeekItem[] {
  const lines = recipes.flatMap((r) =>
    r.ingredients.map((i) => {
      const m = measurable({ ...i, quantity: scaleQuantity(i.quantity, r.base, r.servings) });
      return { item: i.item, scaled: m.quantity, unit: m.unit, home: unitMl(i.unit) != null };
    }),
  ).filter((l) => !/^(agua|gelo)$/.test(words(l.item).filter((w) => !/^(quente|morna|gelada|fria|fervente|filtrada)$/.test(w)).join(" ")));
  const shop = toShopItems(lines, catalog);
  const groups = new Map<string, { name: string; sums: Map<string, number>; partial: boolean; home: boolean }>();
  shop.forEach((s, n) => {
    const k = itemKey(s.name);
    const g = groups.get(k) ?? { name: s.name, sums: new Map(), partial: false, home: true };
    if (s.quantity == null) g.partial = true;
    else {
      const [base, f] = FACTOR[UNITS[(s.unit ?? "un").toLowerCase()] ?? ""] ?? [s.unit ?? "un", 1];
      g.sums.set(base, (g.sums.get(base) ?? 0) + s.quantity * f);
      if (!lines[n].home) g.home = false;
    }
    groups.set(k, g);
  });
  const out: WeekItem[] = [];
  for (const [k, g] of groups) {
    // Só colheradas (sal, fermento): o que importa é ter o produto, não comprar 6 g
    const tiny = g.home && [...g.sums.values()].every((q) => q < SMALL);
    if (!g.sums.size || tiny) {
      out.push({ key: k, name: g.name, quantity: null, unit: null, partial: false });
      continue;
    }
    for (const [base, q] of g.sums) {
      const big = q >= 1000 && (base === "g" || base === "ml");
      const unit = big ? (base === "g" ? "kg" : "L") : base;
      const quantity = big ? Math.ceil(q / 10) / 100 : base === "g" || base === "ml" ? Math.ceil(q) : Math.round(q * 100) / 100;
      out.push({ key: `${k}|${base}`, name: g.name, quantity, unit, partial: g.partial });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
