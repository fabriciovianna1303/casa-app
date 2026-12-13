// Item do cupom fiscal → produto, marca, tipo e tamanho da embalagem.
// O cupom traz o nome abreviado ("SALS.HOT DOG PERD.kg", "BISC.BAUD.MAIZENA 170g"); daqui sai o que a busca nas lojas
// precisa para achar o mesmo produto. O vocabulário (abreviações, marcas, tipos) fica em receipt-words.ts. Código puro.
import { parsePack, type Pack } from "../../supabase/functions/_shared/prices/units";
import { tokens } from "./nfce";
import { ABBR, BRAND_PRODUCT, COMMON_BRANDS, LINE_BRANDS, NOISE, expandWord, isFee, knownWord, plain, receiptWords, showWord } from "./receipt-words";

export { COMMON_BRANDS } from "./receipt-words";

export type ProductInfo = {
  /** Nome do produto como na lista ("Arroz", "Leite"). */
  product: string;
  brand: string | null;
  /** Tipo/variação ("tipo 1", "integral", "hot dog"). */
  variety: string | null;
  /** Tamanho da embalagem. Vendido a granel (unidade KG no cupom) fica sem tamanho. */
  pack: Pack | null;
  /** Código de barras (EAN/GTIN) válido do cupom, quando houver. */
  ean: string | null;
  /** Taxa de entrega, sacola: conta no total, mas não é produto. */
  fee: boolean;
};

/** Dígito verificador do GTIN (EAN-8, UPC-12, EAN-13, GTIN-14). Códigos internos da loja não passam. */
export function validGtin(code: string | null | undefined): string | null {
  const d = (code ?? "").replace(/\D/g, "");
  if (![8, 12, 13, 14].includes(d.length) || /^0+$/.test(d)) return null;
  // Prefixo 2: código de balança/uso interno da loja
  if (d.length === 13 && d.startsWith("2")) return null;
  const digits = [...d].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check ? d : null;
}

type BrandHit = { brand: string; start: number; len: number; score: number };

/** Acha uma marca conhecida nas palavras do cupom (aceita abreviação: "PERD" ~ Perdigão, "STELLA ART" ~ Stella Artois). */
export function findBrand(words: string[], brands: string[]): BrandHit | null {
  let best: BrandHit | null = null;
  for (const b of brands) {
    const bw = plain(b).replace(/[.']/g, "").split(/[^a-z0-9]+/).filter(Boolean);
    if (!bw.length) continue;
    for (let i = 0; i + bw.length <= words.length; i++) {
      let exact = true;
      const ok = bw.every((w, k) => {
        const t = words[i + k];
        if (t === w) return true;
        if (/^\d+$/.test(w)) return false;
        exact = false;
        // abreviação: o cupom corta a palavra (mínimo 4 letras, ou 3 quando a marca tem várias palavras).
        // Abreviação conhecida de produto não vale ("PRES." é presunto, não Président)
        return t.length >= (bw.length > 1 ? 3 : 4) && /^[a-z]+$/.test(t) && !(t in ABBR) && w.startsWith(t);
      });
      if (!ok) continue;
      // Marca escrita inteira vale mais que abreviação ("NAN COMF": Nan, não Comfort); depois, a mais longa
      const score = (exact ? 1000 : 0) + bw.join("").length;
      if (!best || score > best.score || (score === best.score && i < best.start)) best = { brand: b, start: i, len: bw.length, score };
    }
  }
  return best;
}

const cap = (s: string) => (s ? s[0].toLocaleUpperCase("pt-BR") + s.slice(1) : s);
const titleCase = (s: string) => s.split(" ").map(cap).join(" ");

const UNIT = /^(kg|g|gr|mg|ml|l|lt|m|mts?|un|und|cm)$/;
/** Palavra que é tamanho: "5kg", "500", "1,5l", "3x90g", "12p11" (12 rolos), "z200" (zero lactose 200 g). */
const isSizeWord = (w: string, prev?: string, next?: string) =>
  /^\d+(,\d+)?(kg|g|gr|mg|ml|l|lt|m|mts?|un|und|cm)$/.test(w) ||
  /^\d+x\d+(,\d+)?(kg|g|gr|ml|l|lt|m)?$/.test(w) ||
  /^\d+p\d+$/.test(w) ||
  /^z\d{2,4}$/.test(w) ||
  /^\d+(,\d+)?$/.test(w) ||
  (UNIT.test(w) && /^\d/.test(prev ?? "")) ||
  (w === "x" && /^\d/.test(prev ?? "") && /^\d/.test(next ?? ""));

const DRINK = /\b(cerveja|refrigerante|refri|suco|agua|cha|energetico|leite|bebida|vinho|isotonico)\b/;
const DRY = /\b(cafe|arroz|feijao|acucar|farinha|macarrao|biscoito|bolacha|fuba|sal|aveia)\b/;

/** Tamanho a partir das palavras e do nome do produto (para número solto: "STELLA ART.350" é 350 ml). */
function packOf(words: string[], raw: string, productHint: string): Pack | null {
  const rolls = words.find((w) => /^\d+p\d+$/.test(w));
  if (rolls) return { qty: Number(rolls.split("p")[0]), unit: "un" };
  const z = words.find((w) => /^z\d{2,4}$/.test(w));
  if (z) return { qty: Number(z.slice(1)), unit: "g" };
  const p = parsePack(raw) ?? parsePack(words.join(" "));
  if (p) return p;
  const bare = [...words].reverse().find((w) => /^\d+(,\d+)?$/.test(w));
  if (!bare) return null;
  const n = Number(bare.replace(",", "."));
  const hint = plain(`${productHint} ${words.map(expandWord).join(" ")}`);
  if (DRINK.test(hint)) return n >= 50 ? { qty: n, unit: "ml" } : n <= 5 ? { qty: n * 1000, unit: "ml" } : null;
  if (DRY.test(hint) && n >= 50) return { qty: n, unit: "g" };
  return null;
}

const CONNECTORS = new Set(["de", "da", "do", "das", "dos"]);

/** Até n palavras do produto, com os "de" do meio ("creme de leite"), sem conector no começo nem no fim. */
function firstWords<T extends { conn?: boolean }>(list: T[], n: number): T[] {
  const out: T[] = [];
  for (const d of list) {
    if (!d.conn && out.filter((x) => !x.conn).length >= n) break;
    if (d.conn && !out.length) continue;
    out.push(d);
  }
  while (out.length && out[out.length - 1].conn) out.pop();
  return out;
}

/**
 * Descreve um item do cupom. Quando o item já está ligado a um produto da lista, o nome do produto é o da lista
 * e o que sobra do cupom (fora marca e tamanho) vira o tipo.
 */
export function describeReceiptItem(
  receiptName: string,
  opts: { code?: string | null; unit?: string | null; listName?: string | null; brands?: string[] } = {},
): ProductInfo {
  const words = receiptWords(receiptName);
  const byWeight = /^(kg|g)$/i.test(opts.unit ?? "");
  const listName = opts.listName?.trim() || null;
  const listTokens = tokens(listName ?? "");

  // Marca: lista da casa + comuns; senão, pela linha do produto (Fandangos → Elma Chips)
  const hit = findBrand(words, [...(opts.brands ?? []), ...COMMON_BRANDS]);
  const inBrand = (i: number) => !!hit && i >= hit.start && i < hit.start + hit.len;
  let brand = hit?.brand ?? null;
  if (!brand) brand = words.map((w) => LINE_BRANDS[w]).find(Boolean) ?? null;

  const pack = byWeight ? null : packOf(words, receiptName, listName ?? "");

  // Palavras que descrevem o produto (abertas), na ordem do cupom
  const variety: string[] = [];
  // conn: "de/da/do" entre palavras do produto ("creme de leite"); não vira tipo
  const desc: { w: string; afterBrand: boolean; conn?: boolean }[] = [];
  words.forEach((raw, i) => {
    if (/^z\d{2,4}$/.test(raw)) return variety.push("zero lactose");
    const t = raw.match(/^t(\d)$/);
    if (t) return variety.push(`tipo ${t[1]}`);
    if (raw === "tp" && /^\d$/.test(words[i + 1] ?? "")) return variety.push(`tipo ${words[i + 1]}`);
    if (raw === "tipo" && /^\d$/.test(words[i + 1] ?? "")) return variety.push(`tipo ${words[i + 1]}`);
    if (inBrand(i) || isSizeWord(raw, words[i - 1], words[i + 1])) return;
    const w = expandWord(raw);
    if (CONNECTORS.has(w)) return desc.push({ w, afterBrand: !!hit && i > hit.start, conn: true });
    if (NOISE.has(w) || /^\d/.test(w) || w.length < 2) return;
    desc.push({ w, afterBrand: !!hit && i > hit.start });
  });

  // Sem marca conhecida: palavras desconhecidas depois do produto são a marca ("PALMITO LAPAP", "PUDIM DOCERIA REBEKA")
  if (!brand) {
    const run: number[] = [];
    for (let k = listName ? 0 : 1; k < desc.length; k++) {
      if (desc[k].conn) continue;
      const unknown = /^[a-z]+$/.test(desc[k].w) && !knownWord(desc[k].w) && !listTokens.includes(desc[k].w);
      if (unknown) run.push(k);
      else if (run.length) break;
    }
    if (run.some((k) => desc[k].w.length >= 4)) {
      brand = titleCase(run.map((k) => desc[k].w).join(" "));
      for (let k = run.length - 1; k >= 0; k--) desc.splice(run[k], 1);
    }
  }

  let product: string;
  if (listName) {
    product = listName;
    for (const { w, conn } of desc) {
      if (conn) continue;
      // "zero lactose" no cupom e "sem lactose" na lista dizem o mesmo
      if (w === "zero" && listTokens.includes("lactose")) continue;
      if (listTokens.some((h) => h === w || (h.length >= 3 && w.length >= 3 && (h.startsWith(w) || w.startsWith(h))))) continue;
      variety.push(showWord(w));
    }
  } else {
    // Nome até a marca (no máximo 3 palavras); o resto é o tipo. Cupom que começa pela marca ("FANTA LARANJA 2L"): produto pela marca
    const startsWithBrand = !!hit && hit.start === 0;
    const before = desc.filter((d) => !d.afterBrand);
    const head = startsWithBrand ? [] : firstWords(before.length ? before : desc, before.length ? 3 : 2);
    const fromBrand = startsWithBrand && brand ? BRAND_PRODUCT[plain(brand)] : undefined;
    product = fromBrand ?? (cap(head.map((d) => showWord(d.w)).join(" ")) || brand || cap(receiptName.toLowerCase()));
    const used = new Set(head);
    for (const d of desc) if (!used.has(d) && !d.conn) variety.push(showWord(d.w));
  }

  if (isFee(receiptName)) return { product: /entrega|frete/.test(plain(receiptName)) ? "Taxa de entrega" : "Taxa", brand: null, variety: null, pack: null, ean: null, fee: true };
  const v = [...new Set(variety.map((x) => x.trim()).filter(Boolean))].join(" ").slice(0, 40).trim();
  return { product: product.slice(0, 120), brand, variety: v || null, pack, ean: validGtin(opts.code), fee: false };
}

/** Tamanho da embalagem para o item da lista: 5000 g → 5 kg; 500 g → 500 g; 1000 ml → 1 L. Unidades não entram. */
export function packToListQty(pack: Pack | null): { quantity: number; unit: string } | null {
  if (!pack || pack.unit === "un") return null;
  if (pack.unit === "g") return pack.qty >= 1000 ? { quantity: round(pack.qty / 1000), unit: "kg" } : { quantity: pack.qty, unit: "g" };
  return pack.qty >= 1000 ? { quantity: round(pack.qty / 1000), unit: "L" } : { quantity: pack.qty, unit: "ml" };
}

/** Texto de tamanho digitado ("5 kg", "500g", "1,5 L", "12 un", "12") → embalagem. */
export function parseSize(text: string): Pack | null {
  const t = text.trim();
  if (!t) return null;
  return parsePack(/^\d+([.,]\d+)?$/.test(t) ? `${t} un` : t.replace(/(\d)\s+(?=[a-z])/i, "$1"));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Marca do jeito que a pessoa lê: "CAMIL" → "Camil"; mantém "3 Corações", "SBP", "Hellmann's". */
export function tidyBrand(b: string | null | undefined): string | null {
  const s = (b ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!s) return null;
  const known = COMMON_BRANDS.find((k) => plain(k) === plain(s));
  if (known) return known;
  if (s !== s.toUpperCase() || s.length <= 3) return s;
  return s
    .toLowerCase()
    .split(" ")
    .map((w) => (["de", "da", "do", "e"].includes(w) ? w : cap(w)))
    .join(" ");
}

const fmtN = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
/** 5000 g → "5 kg"; 350 ml → "350 ml"; 12 un → "12 un". */
export function packLabel(pack: Pack | null | undefined): string {
  if (!pack) return "";
  if (pack.unit === "g") return pack.qty >= 1000 ? `${fmtN(pack.qty / 1000)} kg` : `${fmtN(pack.qty)} g`;
  if (pack.unit === "ml") return pack.qty >= 1000 ? `${fmtN(pack.qty / 1000)} L` : `${fmtN(pack.qty)} ml`;
  return `${fmtN(pack.qty)} un`;
}
