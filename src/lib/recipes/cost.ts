/**
 * Custo de uma receita com os preços monitorados da casa.
 * Cada ingrediente é ligado a um item do catálogo que tenha produto com preço; o custo é a parte da embalagem que a receita usa.
 * Só informa: o que não tem preço ou unidade conversível fica de fora, com o motivo.
 */
import { parsePack, type Pack } from "../../../supabase/functions/_shared/prices/units";
import { matchItem } from "../nfce";
import { lowest } from "../prices";
import type { StoreProduct } from "../types";

export type CostLine = { id: string; item: string; scaled: number | null; unit: string | null };
export type CostReason = "a-gosto" | "sem-produto" | "sem-conversao";
export type IngredientCost = {
  id: string;
  /** Item do catálogo ao qual o ingrediente foi ligado */
  matched: string | null;
  storeId: string | null;
  /** Quanto a receita usa da embalagem (R$) */
  used: number | null;
  /** Preço da embalagem inteira (R$) */
  pack: number | null;
  reason: CostReason | null;
};
export type RecipeCost = {
  lines: IngredientCost[];
  /** Soma do que a receita usa, só dos ingredientes com custo */
  total: number;
  /** Ingredientes com custo / ingredientes que deveriam ter (não conta "a gosto") */
  priced: number;
  countable: number;
};

const COUNT_UNITS = /^(un|und|unid|unidade|unidades|dente|dentes|fatia|fatias|pitada)?$/i;

/** Quantidade da receita na mesma medida da embalagem (g, ml ou un), ou null quando não dá para converter. */
export function amountIn(q: number, unit: string | null): Pack | null {
  const u = (unit ?? "").trim().toLowerCase();
  if (/^(dz|duzia|dúzia)$/.test(u)) return { qty: q * 12, unit: "un" };
  if (COUNT_UNITS.test(u)) return { qty: q, unit: "un" };
  const p = parsePack(`${String(q).replace(".", ",")} ${u}`);
  return p && p.unit !== "un" ? p : null;
}

const packOf = (p: StoreProduct): Pack | null => (p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : parsePack(p.name));
const round = (n: number) => Math.round(n * 100) / 100;

export function recipeCost(lines: CostLine[], catalog: { id: string; name: string }[], productsOf: (itemId: string) => StoreProduct[]): RecipeCost {
  const priced = catalog.filter((c) => lowest(productsOf(c.id)) != null);
  const out: IngredientCost[] = lines.map((l) => {
    const base = { id: l.id, matched: null as string | null, storeId: null as string | null, used: null as number | null, pack: null as number | null };
    if (l.scaled == null || l.scaled <= 0) return { ...base, reason: "a-gosto" };
    const hit = matchItem(l.item, priced);
    const best = hit ? lowest(productsOf(hit.id)) : null;
    if (!hit || !best || best.last_price == null) return { ...base, reason: "sem-produto" };
    const price = Number(best.last_price);
    const found = { ...base, matched: hit.name, storeId: best.store_id, pack: round(price) };
    const need = amountIn(l.scaled, l.unit);
    const pack = packOf(best);
    if (!need || !pack || need.unit !== pack.unit || pack.qty <= 0) return { ...found, reason: "sem-conversao" };
    return { ...found, used: round((price * need.qty) / pack.qty), reason: null };
  });
  const countable = out.filter((x) => x.reason !== "a-gosto").length;
  const done = out.filter((x) => x.used != null);
  return { lines: out, total: round(done.reduce((s, x) => s + (x.used ?? 0), 0)), priced: done.length, countable };
}
