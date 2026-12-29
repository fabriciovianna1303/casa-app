/**
 * Nutrição estimada da receita, somando a tabela TACO. Sem IA: o que não tem peso ou composição conhecidos
 * aparece como faltando, e com muita coisa faltando não há estimativa.
 */
import { FOODS, PIECES } from "./foods";
import { gramsPerMl, toGrams } from "./grams";
import { normText } from "./search";
import { DESCRIPTOR } from "./step-ingredients";
import { words } from "./words";

export type NutritionLine = { item: string; quantity: number | null; unit: string | null; note: string | null };
export type Nutrition = { kcal: number; protein: number; carbs: number; fat: number };
export type NutritionEstimate = { total: Nutrition | null; found: number; missing: string[] };

const key = (s: string) => words(s).join(" ");
const FOOD = new Map(FOODS.flatMap(([names, kcal, protein, carbs, fat]) => names.map((n) => [key(n), { kcal, protein, carbs, fat }] as const)));
const PIECE = new Map(PIECES.flatMap(([names, g]) => names.map((n) => [key(n), g] as const)));
/** Quase não somam energia nas quantidades de uma receita */
const NEGLIGIBLE = /^(agua|gelo|sal|pimenta|canela|noz moscada|cominho|oregano|louro|salsa|salsinha|cebolinha|coentro|cheiro verde|manjericao|alecrim|tomilho|hortela|colorau|paprica|acafrao|curcuma|vinagre|fermento|bicarbonato|essencia|extrato baunilha|baunilha|tempero|gelatina incolor|dente alho|folha louro)\b/;
/** Abaixo disto a soma engana mais do que ajuda */
const MIN_SHARE = 0.7;

function lookup<T>(table: Map<string, T>, item: string): T | null {
  const all = words(normText(item).replace(/\([^)]*\)/g, " ").split(",")[0]);
  // Primeiro o nome como está ("carne moída"); depois sem "picada", "grande"…
  return table.get(all.join(" ")) ?? table.get(all.filter((w) => !DESCRIPTOR.test(w)).join(" ")) ?? null;
}

/** Peso da linha em gramas, quando dá para saber. */
export function weightOf(l: NutritionLine): number | null {
  const q = l.quantity;
  if (q == null || q <= 0) return null;
  const u = words(l.unit ?? "").join(" ");
  if (/^(g|gr|grama)$/.test(u)) return q;
  if (/^(kg|quilo)$/.test(u)) return q * 1000;
  if (u === "mg") return q / 1000;
  if (/^(ml|l|litro)$/.test(u)) {
    const d = gramsPerMl(l.item);
    return d == null ? null : q * d * (u === "ml" ? 1 : 1000);
  }
  if (/^(dente)?$/.test(u) && /^(dente )?alho$/.test(key(l.item).replace(/ (picado|amassado)$/, ""))) return q * 3;
  if (/^(un|und|unid|unidade)?$/.test(u)) {
    const g = lookup(PIECE, l.item);
    return g == null ? null : q * g;
  }
  return toGrams(q, l.unit, l.item, l.note);
}

export function estimateNutrition(lines: NutritionLine[]): NutritionEstimate {
  const total = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  let found = 0;
  const missing: string[] = [];
  for (const l of lines) {
    const food = lookup(FOOD, l.item);
    const grams = weightOf(l);
    if (food && grams != null) {
      found++;
      for (const k of ["kcal", "protein", "carbs", "fat"] as const) total[k] += (food[k] * grams) / 100;
    } else if (!NEGLIGIBLE.test(key(l.item))) missing.push(l.item);
  }
  const enough = found > 0 && found / (found + missing.length) >= MIN_SHARE;
  return { total: enough ? total : null, found, missing };
}
