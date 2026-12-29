// Comparativo de uma compra: o que foi pago no dia × o preço de hoje do mesmo produto (mesma marca e tamanho).
// Código puro (sem rede): recebe as compras do cupom e as cotações salvas pela função "precos" (action "compare").
// O preço de hoje já vem comparável: do kg (a granel) ou de uma embalagem do tamanho comprado (basis diz como).
import type { BasketLine } from "./market-compare";
import { isFee, missingForCompare, type Basis } from "../../supabase/functions/_shared/prices/compare";

export type ComparePurchase = {
  id: string;
  item_name: string;
  receipt_name: string | null;
  brand: string | null;
  variety: string | null;
  pack_qty: number | null;
  pack_unit: "g" | "ml" | "un" | null;
  /** Preço de uma embalagem (ou do kg, quando a granel). */
  price_paid: number;
  quantity: number | null;
  unit: string | null;
};

export type Quote = {
  purchase_id: string;
  store_id: string;
  name: string | null;
  brand: string | null;
  price: number | null;
  list_price: number | null;
  on_sale: boolean;
  url: string | null;
  basis: Basis | null;
  note: string | null;
  /** O que muda em relação ao comprado: vazio é idêntico; null é cotação antiga, sem classificação. */
  differences?: string[] | null;
  checked_at: string;
};

export type ItemComparison = {
  purchase: ComparePurchase;
  qty: number;
  paidTotal: number;
  /** Mesmo produto hoje na loja da compra. */
  sameStore: Quote | null;
  /** O mais barato hoje entre as lojas da casa; com produto idêntico em alguma, só entre os idênticos. */
  cheapest: Quote | null;
  /** Diferença do preço unitário de hoje (no mais barato) para o pago: +0,12 = 12% mais caro hoje. */
  change: number | null;
  /** Já buscado em alguma loja (mesmo sem achar igual). */
  checked: boolean;
  /** Comprado a granel: preços são do kg. */
  byWeight: boolean;
  /** Taxa (entrega, sacola): fica fora do comparativo. */
  fee: boolean;
  /** O que falta para comparar (a pessoa completa na tela). */
  missing: "brand" | "size" | "brand_size" | null;
};

export type ReceiptComparison = {
  items: ItemComparison[];
  /** Itens achados hoje em alguma loja nas mesmas condições. */
  found: number;
  /** Pago por esses itens no dia (para comparar o mesmo conjunto). */
  paidFound: number;
  /** Os mesmos itens hoje, cada um na loja mais barata. */
  cheapestToday: number;
  /** Os mesmos itens hoje na loja da compra (só os achados lá). */
  sameStore: { found: number; paid: number; today: number } | null;
  /** Itens que dá para comparar, com o preço de hoje em cada loja: base do ranking de mercados. */
  lines: BasketLine[];
};

/** Só parecido com o comprado? Cotação antiga, sem classificação, conta como parecida: na dúvida, não é idêntico. */
export const isSimilar = (q: Quote) => quoteDifferences(q).length > 0;
export function quoteDifferences(q: Quote): string[] {
  if (q.differences) return q.differences;
  return [q.note ?? "comparação antiga: toque em Atualizar"];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Quantidade que multiplica o preço: embalagens, ou kg quando a granel. */
export function qtyOf(p: ComparePurchase): number {
  const q = Number(p.quantity);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

export function compareReceipt(purchases: ComparePurchase[], quotes: Quote[], purchaseStoreId: string | null): ReceiptComparison {
  const byPurchase = new Map<string, Quote[]>();
  for (const q of quotes) byPurchase.set(q.purchase_id, [...(byPurchase.get(q.purchase_id) ?? []), q]);

  const items: ItemComparison[] = purchases.map((p) => {
    const qs = byPurchase.get(p.id) ?? [];
    const priced = qs.filter((q) => q.price != null && q.price > 0);
    const identical = priced.filter((q) => !isSimilar(q));
    const cheapest = (identical.length ? identical : [...priced]).sort((a, b) => a.price! - b.price! || a.store_id.localeCompare(b.store_id))[0] ?? null;
    const sameStore = purchaseStoreId ? (priced.find((q) => q.store_id === purchaseStoreId) ?? null) : null;
    const qty = qtyOf(p);
    const paid = Number(p.price_paid);
    const pack = p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : null;
    const byWeight = !pack && /^(kg|g)$/i.test(p.unit ?? "");
    const fee = isFee(p.item_name) || isFee(p.receipt_name ?? "");
    return {
      purchase: p,
      qty,
      paidTotal: r2(paid * qty),
      sameStore,
      cheapest,
      change: cheapest && paid > 0 ? Math.round(((cheapest.price! - paid) / paid) * 1000) / 1000 : null,
      checked: qs.length > 0,
      byWeight,
      fee,
      missing: fee ? null : missingForCompare({ product: p.item_name, brand: p.brand, pack, byWeight }),
    };
  });

  const found = items.filter((i) => i.cheapest);
  const inSame = items.filter((i) => i.sameStore);
  const lines = items
    .filter((i) => !i.fee)
    .map((i) => ({
      id: i.purchase.id,
      name: i.purchase.item_name,
      offers: new Map(
        (byPurchase.get(i.purchase.id) ?? [])
          .filter((q) => q.price != null && q.price > 0)
          .map((q) => [q.store_id, { cost: r2(q.price! * i.qty), differences: quoteDifferences(q), product: q.name ?? undefined, checkedAt: q.checked_at }]),
      ),
    }));
  return {
    items,
    found: found.length,
    paidFound: r2(found.reduce((s, i) => s + i.paidTotal, 0)),
    cheapestToday: r2(found.reduce((s, i) => s + i.cheapest!.price! * i.qty, 0)),
    sameStore: purchaseStoreId
      ? { found: inSame.length, paid: r2(inSame.reduce((s, i) => s + i.paidTotal, 0)), today: r2(inSame.reduce((s, i) => s + i.sameStore!.price! * i.qty, 0)) }
      : null,
    lines,
  };
}

/** +12% / −5% / igual */
export function changeLabel(change: number | null): string {
  if (change == null) return "";
  if (Math.abs(change) < 0.005) return "igual";
  const pct = Math.round(Math.abs(change) * 100);
  return `${change > 0 ? "+" : "−"}${pct || "<1"}%`;
}
