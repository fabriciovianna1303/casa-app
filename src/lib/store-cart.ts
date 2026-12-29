/**
 * Um carrinho por mercado. Tudo começa no mesmo mercado (a base) e a pessoa muda produto por produto.
 * O app mostra a conta e o que daria para economizar; nunca troca nada sozinho. Código puro.
 */
import { hasBrand } from "../../supabase/functions/_shared/prices/lineup";
import { isFresh } from "../../supabase/functions/_shared/prices/match";
import { basketLines } from "./market-compare";
import { lowest } from "./prices";
import { estimateItem } from "./projection";
import type { GroceryItem, StoreProduct } from "./types";

type CartItem = Pick<GroceryItem, "id" | "name" | "quantity" | "unit" | "variety" | "preferred_brand">;

export type StoreOffer = {
  product: StoreProduct;
  /** O que se paga no caixa pela quantidade da lista (embalagens inteiras; a granel, o peso pedido). */
  pay: number;
  packs: number;
  /** Custo da mesma quantidade em todos os mercados; nulo quando o produto não é equivalente. */
  fair: number | null;
};
export type CartLine = { id: string; name: string; offers: Map<string, StoreOffer> };

/** A marca do segundo produto, quando é diferente da do primeiro. Em hortifrúti a marca não conta; sem marca, não dá para dizer. */
export function otherBrand(itemName: string, from: StoreProduct, to: StoreProduct): string | null {
  if (!from.brand?.trim() || !to.brand?.trim()) return null;
  const same = hasBrand(to, { product: itemName, brand: from.brand }) || hasBrand(from, { product: itemName, brand: to.brand });
  return same ? null : to.brand.trim();
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Para cada item, o produto e o preço em cada mercado que tem. */
export function cartLines(items: CartItem[], productsOf: (id: string) => StoreProduct[]): CartLine[] {
  const fair = basketLines(items, (i) => productsOf(i.id));
  return items.map((item, i) => {
    const products = productsOf(item.id);
    const offers = new Map<string, StoreOffer>();
    for (const storeId of new Set(products.map((p) => p.store_id))) {
      const same = fair[i].offers.get(storeId);
      // Sem equivalente neste mercado, o produto de lá continua disponível para escolha
      const product = products.find((p) => p.id === same?.productId) ?? lowest(products.filter((p) => p.store_id === storeId));
      const est = product ? estimateItem(item, product, null) : null;
      if (product && est) offers.set(storeId, { product, pay: est.total, packs: est.packs, fair: same?.cost ?? null });
    }
    return { id: item.id, name: item.name, offers };
  });
}

export type StoreTotal = { storeId: string; covered: number; total: number };

/** Quanto custaria tudo em cada mercado, do que tem mais produtos para o que tem menos. */
export function storeTotals(lines: CartLine[]): StoreTotal[] {
  const by = new Map<string, StoreTotal>();
  for (const l of lines) {
    for (const [storeId, o] of l.offers) {
      const t = by.get(storeId) ?? { storeId, covered: 0, total: 0 };
      t.covered++;
      t.total = r2(t.total + o.pay);
      by.set(storeId, t);
    }
  }
  return [...by.values()].sort((a, b) => b.covered - a.covered || a.total - b.total || a.storeId.localeCompare(b.storeId));
}

export type StoreCart = { storeId: string; items: { id: string; name: string; pay: number | null }[]; total: number; unpriced: number };
/** otherBrand: a marca do outro mercado, quando não é a mesma. */
export type Swap = { id: string; name: string; from: string; to: string; saving: number; otherBrand: string | null };
export type CartSplit = {
  /** O mercado onde tudo começa; nulo quando nenhum item tem preço. */
  base: string | null;
  storeOf: Map<string, string>;
  /** O mercado base primeiro; depois, do maior para o menor total. */
  carts: StoreCart[];
  total: number;
  priced: number;
  /** Itens sem preço no mercado escolhido, e onde há preço. */
  unpriced: { id: string; name: string; elsewhere: string[] }[];
  /** Itens com preço na escolha e também na base: a única comparação justa com "tudo no mesmo mercado". */
  versusBase: { saved: number; compared: number; onlyElsewhere: number };
  /** Trocas que pagam menos no caixa sem ser só por causa de uma embalagem menor. */
  swaps: Swap[];
  /** Total se todas as trocas fossem feitas. */
  bestTotal: number;
};

export function splitCart(lines: CartLine[], opts: { base?: string | null; choices?: ReadonlyMap<string, string> } = {}): CartSplit {
  const totals = storeTotals(lines);
  const base = opts.base ?? totals[0]?.storeId ?? null;
  const storeOf = new Map<string, string>();
  const carts = new Map<string, StoreCart>();
  const unpriced: CartSplit["unpriced"] = [];
  const swaps: Swap[] = [];
  const versusBase = { saved: 0, compared: 0, onlyElsewhere: 0 };
  let total = 0;
  if (base) {
    for (const l of lines) {
      const storeId = opts.choices?.get(l.id) ?? base;
      storeOf.set(l.id, storeId);
      const cart = carts.get(storeId) ?? { storeId, items: [], total: 0, unpriced: 0 };
      carts.set(storeId, cart);
      const mine = l.offers.get(storeId);
      cart.items.push({ id: l.id, name: l.name, pay: mine?.pay ?? null });
      if (!mine) {
        cart.unpriced++;
        unpriced.push({ id: l.id, name: l.name, elsewhere: [...l.offers.keys()] });
        continue;
      }
      cart.total = r2(cart.total + mine.pay);
      total = r2(total + mine.pay);
      const atBase = l.offers.get(base);
      if (atBase) {
        versusBase.compared++;
        versusBase.saved = r2(versusBase.saved + atBase.pay - mine.pay);
      } else versusBase.onlyElsewhere++;

      let best: Swap | null = null;
      for (const [to, o] of l.offers) {
        const saving = r2(mine.pay - o.pay);
        if (to === storeId || saving < 0.01 || mine.fair == null || o.fair == null || o.fair >= mine.fair) continue;
        if (!best || saving > best.saving) best = { id: l.id, name: l.name, from: storeId, to, saving, otherBrand: otherBrand(l.name, mine.product, o.product) };
      }
      if (best) swaps.push(best);
    }
  }
  swaps.sort((a, b) => b.saving - a.saving || a.name.localeCompare(b.name, "pt-BR"));
  return {
    base,
    storeOf,
    carts: [...carts.values()].sort((a, b) => Number(b.storeId === base) - Number(a.storeId === base) || b.total - a.total),
    total,
    priced: lines.length && base ? lines.length - unpriced.length : 0,
    unpriced,
    versusBase,
    swaps,
    bestTotal: r2(total - swaps.reduce((s, x) => s + x.saving, 0)),
  };
}

export type StoreReference = {
  /** O mercado do preço mostrado: o de referência ou, sem ele, o mais barato na mesma quantidade. */
  storeId: string | null;
  /** O produto de lá; nulo quando não há preço. */
  offer: StoreOffer | null;
  /** Mercados com produto equivalente, contando este. */
  compared: number;
  /** O mercado que sai mais barato na mesma quantidade, quanto por cento, e a marca de lá quando é outra. */
  cheaper: { storeId: string; pct: number; otherBrand: string | null } | null;
  /** Comparado com pelo menos mais um mercado, e nenhum sai mais barato. */
  isLowest: boolean;
};

/** O preço de um item em um mercado (nulo = o mais barato na mesma quantidade), e como ele fica perto dos outros. */
export function storeReference(line: CartLine | undefined, wanted: string | null): StoreReference {
  const fair = [...(line?.offers ?? [])].flatMap(([storeId, o]) => (o.fair ? [{ storeId, offer: o, fair: o.fair }] : [])).sort((a, b) => a.fair - b.fair);
  const storeId = wanted ?? fair[0]?.storeId ?? null;
  const offer = (storeId && line?.offers.get(storeId)) || null;
  if (!line || !offer?.fair) return { storeId, offer, compared: 0, cheaper: null, isLowest: false };
  const best = fair[0];
  const pct = Math.round((1 - best.fair / offer.fair) * 1000) / 10;
  const cheaper = pct > 0 ? { storeId: best.storeId, pct, otherBrand: otherBrand(line.name, offer.product, best.offer.product) } : null;
  return { storeId, offer, compared: fair.length, cheaper, isLowest: fair.length > 1 && !cheaper };
}

/** Sabidamente da mesma marca. Em hortifrúti a marca não conta; sem marca informada, não dá para afirmar. */
const sameBrand = (itemName: string, a: StoreProduct, b: StoreProduct) =>
  isFresh(itemName) || (!!a.brand?.trim() && !!b.brand?.trim() && otherBrand(itemName, a, b) === null);

export type Spread = { diff: number; low: string; high: string; /** As marcas do menor e do maior, quando são diferentes. */ brands: { low: string; high: string } | null };

/**
 * Quanto muda, na mesma quantidade, entre o mercado mais barato e o mais caro; nulo sem dois mercados comparáveis.
 * Com onlySameBrand, a maior diferença entre dois mercados que têm a mesma marca.
 */
export function storeSpread(line: CartLine | undefined, onlySameBrand = false): Spread | null {
  if (!line) return null;
  const fair = [...line.offers].flatMap(([storeId, o]) => (o.fair ? [{ storeId, fair: o.fair, product: o.product }] : [])).sort((a, b) => a.fair - b.fair);
  let best: Spread | null = null;
  for (const [i, low] of fair.entries()) {
    const high = fair.slice(i + 1).findLast((h) => !onlySameBrand || sameBrand(line.name, low.product, h.product));
    const diff = high ? r2(high.fair - low.fair) : 0;
    if (!high || diff <= (best?.diff ?? 0)) continue;
    const other = otherBrand(line.name, high.product, low.product);
    best = { diff, low: low.storeId, high: high.storeId, brands: other ? { low: other, high: high.product.brand!.trim() } : null };
  }
  return best;
}
