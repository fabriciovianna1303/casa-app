/**
 * Quanto a lista deve custar: para cada item, o menor preço atual entre as lojas (ou, sem ele, o último preço pago)
 * vezes quantas embalagens a lista pede. Só fatos e contas; nada de "compre agora".
 */
import { parsePack, type Pack } from "../../supabase/functions/_shared/prices/units";
import { lowest } from "./prices";
import type { GroceryItem, StoreProduct } from "./types";

export type PaidRef = { price: number; pack?: Pack | null } | null;
export type ItemEstimate = { total: number; unitPrice: number; packs: number; source: "loja" | "pago"; pack: Pack | null };

const COUNT_UNITS = new Set(["", "un", "und", "unid", "unidade", "unidades", "pc", "pct", "pacote", "pacotes", "cx", "caixa", "lata", "latas", "garrafa", "garrafas", "fardo", "dz", "duzia", "dúzia"]);

/** "5 kg" pedidos na lista → { 5000, g }; "2 un" → null (é contagem, não tamanho). */
function wantedAmount(quantity: number | null, unit: string | null): Pack | null {
  if (!quantity || !unit) return null;
  const p = parsePack(`${String(quantity).replace(".", ",")} ${unit}`);
  return p && p.unit !== "un" ? p : null;
}

/** Quantas embalagens levar: contagem direta; peso/volume dividido pelo tamanho da embalagem (arredonda para cima). */
export function packsNeeded(quantity: number | null, unit: string | null, pack: Pack | null): number {
  const q = quantity != null && quantity > 0 ? Number(quantity) : null;
  const u = (unit ?? "").trim().toLowerCase();
  if (!q) return 1;
  if (u === "dz" || u === "duzia" || u === "dúzia") return pack?.unit === "un" && pack.qty >= 12 ? Math.ceil((q * 12) / pack.qty) : q;
  if (COUNT_UNITS.has(u)) return q;
  const want = wantedAmount(q, u);
  if (want && pack && pack.unit === want.unit) return Math.max(1, Math.ceil(want.qty / pack.qty - 0.001));
  return 1;
}

const packOf = (p: StoreProduct): Pack | null => (p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : parsePack(p.name));

export function estimateItem(item: Pick<GroceryItem, "quantity" | "unit">, best: StoreProduct | null, paid: PaidRef): ItemEstimate | null {
  if (best?.last_price != null) {
    const pack = packOf(best);
    const packs = packsNeeded(item.quantity, item.unit, pack);
    const unitPrice = Number(best.last_price);
    return { total: round(unitPrice * packs), unitPrice, packs, source: "loja", pack };
  }
  if (paid && paid.price > 0) {
    const pack = paid.pack ?? null;
    const packs = packsNeeded(item.quantity, item.unit, pack);
    return { total: round(paid.price * packs), unitPrice: paid.price, packs, source: "pago", pack };
  }
  return null;
}

export function projectList<T extends Pick<GroceryItem, "id" | "quantity" | "unit">>(
  items: T[],
  priceOf: (item: T) => { best: StoreProduct | null; paid: PaidRef } | undefined,
) {
  let total = 0;
  const missing: T[] = [];
  let fromStores = 0;
  for (const it of items) {
    const p = priceOf(it);
    const e = p ? estimateItem(it, p.best, p.paid) : null;
    if (!e) missing.push(it);
    else {
      total += e.total;
      if (e.source === "loja") fromStores++;
    }
  }
  return { total: round(total), priced: items.length - missing.length, missing, fromStores };
}

export type StoreTotal = { storeId: string; total: number; covered: number; missing: number };

/**
 * Quanto a lista inteira custaria comprando só em cada loja: o menor preço do item naquela loja, vezes as embalagens.
 * Itens que a loja não tem (ou sem preço) ficam de fora da soma e entram em `missing`: só compare lojas com a mesma cobertura.
 * Ordena do menor para o maior total entre as que cobrem mais itens.
 */
export function projectByStore<T extends Pick<GroceryItem, "id" | "quantity" | "unit">>(
  items: T[],
  productsOf: (item: T) => StoreProduct[],
): StoreTotal[] {
  const acc = new Map<string, StoreTotal>();
  for (const it of items) {
    const byStore = new Map<string, StoreProduct[]>();
    for (const p of productsOf(it)) byStore.set(p.store_id, [...(byStore.get(p.store_id) ?? []), p]);
    for (const [storeId, list] of byStore) {
      const e = estimateItem(it, lowest(list), null);
      if (!e) continue;
      const cur = acc.get(storeId) ?? { storeId, total: 0, covered: 0, missing: 0 };
      cur.total = round(cur.total + e.total);
      cur.covered++;
      acc.set(storeId, cur);
    }
  }
  return [...acc.values()]
    .map((r) => ({ ...r, missing: items.length - r.covered }))
    .sort((a, b) => b.covered - a.covered || a.total - b.total);
}

export type SplitStop = { storeId: string; total: number; items: { id: string; name: string; total: number }[] };
export type SplitPlan = {
  stops: SplitStop[];
  total: number;
  /** Menor total comprando tudo em uma loja só (só quando uma loja tem todos os itens com preço) */
  single: { storeId: string; total: number } | null;
  /** Quanto se economiza dividindo, em relação a `single` (0 quando não vale dividir) */
  savings: number;
  /** Itens sem preço em nenhuma loja: ficam fora das contas */
  unpriced: number;
};

/** Só vale dividir a compra se economizar pelo menos isto (R$) e esta fração do total. */
export const SPLIT_MIN_SAVING = 5;
export const SPLIT_MIN_PCT = 0.02;

/**
 * Onde comprar: o menor total comprando tudo em uma loja ou dividindo entre até `maxStops` lojas.
 * Só divide se a economia compensar o trajeto (SPLIT_MIN_SAVING e SPLIT_MIN_PCT). Só informa: não compra nada.
 */
export function planSplit<T extends Pick<GroceryItem, "id" | "name" | "quantity" | "unit">>(
  items: T[],
  productsOf: (item: T) => StoreProduct[],
  maxStops = 2,
): SplitPlan | null {
  const costs = items.map((it) => {
    const byStore = new Map<string, StoreProduct[]>();
    for (const p of productsOf(it)) byStore.set(p.store_id, [...(byStore.get(p.store_id) ?? []), p]);
    const m = new Map<string, number>();
    for (const [storeId, list] of byStore) {
      const e = estimateItem(it, lowest(list), null);
      if (e) m.set(storeId, e.total);
    }
    return m;
  });
  const priced = items.map((_, i) => i).filter((i) => costs[i].size > 0);
  if (!priced.length) return null;
  const stores = [...new Set(costs.flatMap((m) => [...m.keys()]))].sort();

  const combos: string[][] = [];
  const build = (start: number, cur: string[]) => {
    if (cur.length) combos.push(cur);
    if (cur.length >= maxStops) return;
    for (let i = start; i < stores.length; i++) build(i + 1, [...cur, stores[i]]);
  };
  build(0, []);

  type Result = { combo: string[]; total: number; assign: Map<number, string> };
  let best: Result | null = null;
  let single: Result | null = null;
  for (const combo of combos) {
    const assign = new Map<number, string>();
    let total = 0;
    let ok = true;
    for (const i of priced) {
      let pick: string | null = null;
      for (const st of combo) {
        const c = costs[i].get(st);
        if (c != null && (pick == null || c < costs[i].get(pick)!)) pick = st;
      }
      if (pick == null) {
        ok = false;
        break;
      }
      assign.set(i, pick);
      total += costs[i].get(pick)!;
    }
    if (!ok) continue;
    total = round(total);
    const r = { combo, total, assign };
    if (!best || total < best.total - 0.004 || (Math.abs(total - best.total) < 0.005 && combo.length < best.combo.length)) best = r;
    if (combo.length === 1 && (!single || total < single.total)) single = r;
  }
  if (!best) return null;

  // Divide só se a economia compensar; senão, fica com a melhor loja única
  let chosen: Result = best;
  let savings = 0;
  if (single && best.combo.length > 1) {
    savings = round(single.total - best.total);
    if (savings < SPLIT_MIN_SAVING || savings < single.total * SPLIT_MIN_PCT) {
      chosen = single;
      savings = 0;
    }
  }
  const stops: SplitStop[] = chosen.combo
    .map((storeId) => {
      const its = priced.filter((i) => chosen.assign.get(i) === storeId).map((i) => ({ id: items[i].id, name: items[i].name, total: costs[i].get(storeId)! }));
      return { storeId, total: round(its.reduce((a, b) => a + b.total, 0)), items: its };
    })
    .filter((st) => st.items.length > 0)
    .sort((a, b) => b.total - a.total);
  return {
    stops,
    total: chosen.total,
    single: single ? { storeId: single.combo[0], total: single.total } : null,
    savings,
    unpriced: items.length - priced.length,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;
