/** Contas das quatro páginas do Mercado: situação do produto, economia ao dividir, queda de preço e notas por mês. Código puro. */
import type { CartLine, StoreOffer } from "./store-cart";
import { compareWithPaid, parsePack, unitPrice, type Comparison, type Pack } from "./prices";
import type { StoreProduct } from "./types";

export type Status = "ok" | "similar" | "out";
export const STATUS_TEXT: Record<Status, string> = { ok: "Disponível", similar: "Similar", out: "Indisponível" };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Produto que dá para comprar agora: com preço e não esgotado. */
export const isLive = (p: StoreProduct) => p.last_price != null && p.last_available !== false;

/** Similar que a casa aceitou conta como o produto certo. */
export const statusOf = (offer: Pick<StoreOffer, "product"> | null | undefined): Status => (!offer ? "out" : offer.product.is_similar && !offer.product.accepted ? "similar" : "ok");

/** O mercado mais barato entre os pedidos; um similar só entra quando nenhum deles tem o produto da casa. */
export function cheapestStore(line: CartLine | undefined, stores: string[]): string | null {
  const has = stores.flatMap((id) => {
    const o = line?.offers.get(id);
    return o ? [{ id, o }] : [];
  });
  const same = has.filter((x) => statusOf(x.o) === "ok");
  return (same.length ? same : has).sort((a, b) => a.o.pay - b.o.pay)[0]?.id ?? null;
}

/**
 * O mercado de cada item entre os pedidos (um ou dois). Escolha em outro mercado vale o primeiro pedido.
 * Mercado sem o produto não passa o item para outro: ele fica sem preço, e a pessoa decide.
 */
export function assignStores(ids: string[], stores: string[], choices: ReadonlyMap<string, string>): Map<string, string> {
  if (!stores.length) return new Map();
  return new Map(ids.map((id) => {
    const wanted = choices.get(id);
    return [id, wanted && stores.includes(wanted) ? wanted : stores[0]];
  }));
}

type Priced = Pick<StoreProduct, "name" | "last_price" | "pack_qty" | "pack_unit">;
const packOfProduct = (p: Priced): Pack | null => (p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : parsePack(p.name));

/** Diferença entre dois preços. per: a conta é por kg, L ou unidade, porque as embalagens têm tamanhos diferentes. */
export type Gap = { diff: number; pct: number; per: string | null };
const gap = (price: number, base: number, per: string | null): Gap | null => (base > 0 ? { diff: r2(price - base), pct: Math.round(((price - base) / base) * 1000) / 10, per } : null);

/** Quanto cada um custa por kg, L ou unidade, só quando os tamanhos são conhecidos e diferentes. */
function perUnit(a: Priced, b: Priced) {
  const [x, y] = [packOfProduct(a), packOfProduct(b)];
  if (!x || !y || x.unit !== y.unit || Math.abs(x.qty - y.qty) < 0.001) return null;
  const [u, v] = [unitPrice(Number(a.last_price), x), unitPrice(Number(b.last_price), y)];
  return u && v && u.per === v.per ? { a: u.value, b: v.value, per: u.per } : null;
}

/** Quanto o produto está acima (+) ou abaixo (−) do que serve de base; com embalagens diferentes, na mesma medida. */
export function gapTo(product: Priced, base: Priced): Gap | null {
  if (product.last_price == null || base.last_price == null) return null;
  const u = perUnit(product, base);
  return u ? gap(u.a, u.b, u.per) : gap(Number(product.last_price), Number(base.last_price), null);
}

export type StoreGap = { cheaper: "a" | "b" | null; diff: number; pct: number };
const cheaperOf = (a: number, b: number): StoreGap => ({ cheaper: Math.abs(a - b) < 0.005 ? null : a < b ? "a" : "b", diff: r2(Math.abs(a - b)), pct: Math.max(a, b) > 0 ? Math.round((Math.abs(a - b) / Math.max(a, b)) * 1000) / 10 : 0 });

/** Qual dos dois mercados está mais barato, em reais e em porcentagem do mais caro. unit: a mesma conta por kg, L ou unidade, se os pesos são diferentes. */
export function storeGap(a: Priced, b: Priced): (StoreGap & { unit: (StoreGap & { per: string }) | null }) | null {
  if (a.last_price == null || b.last_price == null) return null;
  const u = perUnit(a, b);
  return { ...cheaperOf(Number(a.last_price), Number(b.last_price)), unit: u ? { ...cheaperOf(u.a, u.b), per: u.per } : null };
}

/** Quanto custam, em cada um dos dois mercados e no menor de cada, os itens que os dois têm. */
export function comparePair(lines: CartLine[], a: string, b: string) {
  const both = lines.filter((l) => l.offers.has(a) && l.offers.has(b));
  const sum = (pick: (l: CartLine) => string) => r2(both.reduce((s, l) => s + l.offers.get(pick(l))!.pay, 0));
  return { count: both.length, a: sum(() => a), b: sum(() => b), best: sum((l) => cheapestStore(l, [a, b])!) };
}

export type Savings = { base: string | null; counted: number; combos: { stores: string[]; total: number }[]; saved: number };

/** Economia ao dividir a lista em até 3 mercados. Só entram itens com preço no mercado base, para a conta comparar o mesmo carrinho. */
export function splitSavings(lines: CartLine[], stores: string[], wantedBase: string | null, withSimilar: boolean): Savings {
  const price = (l: CartLine, id: string) => {
    const o = l.offers.get(id);
    return o && (withSimilar || statusOf(o) === "ok") ? o.pay : null;
  };
  const covered = (id: string) => lines.filter((l) => price(l, id) != null).length;
  const base = wantedBase && stores.includes(wantedBase) ? wantedBase : ([...stores].sort((a, b) => covered(b) - covered(a))[0] ?? null);
  if (!base) return { base: null, counted: 0, combos: [], saved: 0 };
  const counted = lines.filter((l) => price(l, base) != null);
  const cost = (ids: string[]) => r2(counted.reduce((s, l) => s + Math.min(...ids.map((id) => price(l, id) ?? Infinity)), 0));
  const combos = [{ stores: [base], total: cost([base]) }];
  while (combos.length < 3) {
    const last = combos[combos.length - 1];
    const next = stores
      .filter((id) => !last.stores.includes(id))
      .map((id) => ({ stores: [...last.stores, id], total: cost([...last.stores, id]) }))
      .sort((a, b) => a.total - b.total)[0];
    // Mais um mercado só vale a visita se baixar o total
    if (!next || next.total > last.total - 0.01) break;
    combos.push(next);
  }
  return { base, counted: counted.length, combos, saved: r2(combos[0].total - combos[combos.length - 1].total) };
}

/** Diferença entre o mais caro e o mais barato, só entre produtos que não são similares. */
export function equalSpread(line: CartLine | undefined, stores: string[]): number {
  const pays = stores.flatMap((id) => {
    const o = line?.offers.get(id);
    return o && statusOf(o) === "ok" ? [o.pay] : [];
  });
  return pays.length > 1 ? r2(Math.max(...pays) - Math.min(...pays)) : 0;
}

const saoPauloDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);

/** Começo de ontem e de hoje em São Paulo. */
export function yesterdayWindow(now = new Date()): { from: string; to: string } {
  const start = (d: Date) => new Date(`${saoPauloDay(d)}T00:00:00-03:00`).toISOString();
  return { from: start(new Date(now.getTime() - 86400000)), to: start(now) };
}

/** Preço de ontem quando o de hoje é menor; preço que ainda não foi consultado hoje não conta como queda. */
export function droppedFrom(product: Pick<StoreProduct, "id" | "last_price" | "last_checked_at">, yesterday: ReadonlyMap<string, number>, todayStart: string): number | null {
  const was = yesterday.get(product.id);
  if (was == null || product.last_price == null || !product.last_checked_at || Date.parse(product.last_checked_at) < Date.parse(todayStart)) return null;
  return Number(product.last_price) < was - 0.004 ? was : null;
}

export type ReferencePaid = { price: number; pack: Pack | null };

/** Quanto o produto de hoje está mais caro ou mais barato que na nota, na mesma quantidade. */
export const againstReference = (product: StoreProduct, ref: ReferencePaid | undefined): Comparison | null => (ref ? compareWithPaid(product, ref) : null);

type Note = { id: string; issued_at: string; total: number | null; reference_at?: string | null };

/** A nota marcada por último; sem nenhuma marcada, a compra mais recente. */
export function referenceNote<T extends Note>(notes: T[]): T | null {
  const marked = notes.filter((n) => n.reference_at).sort((a, b) => Date.parse(b.reference_at!) - Date.parse(a.reference_at!));
  return marked[0] ?? [...notes].sort((a, b) => b.issued_at.localeCompare(a.issued_at))[0] ?? null;
}

export function notesByMonth<T extends Note>(notes: T[]): { year: string; total: number; months: { key: string; total: number; notes: T[] }[] }[] {
  const years = new Map<string, Map<string, T[]>>();
  for (const n of [...notes].sort((a, b) => b.issued_at.localeCompare(a.issued_at))) {
    const [year, key] = [n.issued_at.slice(0, 4), n.issued_at.slice(0, 7)];
    const months = years.get(year) ?? new Map<string, T[]>();
    years.set(year, months);
    months.set(key, [...(months.get(key) ?? []), n]);
  }
  const sum = (list: T[]) => r2(list.reduce((s, n) => s + Number(n.total ?? 0), 0));
  return [...years].map(([year, months]) => ({
    year,
    total: sum([...months.values()].flat()),
    months: [...months].map(([key, list]) => ({ key, total: sum(list), notes: list })),
  }));
}
