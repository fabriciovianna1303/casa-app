// Escolha automática do produto de cada loja para um item da lista: o menor preço entre os que batem com o item.
// Código puro (Deno da Edge Function e Node dos testes). Não recomenda compra: só escolhe qual produto acompanhar.
import { compatiblePack, parsePack, unitPrice, type Pack } from "./units.ts";
import type { Candidate } from "./types.ts";

export type PickBy = "unit" | "pack";
export type PickOptions = {
  /** O que procurar (o nome do item ou o termo de busca que a pessoa escreveu). */
  query: string;
  preferredBrand?: string | null;
  acceptedBrands?: string[];
  /** Tamanho pedido na lista (ex.: 5 kg). Quando houver, só entram embalagens parecidas (±20%). */
  wanted?: Pack | null;
  /** "unit": menor preço por kg/L/unidade; "pack": menor preço da embalagem. */
  by?: PickBy;
};
export type Picked = { candidate: Candidate; pack: Pack | null; unit: number | null; reason: "brand" | "any" };

const STOP = new Set(["de", "da", "do", "das", "dos", "com", "e", "em", "para", "p", "c", "sem", "tipo"]);
export const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w) && !/^\d/.test(w));

const LEAD = new Set(["kit", "pack", "oferta", "promocao", "leve", "novo", "nova", "refil"]);

/** O produto é do item procurado? Todas as palavras da busca aparecem no nome (aceita plural e abreviação de 3+ letras),
 *  e o nome começa pela primeira palavra da busca ("Leite Integral" sim, "Doce de Leite" e "Biscoito de Arroz" não). */
export function matchesQuery(name: string, query: string): boolean {
  const q = words(query);
  const n = words(name);
  if (!q.length || !n.length) return false;
  const hit = (w: string, t: string) => t === w || (w.length >= 3 && (t.startsWith(w) || w.startsWith(t) && t.length >= 3)) || t === w + "s" || w === t + "s";
  const head = n.find((t) => !LEAD.has(t)) ?? n[0];
  if (!hit(q[0], head)) return false;
  return q.every((w) => n.some((t) => hit(w, t)));
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const hasBrand = (c: Candidate, b: string) => !!b.trim() && norm(`${c.brand ?? ""} ${c.name}`).includes(norm(b));

/** Junta nome e um complemento (tipo ou marca) sem repetir palavra que já está no nome: "Arroz" + "parboilizado". */
export function searchTerms(base: string, extra: string | null | undefined): string {
  const b = base.trim();
  const e = extra?.trim();
  if (!e) return b.slice(0, 80);
  const have = new Set(words(b));
  const add = e.split(/\s+/).filter((w) => !words(w).every((x) => have.has(x)) || !words(w).length);
  return [b, ...add].join(" ").replace(/\s+/g, " ").slice(0, 80);
}

/** Pack do item da lista ("5", "kg") → { 5000, g }. */
export function wantedPack(quantity: number | null | undefined, unit: string | null | undefined): Pack | null {
  if (!quantity || !unit) return null;
  // "2 un" na lista é quantos levar, não o tamanho da embalagem
  const p = parsePack(`${String(quantity).replace(".", ",")} ${unit}`);
  return p && p.unit !== "un" ? p : null;
}

export function pickCheapest(candidates: Candidate[], opts: PickOptions): Picked | null {
  const by = opts.by ?? "unit";
  const brands = [opts.preferredBrand ?? "", ...(opts.acceptedBrands ?? [])].filter((b) => b.trim());
  let pool = candidates
    .filter((c) => c.available && c.price != null && c.price > 0 && matchesQuery(c.name, opts.query))
    .map((c) => {
      const pack = c.pack ?? parsePack(c.name);
      return { c, pack, unit: unitPrice(c.price, pack)?.value ?? null };
    });
  if (opts.wanted) pool = pool.filter((x) => x.pack && compatiblePack(opts.wanted!, x.pack));
  let reason: Picked["reason"] = "any";
  if (brands.length) {
    const branded = pool.filter((x) => brands.some((b) => hasBrand(x.c, b)));
    // Com marcas escolhidas, só elas contam; sem nenhuma delas na loja, não escolhe nada
    pool = branded;
    reason = "brand";
  }
  if (!pool.length) return null;
  // Por kg/L: compara só quem tem tamanho conhecido e da mesma medida da maioria; sem tamanho, cai no preço da embalagem
  const key = (x: (typeof pool)[number]) => (by === "unit" && x.unit != null ? x.unit : x.c.price!);
  let ranked = pool;
  if (by === "unit") {
    const withUnit = pool.filter((x) => x.unit != null);
    if (withUnit.length) {
      const counts = new Map<string, number>();
      for (const x of withUnit) counts.set(x.pack!.unit, (counts.get(x.pack!.unit) ?? 0) + 1);
      const main = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      ranked = withUnit.filter((x) => x.pack!.unit === main);
    }
  }
  ranked = [...ranked].sort((a, b) => key(a) - key(b) || a.c.price! - b.c.price! || a.c.name.localeCompare(b.c.name));
  const best = ranked[0];
  return { candidate: best.c, pack: best.pack, unit: best.unit, reason };
}

/** "Camil · 5 kg" / "Ninho · 380 g" / "12 un" */
export function brandAndSize(brand: string | null | undefined, pack: Pack | null): string {
  const size = !pack
    ? null
    : pack.unit === "g"
      ? pack.qty >= 1000 ? `${fmt(pack.qty / 1000)} kg` : `${fmt(pack.qty)} g`
      : pack.unit === "ml"
        ? pack.qty >= 1000 ? `${fmt(pack.qty / 1000)} L` : `${fmt(pack.qty)} ml`
        : `${fmt(pack.qty)} un`;
  return [brand?.trim() || null, size].filter(Boolean).join(" · ");
}
const fmt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

// ---------- Comparativo da compra: o mesmo produto hoje ----------
export type SameOptions = {
  /** Nome do produto ("Arroz"). */
  product: string;
  brand?: string | null;
  /** Tamanho comprado. Vazio quando foi a granel. */
  pack?: Pack | null;
  /** Comprado por peso (kg): compara com o preço do kg na loja. */
  byWeight?: boolean;
};

/**
 * O mesmo produto da compra numa loja: mesmo nome, mesma marca (quando o cupom tinha) e mesmo tamanho (±5%).
 * Entre os iguais, o mais barato. Sem igual, null: não troca por outra marca nem por outro tamanho.
 */
export function pickSame(candidates: Candidate[], opts: SameOptions): { candidate: Candidate; pack: Pack | null } | null {
  const brand = opts.brand?.trim();
  const pool = candidates
    .filter((c) => c.available && c.price != null && c.price > 0 && matchesQuery(c.name, opts.product))
    .filter((c) => !brand || hasBrand(c, brand))
    .map((c) => ({ c, pack: c.pack ?? parsePack(c.name) }))
    .filter((x) => {
      if (opts.byWeight) return !x.pack || (x.pack.unit === "g" && Math.abs(x.pack.qty - 1000) <= 50);
      if (!opts.pack) return true;
      return !!x.pack && compatiblePack(opts.pack, x.pack, 0.05);
    })
    .sort((a, b) => a.c.price! - b.c.price! || a.c.name.localeCompare(b.c.name));
  return pool[0] ? { candidate: pool[0].c, pack: pool[0].pack } : null;
}
