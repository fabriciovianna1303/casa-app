/** Contas do modo mercado: preço de cada item na loja escolhida e quanto já está no carrinho. Código puro. */
import { lowest } from "./prices";
import { estimateItem, type ItemEstimate, type PaidRef } from "./projection";
import type { GroceryItem, StoreProduct } from "./types";

type PriceInfo = { products: StoreProduct[]; paid: PaidRef | null };

/** Estimativa do item: no menor preço entre as lojas (`storeId` nulo) ou só na loja escolhida. */
export function estimateAt(item: Pick<GroceryItem, "quantity" | "unit">, info: PriceInfo | undefined, storeId: string | null): ItemEstimate | null {
  if (!info) return null;
  const pool = storeId ? info.products.filter((p) => p.store_id === storeId) : info.products;
  const best = lowest(pool);
  // Loja escolhida sem o produto: não inventa preço (cai no último pago só no modo "menor preço")
  return estimateItem(item, best, storeId ? null : info.paid);
}

export function cartTotals(items: GroceryItem[], infoOf: (id: string) => PriceInfo | undefined, storeId: string | null) {
  let inCart = 0;
  let left = 0;
  let unpriced = 0;
  for (const it of items) {
    if (!it.on_list) continue;
    const e = estimateAt(it, infoOf(it.id), storeId);
    if (!e) {
      if (!it.checked) unpriced++;
      continue;
    }
    if (it.checked) inCart += e.total;
    else left += e.total;
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { inCart: r(inCart), left: r(left), unpriced };
}
