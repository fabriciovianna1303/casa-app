import type { Recipe } from "../types";

export const normText = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Busca por nome, ingrediente ou tag; todos os termos precisam aparecer. */
export function searchRecipes(recipes: Recipe[], ingredientsByRecipe: Map<string, string[]>, query: string): Recipe[] {
  const terms = normText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return recipes;
  return recipes.filter((r) => {
    const hay = normText([r.title, ...r.tags, ...(ingredientsByRecipe.get(r.id) ?? [])].join(" "));
    return terms.every((t) => hay.includes(t));
  });
}

export function topTags(recipes: Recipe[], n = 8): string[] {
  const count = new Map<string, number>();
  for (const r of recipes) for (const t of r.tags) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([t]) => t);
}
