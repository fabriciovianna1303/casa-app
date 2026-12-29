// Funções de exibição de preços (sem recomendação de compra: só fatos).
import { formatBRL, formatDate } from "./format";
import { parsePack, unitPrice, type Pack } from "../../supabase/functions/_shared/prices/units";
import { brandAndSize } from "../../supabase/functions/_shared/prices/pick";
import type { PriceSnapshot, StoreProduct } from "./types";

export { parsePack, unitPrice };
export type { Pack };

export type Comparison = { pct: number; diff: number; direction: "down" | "up" | "same" };

/** Diferença do preço atual em relação ao preço pago. */
export function comparePaid(current: number | null | undefined, paid: number | null | undefined): Comparison | null {
  if (current == null || paid == null || paid <= 0) return null;
  const diff = Math.round((current - paid) * 100) / 100;
  const pct = Math.round(((current - paid) / paid) * 1000) / 10;
  return { pct, diff, direction: Math.abs(pct) < 0.5 ? "same" : pct < 0 ? "down" : "up" };
}

/** A embalagem da compra; comprado por peso, o preço pago é o do quilo. */
export function paidPack(p: { unit?: string | null; pack_qty?: number | null; pack_unit?: string | null }): Pack | null {
  if (/^kg$/i.test(p.unit?.trim() ?? "")) return { qty: 1000, unit: "g" };
  return p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit as Pack["unit"] } : null;
}

type PricedProduct = { name: string; last_price: number | null; pack_qty: number | null; pack_unit: string | null };

/** Compara o produto com o que se pagaria pela mesma quantidade; sem os dois tamanhos, embalagem com embalagem. */
export function compareWithPaid(product: PricedProduct | null, paid: { price: number; pack: Pack | null } | null): Comparison | null {
  if (product?.last_price == null || !paid) return null;
  const pack = product.pack_qty && product.pack_unit ? { qty: Number(product.pack_qty), unit: product.pack_unit } : parsePack(product.name);
  const same = pack && paid.pack && pack.unit === paid.pack.unit;
  return comparePaid(Number(product.last_price), same ? (paid.price / paid.pack!.qty) * pack.qty : paid.price);
}

export function formatPct(pct: number) {
  return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(Math.abs(pct))}%`;
}

/** "R$ 5,38/L", "R$ 55,33/kg", "R$ 1,50/un" */
export function formatUnitPrice(p: StoreProduct, price = p.last_price): string | null {
  const pack = p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : parsePack(p.name);
  const u = unitPrice(price == null ? null : Number(price), pack);
  return u ? `${formatBRL(u.value)}/${u.per}` : null;
}

/** Frase factual: "12% abaixo do que vocês pagaram em 03/11". */
export function paidText(c: Comparison | null, paidAt: string | null) {
  if (!c) return null;
  const when = paidAt ? ` em ${formatDate(paidAt + "T12:00:00").slice(0, 5)}` : "";
  if (c.direction === "same") return `igual ao que vocês pagaram${when}`;
  return `${formatPct(c.pct)} ${c.direction === "down" ? "abaixo" : "acima"} do que vocês pagaram${when}`;
}

/** Quando foi a última consulta: "hoje, 08:12", "ontem", "03/11". */
export function checkedText(iso: string | null, now = new Date()) {
  if (!iso) return "ainda não consultado";
  const d = new Date(iso);
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(x);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(d);
  if (day(d) === day(now)) return `hoje, ${time}`;
  if (day(d) === day(new Date(now.getTime() - 86400000))) return `ontem, ${time}`;
  return formatDate(d);
}

/** Produto com o menor preço atual disponível (só informação). Compara por kg/L quando todos têm tamanho conhecido. */
export function lowest(products: StoreProduct[]): StoreProduct | null {
  const avail = products.filter((p) => p.last_price != null && p.last_available !== false);
  if (!avail.length) return null;
  const unitOf = (p: StoreProduct) => {
    const pack = p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : parsePack(p.name);
    return unitPrice(Number(p.last_price), pack);
  };
  const units = avail.map(unitOf);
  const byUnit = units.every((u) => u && u.per === units[0]!.per);
  let best = 0;
  for (let i = 1; i < avail.length; i++) {
    const a = byUnit ? units[i]!.value : Number(avail[i].last_price);
    const b = byUnit ? units[best]!.value : Number(avail[best].last_price);
    if (a < b) best = i;
  }
  return avail[best];
}

export type BrandMatch = "preferred" | "accepted" | "other";

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export function brandMatch(candidate: { brand: string | null; name: string }, preferred: string | null | undefined, accepted: string[] = []): BrandMatch {
  const text = norm(`${candidate.brand ?? ""} ${candidate.name}`);
  if (preferred && text.includes(norm(preferred))) return "preferred";
  if (accepted.some((b) => b.trim() && text.includes(norm(b)))) return "accepted";
  return "other";
}

/** Pontos para o mini gráfico dos últimos N dias (um ponto por dia: o último preço do dia). */
export function sparkline(snaps: Pick<PriceSnapshot, "price" | "collected_at">[], days = 90, now = new Date()) {
  const from = now.getTime() - days * 86400000;
  const byDay = new Map<string, { t: number; price: number }>();
  for (const s of snaps) {
    if (s.price == null) continue;
    const t = Date.parse(s.collected_at);
    if (t < from) continue;
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(t));
    const cur = byDay.get(key);
    if (!cur || t > cur.t) byDay.set(key, { t, price: Number(s.price) });
  }
  return [...byDay.values()].sort((a, b) => a.t - b.t);
}

export type PriceRow = { itemId: string; comparison: Comparison | null };

/** Ordena por maior queda ou maior alta em relação ao preço pago; sem comparação vai para o fim. */
export function sortByChange<T extends PriceRow>(rows: T[], mode: "queda" | "alta" | "nome", name: (r: T) => string): T[] {
  return [...rows].sort((a, b) => {
    if (mode === "nome") return name(a).localeCompare(name(b), "pt-BR");
    const pa = a.comparison?.pct;
    const pb = b.comparison?.pct;
    if (pa == null && pb == null) return name(a).localeCompare(name(b), "pt-BR");
    if (pa == null) return 1;
    if (pb == null) return -1;
    return mode === "queda" ? pa - pb : pb - pa;
  });
}

/** Marca e tamanho do produto: "Camil · 5 kg". */
export function productLabel(p: Pick<StoreProduct, "brand" | "name" | "pack_qty" | "pack_unit">): string {
  const pack = p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit } : parsePack(p.name);
  return brandAndSize(p.brand, pack);
}
