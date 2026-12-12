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

const round = (n: number) => Math.round(n * 100) / 100;
