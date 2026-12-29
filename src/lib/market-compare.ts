/**
 * Qual mercado está mais barato: a mesma cesta em todos, ou seja, só os itens que todos os mercados comparados têm.
 * Código puro. Serve para a lista (produtos ligados a cada loja) e para uma compra do cupom (preços de hoje).
 */
import type { Difference } from "../../supabase/functions/_shared/prices/match";
import { lineUp, type Entry, type Option } from "../../supabase/functions/_shared/prices/lineup";
import { unitPrice, type Pack, type UnitPrice } from "../../supabase/functions/_shared/prices/units";
import { searchTerms, wantedPack } from "../../supabase/functions/_shared/prices/pick";
import type { GroceryItem, StoreProduct } from "./types";

/** Um item num mercado: quanto custa a quantidade da lista e o que muda em relação à base (vazio = idêntico). */
export type Offer = { cost: number; differences: string[]; product?: string; productId?: string; shelfPrice?: number; unit?: UnitPrice | null; checkedAt?: string | null };
export type BasketLine = {
  id: string;
  name: string;
  /** Marca e tipo que a casa prefere (em geral, os do cupom). */
  wanted?: string;
  base?: string;
  offers: Map<string, Offer>;
};

export type BasketStore = {
  storeId: string;
  /** Itens da lista que este mercado tem, na cesta ou não. */
  covered: number;
  total: number;
  /** Itens da cesta em que o produto daqui é só parecido com a base. */
  similar: number;
};
export type Basket = {
  /** Mercados comparados, do menor para o maior total. */
  stores: BasketStore[];
  /** Itens que entram na conta: todos os mercados comparados têm. */
  lines: BasketLine[];
  /** Fora da conta e em quais mercados comparados faltou. */
  left: { line: BasketLine; missingIn: string[] }[];
  /** Mercados fora da comparação: pela regra dos poucos itens ou por escolha da pessoa. */
  out: { storeId: string; covered: number; reason: "few" | "chosen" }[];
  /** Mais barato; null quando não há cesta ou dois mercados empatam. */
  winner: string | null;
  /** Itens da cesta com produto idêntico em todos os mercados comparados. */
  identical: number;
};

/** Mercado com menos da metade dos itens do mais completo fica fora: encolheria a cesta de todos. */
export const MIN_COVERAGE = 0.5;
/** Diferença menor que 1% do total é empate. */
export const TIE = 0.01;

export type BasketOptions = {
  /** Escolha da pessoa por mercado: true entra mesmo com poucos itens; false fica fora. */
  choice?: Record<string, boolean>;
  /** Só itens idênticos em todos os mercados. */
  onlyIdentical?: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function compareBasket(all: BasketLine[], opts: BasketOptions = {}): Basket {
  const covered = new Map<string, number>();
  for (const l of all) for (const id of l.offers.keys()) covered.set(id, (covered.get(id) ?? 0) + 1);
  const choice = opts.choice ?? {};
  // A régua é o mais completo entre os que a pessoa não tirou
  const most = Math.max(0, ...[...covered].filter(([id]) => choice[id] !== false).map(([, n]) => n));
  const out: Basket["out"] = [];
  const ids: string[] = [];
  for (const [storeId, n] of covered) {
    if (choice[storeId] === false) out.push({ storeId, covered: n, reason: "chosen" });
    else if (choice[storeId] !== true && n < most * MIN_COVERAGE) out.push({ storeId, covered: n, reason: "few" });
    else ids.push(storeId);
  }

  const same = (l: BasketLine) => ids.every((id) => !l.offers.get(id)!.differences.length);
  const lines: BasketLine[] = [];
  const left: Basket["left"] = [];
  for (const line of all) {
    const missingIn = ids.filter((id) => !line.offers.has(id));
    if (!missingIn.length && ids.length && (!opts.onlyIdentical || same(line))) lines.push(line);
    else left.push({ line, missingIn });
  }
  const stores = ids
    .map((storeId) => {
      const offers = lines.map((l) => l.offers.get(storeId)!);
      return { storeId, covered: covered.get(storeId)!, total: r2(offers.reduce((s, o) => s + o.cost, 0)), similar: offers.filter((o) => o.differences.length).length };
    })
    .sort((a, b) => a.total - b.total || a.storeId.localeCompare(b.storeId));
  const [first, second] = stores;
  const winner = lines.length && second && second.total - first.total >= second.total * TIE ? first.storeId : null;
  return { stores, lines, left, out: out.sort((a, b) => b.covered - a.covered), winner, identical: lines.filter(same).length };
}

/** Quantos itens a cesta teria sem este mercado (mostra quem está encolhendo a comparação). */
export function basketWithout(all: BasketLine[], storeId: string, opts: BasketOptions = {}): number {
  return compareBasket(all, { ...opts, choice: { ...opts.choice, [storeId]: false } }).lines.length;
}

// ---------- Da lista de compras para as linhas da cesta ----------

type ListItem = Pick<GroceryItem, "id" | "name" | "quantity" | "unit" | "variety" | "preferred_brand">;
type Linked = Option & { source: StoreProduct };

const DOZEN = /^(dz|d[uú]zias?)$/i;

/** Quanto custa a quantidade da lista: "200 g" é proporcional; "2 un" são duas embalagens do tamanho da base. */
function costFor(item: ListItem, entry: Entry<Linked>, base: Pack | null): number {
  const q = Number(item.quantity);
  const want = wantedPack(item.quantity, item.unit);
  if (want && base && want.unit === base.unit) return r2((entry.comparable / base.qty) * want.qty);
  const count = Number.isFinite(q) && q > 0 && !want ? q : 1;
  if (DOZEN.test(item.unit ?? "") && base?.unit === "un") return r2((entry.comparable / base.qty) * count * 12);
  return r2(entry.comparable * count);
}

export const differenceTexts = (d: Difference[]) => d.map((x) => x.text);

/** As linhas da comparação: para cada item, o produto equivalente em cada mercado. Sem equivalente, o mercado fica sem o item. */
export function basketLines(items: ListItem[], productsOf: (item: ListItem) => StoreProduct[]): BasketLine[] {
  return items.map((item) => {
    const byStore = new Map<string, Linked[]>();
    for (const p of productsOf(item)) {
      const pack = p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : null;
      const option: Linked = {
        name: p.name, brand: p.brand, ean: p.ean ?? null, pack, source: p, pinned: !p.auto,
        price: p.last_price == null ? null : Number(p.last_price), available: p.last_available !== false,
      };
      byStore.set(p.store_id, [...(byStore.get(p.store_id) ?? []), option]);
    }
    const found = lineUp(byStore, { product: searchTerms(item.name, null), variety: item.variety, brand: item.preferred_brand });
    const offers = new Map<string, Offer>();
    for (const [storeId, e] of found?.stores ?? []) {
      offers.set(storeId, {
        cost: costFor(item, e, found!.basePack),
        differences: differenceTexts(e.match.differences),
        product: e.option.name,
        productId: e.option.source.id,
        shelfPrice: e.option.price!,
        unit: unitPrice(e.option.price, e.pack),
        checkedAt: e.option.source.last_checked_at,
      });
    }
    return { id: item.id, name: item.name, wanted: [item.preferred_brand, item.variety].filter(Boolean).join(" · ") || undefined, base: found?.base.name, offers };
  });
}
