/** Tela Produtos do Mercado: passo da quantidade, quantidade inicial ao pôr na lista, filtro e total da lista. Código puro. */
import { estimateItem, type PaidRef } from "./projection";
import type { GroceryItem, StoreProduct } from "./types";

/** Quanto o − / + muda: 100 g/ml, meio kg/L, 1 unidade (ou pacote). */
export function qtyStep(unit: string | null | undefined): number {
  const u = (unit ?? "").trim().toLowerCase();
  if (u === "g" || u === "ml") return 100;
  if (u === "kg" || u === "l") return 0.5;
  return 1;
}

/** Ao pôr um produto na lista: a quantidade de sempre do item (ex.: 5 kg) ou 1. */
export function startQty(item: Pick<GroceryItem, "quantity" | "unit">): { quantity: number; unit: string | null } {
  const q = Number(item.quantity);
  return Number.isFinite(q) && q > 0 ? { quantity: q, unit: item.unit } : { quantity: 1, unit: item.unit };
}

export function stepQty(current: number | null, unit: string | null, dir: 1 | -1): number {
  const step = qtyStep(unit);
  const next = Math.round(((current ?? 0) + dir * step) * 100) / 100;
  return next < step / 2 ? 0 : next;
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Busca por nome, marca ou tipo; setor opcional. */
export function filterCatalog<T extends Pick<GroceryItem, "name" | "section_id"> & { preferred_brand?: string | null; variety?: string | null }>(
  items: T[],
  query: string,
  sectionId: string | null,
): T[] {
  const q = norm(query.trim());
  return items.filter(
    (i) =>
      (!sectionId || i.section_id === sectionId) &&
      (!q || norm(`${i.name} ${i.preferred_brand ?? ""} ${i.variety ?? ""}`).includes(q)),
  );
}

export type ListLine = { item_id: string; quantity: number | null; unit: string | null };

/** Total estimado da lista com o menor preço de cada item (itens sem preço contam à parte). */
export function listTotal(
  lines: ListLine[],
  priceOf: (itemId: string) => { best: StoreProduct | null; paid: PaidRef } | undefined,
): { total: number; priced: number; missing: number } {
  let total = 0;
  let priced = 0;
  let missing = 0;
  for (const l of lines) {
    const p = priceOf(l.item_id);
    const e = p ? estimateItem({ quantity: l.quantity, unit: l.unit }, p.best, p.paid) : null;
    if (e) {
      total += e.total;
      priced++;
    } else missing++;
  }
  return { total: Math.round(total * 100) / 100, priced, missing };
}
