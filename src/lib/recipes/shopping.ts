import { UNITS } from "../grocery";
import { normText } from "./search";

export type ShopLine = { item: string; scaled: number | null; unit: string | null };
export type ShopItem = { name: string; quantity: number | null; unit: string | null };
/** O que o banco fez com cada item (ver add_recipe_items_to_list) */
export type ShopResult = { name: string; status: "added" | "summed" | "kept" };

/** "Ovos" e "ovo", "limões" e "limão" são o mesmo item no mercado */
export const itemKey = (name: string) =>
  normText(name)
    .split(/\s+/)
    .map((w) => {
      if (w.length < 4 || !w.endsWith("s")) return w === "ovo" ? "ovo" : w;
      if (/(oes|aes)$/.test(w)) return w.slice(0, -3) + "ao";
      if (/ns$/.test(w)) return w.slice(0, -2) + "m";
      if (/(r|z)es$/.test(w)) return w.slice(0, -2);
      if (/[aeou]is$/.test(w)) return w.slice(0, -2) + "l";
      return w.slice(0, -1);
    })
    .join(" ");

/**
 * Ingredientes → itens do mercado. Usa o nome que a casa já tem no catálogo e só leva a quantidade que faz sentido
 * comprar: "2 xícaras de farinha" vira "Farinha"; "3 ovos" vira "Ovos, 3 un".
 */
export function toShopItems(lines: ShopLine[], catalog: string[]): ShopItem[] {
  const known = new Map(catalog.map((n) => [itemKey(n), n]));
  return lines.map((l) => {
    const item = l.item.trim();
    const name = known.get(itemKey(item)) ?? item.charAt(0).toUpperCase() + item.slice(1);
    // Repetidos dentro da própria receita (ovos na massa e no recheio) precisam do mesmo nome para somar
    known.set(itemKey(item), name);
    const raw = l.unit?.trim().toLowerCase() ?? "";
    const unit = raw ? (UNITS[raw] ?? null) : "un";
    const shop = l.scaled != null && l.scaled > 0 && unit != null;
    return { name, quantity: shop ? Math.round(l.scaled! * 100) / 100 : null, unit: shop ? unit : null };
  });
}

/** "5 ingredientes foram para “Lista atual”. 2 somaram com o que já estava lá." */
export function shopMessage(results: ShopResult[], listName: string): string {
  const n = results.length;
  const summed = results.filter((r) => r.status === "summed").length;
  const kept = [...new Set(results.filter((r) => r.status === "kept").map((r) => r.name))];
  return [
    `${n} ${n === 1 ? "ingrediente foi" : "ingredientes foram"} para “${listName}”.`,
    summed ? `${summed} ${summed === 1 ? "somou" : "somaram"} com o que já estava lá.` : "",
    kept.length ? `Confira a quantidade de ${kept.join(", ")}: já ${kept.length === 1 ? "estava" : "estavam"} na lista em outra unidade.` : "",
  ].filter(Boolean).join(" ");
}
