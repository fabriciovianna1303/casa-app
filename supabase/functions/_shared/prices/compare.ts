// Comparativo de uma compra: o mesmo produto hoje numa loja, num preço que dá para comparar com o pago.
// A granel: preço do kg (da loja, convertido do pacote ou estimado pelo peso médio da unidade).
// Embalado: mesma marca; o mais parecido com o que foi comprado, com o que muda dito em `differences`.
// Código puro (Deno da Edge Function e Node dos testes).
import { fits, matcher, soldByKg, unitWeightG, type Described } from "./match.ts";
import { packText, plain, type Pack } from "./units.ts";
import type { Candidate } from "./types.ts";

/** Taxas e sacolas: entram no total, mas não são produto. */
export const isFee = (name: string) => /^(taxa|frete|sacola|sacolinha|servico|gorjeta)\b/.test(plain(name).trim());

export type Purchase = {
  /** Nome do produto ("Salsicha"). */
  product: string;
  brand?: string | null;
  /** Tipo comprado ("hot dog", "integral"). */
  variety?: string | null;
  /** Tamanho comprado (embalado). */
  pack?: Pack | null;
  /** Comprado por peso (unidade KG no cupom): o preço pago é o do kg. */
  byWeight?: boolean;
  ean?: string | null;
};

/** Dá para comparar? Precisa do peso (a granel) ou da marca e do tamanho (embalado). */
export function missingForCompare(p: Purchase): "brand" | "size" | "brand_size" | null {
  if (isFee(p.product)) return null;
  if (p.byWeight) return null;
  if (!p.brand?.trim() && !p.pack) return "brand_size";
  if (!p.brand?.trim()) return "brand";
  if (!p.pack) return "size";
  return null;
}
export const canCompare = (p: Purchase) => !isFee(p.product) && missingForCompare(p) === null;

export type Basis = "same" | "converted" | "per_kg" | "estimated";
export type SamePick = {
  candidate: Candidate;
  pack: Pack | null;
  /** Preço comparável: do kg (a granel) ou de uma embalagem do tamanho comprado. */
  price: number;
  basis: Basis;
  /** Explicação curta para a tela ("pacote de 500 g", "~125 g por unidade"). */
  note: string | null;
  /** O que muda em relação ao comprado; vazio é idêntico. */
  differences: string[];
};

const hasBrand = (c: Candidate, b: string) => plain(`${c.brand ?? ""} ${c.name}`).includes(plain(b).trim());
const r2 = (n: number) => Math.round(n * 100) / 100;

/** O produto da compra numa loja, com o preço comparável: o mais parecido e, entre iguais, o mais barato. Sem nenhum, null. */
export function pickSame(candidates: Candidate[], opts: Purchase): SamePick | null {
  if (!canCompare(opts)) return null;
  const brand = opts.brand?.trim();
  const { compare, priceAsBase, packOf } = matcher(opts.product);
  const bought: Described = {
    name: [opts.product, opts.variety].filter(Boolean).join(" "),
    brand: brand ?? null,
    pack: opts.byWeight ? { qty: 1000, unit: "g" } : opts.pack,
    ean: opts.ean,
    byWeight: opts.byWeight,
  };

  let best: { pick: SamePick; distance: number } | null = null;
  for (const c of candidates) {
    if (!c.available || c.price == null || c.price <= 0 || !fits(c.name, opts.product, opts.variety, c.brand) || (brand && !hasBrand(c, brand))) continue;
    const match = compare(bought, c);
    if (match.level === "incompatible") continue;
    const pack = packOf(c);
    const estimated = match.differences.some((d) => d.kind === "estimado");
    const perKg = !!opts.byWeight && soldByKg(c.name);
    const resized = match.differences.some((d) => d.kind === "tamanho");
    const basis: Basis = estimated ? "estimated" : perKg ? "per_kg" : opts.byWeight || resized ? "converted" : "same";
    const note = estimated
      ? `vendido por unidade, ~${unitWeightG(opts.product)} g cada`
      : basis === "converted" && pack
        ? `convertido ${opts.byWeight ? "do pacote " : ""}de ${packText(pack)}`
        : null;
    const pick = { candidate: c, pack: perKg ? null : pack, price: r2(priceAsBase(bought, c, c.price)), basis, note, differences: match.differences.map((d) => d.text) };
    if (!best || match.distance < best.distance || (match.distance === best.distance && pick.price < best.pick.price)) best = { pick, distance: match.distance };
  }
  return best?.pick ?? null;
}
