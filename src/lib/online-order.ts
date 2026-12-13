/** Lista de compra online de uma loja: o produto vinculado de cada item e quantas unidades pôr no carrinho. Código puro. */
import type { GroceryItem, StoreProduct } from "./types";

export type OrderLine = { item: GroceryItem; product: StoreProduct; quantity: number };

/** "3 un" → 3 embalagens; "5 kg" é o tamanho da embalagem → 1. */
const COUNT = /^(un|und|unid|unidade|unidades|pct|pacote|pacotes|cx|caixa|caixas|lata|latas|garrafa|garrafas|bandeja|bandejas)$/i;

export function cartQuantity(item: Pick<GroceryItem, "quantity" | "unit">): number {
  const q = Number(item.quantity);
  if (!Number.isFinite(q) || q <= 0) return 1;
  if (!item.unit || COUNT.test(item.unit.trim())) return Math.max(1, Math.min(99, Math.round(q)));
  return 1;
}

export function orderFor(items: GroceryItem[], productsOf: (itemId: string) => StoreProduct[], storeId: string) {
  const lines: OrderLine[] = [];
  const missing: GroceryItem[] = [];
  for (const item of items) {
    if (!item.on_list || item.checked) continue;
    const mine = productsOf(item.id).filter((p) => p.store_id === storeId);
    // Com mais de um vinculado na loja, o mais barato disponível
    const product =
      mine.filter((p) => p.last_available !== false && p.last_price != null).sort((a, b) => Number(a.last_price) - Number(b.last_price))[0] ?? mine[0];
    if (product) lines.push({ item, product, quantity: cartQuantity(item) });
    else missing.push(item);
  }
  const total = Math.round(lines.reduce((s, l) => s + (l.product.last_price != null ? Number(l.product.last_price) * l.quantity : 0), 0) * 100) / 100;
  return { lines, missing, total };
}
