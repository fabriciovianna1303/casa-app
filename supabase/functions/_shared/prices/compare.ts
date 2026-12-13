// Comparativo de uma compra: o mesmo produto hoje numa loja, num preço que dá para comparar com o pago.
// A granel: preço do kg (da loja, convertido do pacote ou estimado pelo peso médio da unidade).
// Embalado: mesma marca e mesmo tamanho; sem o tamanho na loja, outro tamanho da mesma marca convertido.
// Código puro (Deno da Edge Function e Node dos testes).
import { matchesQuery, words } from "./pick.ts";
import { parsePack, type Pack } from "./units.ts";
import type { Candidate } from "./types.ts";

/** Taxas e sacolas: entram no total, mas não são produto. */
export const isFee = (name: string) =>
  /^(taxa|frete|sacola|sacolinha|servi[cç]o|gorjeta)\b/i.test(name.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim());

export type Purchase = {
  /** Nome do produto ("Salsicha"). */
  product: string;
  brand?: string | null;
  /** Tamanho comprado (embalado). */
  pack?: Pack | null;
  /** Comprado por peso (unidade KG no cupom): o preço pago é o do kg. */
  byWeight?: boolean;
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
};

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const hasBrand = (c: Candidate, b: string) => norm(`${c.brand ?? ""} ${c.name}`).includes(norm(b).trim());

/** "Banana Prata Quilo", "Lombo Preço por quilo", "Salsicha kg", "a granel": preço do kg (sem número antes do kg). */
export function soldByKg(name: string): boolean {
  const n = norm(name);
  return /\bgranel\b/.test(n) || (/\b(kg|quilo|kilo)\b/.test(n) && !/\d\s*(kg|quilo|kilo)\b/.test(n));
}
/** "Banana Prata Unidade": preço de uma unidade (sem peso). */
export function soldByUnit(name: string): boolean {
  const n = norm(name);
  return /\b(unidade|unid|un)\b/.test(n) && !/\d\s*(unidades|unidade|unid|un)\b/.test(n);
}

/** Peso médio de uma unidade (g), para estimar o preço do kg de frutas e legumes vendidos por unidade. */
const UNIT_WEIGHT_G: [string, number][] = [
  ["banana nanica", 150], ["banana prata", 125], ["banana maca", 100], ["banana", 125], ["maca", 150], ["laranja", 200], ["limao", 100],
  ["tomate grape", 12], ["tomate cereja", 12], ["tomate", 130], ["cebola roxa", 150], ["cebola", 150], ["batata doce", 250], ["batata", 170],
  ["cenoura", 120], ["pepino", 250], ["abobrinha", 250], ["berinjela", 300], ["pimentao", 150], ["mamao papaya", 450], ["mamao formosa", 1500],
  ["mamao", 1000], ["manga", 400], ["abacate", 450], ["pera", 180], ["kiwi", 80], ["melao", 1500], ["melancia", 8000], ["abacaxi", 1500],
  ["beterraba", 150], ["chuchu", 300], ["coco", 600], ["goiaba", 150], ["maracuja", 150], ["tangerina", 150], ["mexerica", 150], ["caqui", 180],
];
export function unitWeightG(product: string): number | null {
  const p = words(product).join(" ");
  return UNIT_WEIGHT_G.find(([k]) => (` ${p} `).includes(` ${k} `))?.[1] ?? null;
}

const fmt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
export const packText = (p: Pack) =>
  p.unit === "g" ? (p.qty >= 1000 ? `${fmt(p.qty / 1000)} kg` : `${fmt(p.qty)} g`) : p.unit === "ml" ? (p.qty >= 1000 ? `${fmt(p.qty / 1000)} L` : `${fmt(p.qty)} ml`) : `${fmt(p.qty)} un`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** O mesmo produto da compra numa loja, com o preço comparável. Sem igual (nome, marca, tamanho), null. */
export function pickSame(candidates: Candidate[], opts: Purchase): SamePick | null {
  if (!canCompare(opts)) return null;
  const brand = opts.brand?.trim();
  const pool = candidates
    .filter((c) => c.available && c.price != null && c.price > 0 && matchesQuery(c.name, opts.product))
    .filter((c) => !brand || hasBrand(c, brand))
    .map((c) => ({ c, pack: c.pack ?? parsePack(c.name) }));

  const picks: SamePick[] = [];
  if (opts.byWeight) {
    const unitG = unitWeightG(opts.product);
    for (const { c, pack } of pool) {
      if (soldByKg(c.name) && !pack) picks.push({ candidate: c, pack: null, price: c.price!, basis: "per_kg", note: null });
      else if (pack?.unit === "g") picks.push({ candidate: c, pack, price: r2((c.price! / pack.qty) * 1000), basis: "converted", note: `convertido do pacote de ${packText(pack)}` });
      else if (unitG && (soldByUnit(c.name) || (pack?.unit === "un"))) {
        const n = pack?.unit === "un" ? pack.qty : 1;
        picks.push({ candidate: c, pack, price: r2((c.price! / (n * unitG)) * 1000), basis: "estimated", note: `vendido por unidade, ~${unitG} g cada` });
      }
    }
    // Preço do kg de verdade (da loja ou do pacote) vale mais que o estimado
    const sure = picks.filter((p) => p.basis !== "estimated");
    return cheapest(sure.length ? sure : picks);
  }

  const want = opts.pack!;
  for (const { c, pack } of pool) {
    if (!pack || pack.unit !== want.unit) continue;
    if (Math.abs(pack.qty - want.qty) / want.qty <= 0.05) picks.push({ candidate: c, pack, price: c.price!, basis: "same", note: null });
    else picks.push({ candidate: c, pack, price: r2((c.price! / pack.qty) * want.qty), basis: "converted", note: `convertido de ${packText(pack)}` });
  }
  const same = picks.filter((p) => p.basis === "same");
  return cheapest(same.length ? same : picks);
}

const cheapest = (list: SamePick[]) => [...list].sort((a, b) => a.price - b.price || a.candidate.name.localeCompare(b.candidate.name))[0] ?? null;
