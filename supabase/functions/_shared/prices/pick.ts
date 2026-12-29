// Palavras do item e do nome do produto: o que buscar na loja e se o produto encontrado é do item.
// Código puro (Deno da Edge Function e Node dos testes).
import { packText, parsePack, type Pack } from "./units.ts";

const STOP = new Set(["de", "da", "do", "das", "dos", "com", "e", "em", "para", "p", "c", "sem", "tipo"]);
export const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w) && !/^\d/.test(w));

/** Nome curto ou do dia a dia → como as lojas começam o nome do produto (nelas, "multiuso" sozinho é também esponja e escova). */
const FULL_NAMES: [RegExp, string][] = [
  [/^multi[\s-]?uso\b/i, "Limpador multiuso"],
  [/^x[\s-]?14\b/i, "Limpador Veja X-14"],
  [/^pato$/i, "Desinfetante Pato"],
  [/^vanish\b/i, "Tira manchas Vanish"],
  [/^per[ck]a[rn]?bonato\b/i, "Tira manchas percarbonato"],
  [/^gorgonzola\b/i, "Queijo gorgonzola"],
  [/^calabresa\b/i, "Linguiça calabresa"],
  [/^danett?e\b/i, "Sobremesa Danette"],
  [/^(cream[\s-]?cracker)\b/i, "Biscoito cream cracker"],
  [/^bolacha recheada\b/i, "Biscoito recheado"],
  [/^bolacha\b/i, "Biscoito"],
  [/^sucrilhos\b/i, "Cereal Sucrilhos"],
  [/^maizena\b/i, "Amido de milho Maizena"],
  [/^abadejo\b/i, "Filé de abadejo"],
];
export function fullName(s: string): string {
  const name = s.trim();
  const rule = FULL_NAMES.find(([re]) => re.test(name));
  return rule ? name.replace(rule[0], rule[1]) : name;
}

const LEAD = new Set(["kit", "pack", "oferta", "promocao", "leve", "novo", "nova", "refil"]);

/** O produto é do item procurado? Todas as palavras da busca aparecem no nome (aceita plural e abreviação de 3+ letras),
 *  e o nome começa pela primeira palavra da busca ("Leite Integral" sim, "Doce de Leite" e "Biscoito de Arroz" não). */
export function matchesQuery(name: string, query: string): boolean {
  const q = words(fullName(query));
  const n = words(name);
  if (!q.length || !n.length) return false;
  // Vale o plural, a palavra do nome que completa a da busca ("leit" → "leite") e a abreviação comprida ("refrig" → "refrigerante").
  // Falta de poucas letras não é abreviação: "pimenta" não é "pimentão".
  // Pedaço curto não vale: "sal" não é "salsicha", "mel" não é "melancia" e "multi-inseticida" não é "multiuso".
  const hit = (w: string, t: string) => t === w || (w.length >= 4 && t.startsWith(w)) || (t.length >= 6 && w.length - t.length >= 3 && w.startsWith(t)) || t === w + "s" || w === t + "s";
  const head = n.find((t) => !LEAD.has(t)) ?? n[0];
  if (!hit(q[0], head)) return false;
  return q.every((w) => n.some((t) => hit(w, t)));
}

/** Junta nome e um complemento (tipo ou marca) sem repetir palavra que já está no nome: "Arroz" + "parboilizado". */
export function searchTerms(base: string, extra: string | null | undefined): string {
  const b = fullName(base).trim();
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

/** O tamanho de uma compra do cupom: a embalagem ou, comprado por peso, o peso levado (0,494 kg = 494 g). */
export function boughtPack(p: { quantity?: number | null; unit?: string | null; pack_qty?: number | null; pack_unit?: string | null } | null | undefined): Pack | null {
  if (!p) return null;
  if (p.pack_qty && p.pack_unit) return p.pack_unit === "un" ? null : { qty: Number(p.pack_qty), unit: p.pack_unit as Pack["unit"] };
  return wantedPack(p.quantity == null ? null : Number(p.quantity), p.unit);
}

/** "Camil · 5 kg" / "Ninho · 380 g" / "12 un" */
export function brandAndSize(brand: string | null | undefined, pack: Pack | null): string {
  return [brand?.trim() || null, pack ? packText(pack) : null].filter(Boolean).join(" · ");
}
