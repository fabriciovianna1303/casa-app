import type { Recipe, RecipePeriod } from "../types";

/** Quando servir, na ordem do dia */
export const RECIPE_PERIODS: { id: RecipePeriod; label: string }[] = [
  { id: "cafe", label: "Café da manhã" },
  { id: "almoco", label: "Almoço" },
  { id: "lanche", label: "Lanche da tarde" },
  { id: "jantar", label: "Jantar" },
  { id: "especial", label: "Data especial" },
];

/** Uma opção de filtro: um período, todas, ou as que ainda não têm período */
export type PeriodFilter = RecipePeriod | "todas" | "sem";

// Cópias antigas guardadas no aparelho não têm a coluna
const of = (r: Pick<Recipe, "periods">) => r.periods ?? [];

export function filterByPeriod<T extends Pick<Recipe, "periods">>(recipes: T[], filter: PeriodFilter): T[] {
  if (filter === "todas") return recipes;
  if (filter === "sem") return recipes.filter((r) => !of(r).length);
  return recipes.filter((r) => of(r).includes(filter));
}

/** Liga ou desliga um período, sempre na ordem do dia */
export function togglePeriod(current: RecipePeriod[], id: RecipePeriod): RecipePeriod[] {
  const on = current.includes(id) ? current.filter((p) => p !== id) : [...current, id];
  return RECIPE_PERIODS.map((p) => p.id).filter((p) => on.includes(p));
}

/** "Almoço, Jantar" */
export const periodsLabel = (periods: RecipePeriod[] | undefined) =>
  RECIPE_PERIODS.filter((p) => periods?.includes(p.id)).map((p) => p.label).join(", ");
