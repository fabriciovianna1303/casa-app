/**
 * Várias listas de mercado. grocery_items é o catálogo da casa (nome, setor, preço monitorado);
 * grocery_list_items diz quem está em cada lista, com quantidade, unidade e marcação daquela lista.
 * Para a tela, os dois viram um GroceryItem só (a lista aberta), então o resto do app não muda.
 */
import type { GroceryItem, GroceryListItem } from "./types";
import type { ItemPatch } from "./offline-list";

/** Campos que valem só para a lista aberta. */
const LIST_FIELDS = ["on_list", "checked", "checked_at", "quantity", "unit", "store_id"] as const;
/** Estes também ficam no catálogo, como a última quantidade usada. */
const CATALOG_ALSO = ["quantity", "unit"] as const;

/** Catálogo + participação na lista aberta → itens como a tela já espera. */
export function projectItems(catalog: GroceryItem[], members: GroceryListItem[], listId: string): GroceryItem[] {
  const byItem = new Map(members.filter((m) => m.list_id === listId).map((m) => [m.item_id, m]));
  return catalog.map((i) => {
    const m = byItem.get(i.id);
    if (!m) return { ...i, on_list: false, checked: false, checked_at: null };
    return { ...i, on_list: m.on_list, checked: m.checked, checked_at: m.checked_at, quantity: m.quantity ?? i.quantity, unit: m.unit ?? i.unit, store_id: m.store_id ?? null };
  });
}

/** Separa uma mudança em: o que vai para a lista aberta e o que vai para o catálogo. */
export function splitPatch(patch: ItemPatch): { list: Partial<GroceryListItem>; catalog: ItemPatch } {
  const list: Record<string, unknown> = {};
  const catalog: Record<string, unknown> = { ...patch };
  for (const k of LIST_FIELDS) {
    if (k in patch) {
      list[k] = (patch as Record<string, unknown>)[k];
      if (!(CATALOG_ALSO as readonly string[]).includes(k)) delete catalog[k];
    }
  }
  return { list: list as Partial<GroceryListItem>, catalog: catalog as ItemPatch };
}

/** Quantos itens a lista tem para comprar e quantos já estão no carrinho. */
export function listCounts(members: GroceryListItem[], listId: string) {
  let total = 0;
  let checked = 0;
  for (const m of members) {
    if (m.list_id !== listId || !m.on_list) continue;
    total++;
    if (m.checked) checked++;
  }
  return { total, checked };
}
