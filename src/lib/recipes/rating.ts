import type { Recipe } from "../types";

/** "4,5" */
export const ratingText = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const starsText = (n: number) => `${ratingText(n)} ${n > 0 && n <= 1 ? "estrela" : "estrelas"}`;

/** Posição do toque na fileira (0 a 1) → nota: metade esquerda da estrela vale meia, metade direita vale inteira */
export const ratingAt = (ratio: number) => (ratio <= 0 ? 0 : Math.min(5, Math.ceil(ratio * 10) / 2));

/** Filtro da tela: "" (todas), "sem" (sem avaliação) ou a nota mínima ("4.5") */
export function filterByRating<T extends Pick<Recipe, "rating">>(recipes: T[], filter: string): T[] {
  if (!filter) return recipes;
  if (filter === "sem") return recipes.filter((r) => r.rating == null);
  const min = Number(filter);
  return recipes.filter((r) => r.rating != null && Number(r.rating) >= min);
}

export const RATING_FILTERS = [
  { id: "", label: "Todas as notas" },
  { id: "5", label: "5 estrelas" },
  ...[4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5].map((n) => ({ id: String(n), label: `${ratingText(n)} ou mais` })),
  { id: "0", label: "Todas as avaliadas" },
  { id: "sem", label: "Sem avaliação" },
];
