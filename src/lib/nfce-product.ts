// Item do cupom fiscal → produto, marca, tipo e tamanho da embalagem.
// O cupom traz o nome abreviado ("ARROZ CAMIL T1 5KG"); daqui sai o que a busca nas lojas precisa
// para achar o mesmo produto (mesma marca e mesmo tamanho). Código puro, sem rede.
import { parsePack, type Pack } from "../../supabase/functions/_shared/prices/units";
import { tokens } from "./nfce";

export type ProductInfo = {
  /** Nome do produto como na lista ("Arroz", "Leite"). */
  product: string;
  brand: string | null;
  /** Tipo/variação ("tipo 1", "integral", "neutro"). */
  variety: string | null;
  /** Tamanho da embalagem. Vendido a granel (unidade KG no cupom) fica sem tamanho. */
  pack: Pack | null;
  /** Código de barras (EAN/GTIN) válido do cupom, quando houver. */
  ean: string | null;
};

/** Marcas comuns nos supermercados; as da casa (lista e lojas) entram por cima destas. */
export const COMMON_BRANDS = [
  "Tio João", "Camil", "Prato Fino", "Kicaldo", "Namorado", "Broto Legal", "Urbano", "Blue Ville",
  "Pilão", "Melitta", "3 Corações", "Café do Ponto", "Santa Clara", "Pelé", "Caboclo", "Nescafé", "Nestlé", "Ninho", "Molico",
  "Italac", "Piracanjuba", "Parmalat", "Elegê", "Batavo", "Tirolez", "Vigor", "Itambé", "Aviação", "Qualy", "Doriana", "Becel", "Delícia",
  "Sadia", "Perdigão", "Seara", "Aurora", "Swift", "Friboi", "Rezende",
  "Coca Cola", "Guaraná Antarctica", "Antarctica", "Pepsi", "Fanta", "Sprite", "Kuat", "Del Valle", "Ades", "Tang", "Maguary",
  "Omo", "Ariel", "Brilhante", "Tixan", "Ypê", "Comfort", "Downy", "Minuano", "Limpol", "Veja", "Pinho Sol", "Harpic", "Ajax", "Bombril", "Assolan", "Scotch Brite", "Sanol", "Qboa",
  "Neve", "Personal", "Scott", "Sublime", "Mili", "Dove", "Lux", "Protex", "Palmolive", "Rexona", "Colgate", "Oral B", "Sorriso", "Close Up", "Pantene", "Seda", "Elseve", "Tresemmé", "Nivea",
  "Lacta", "Garoto", "Bauducco", "Marilan", "Piraquê", "Adria", "Renata", "Barilla", "Dona Benta", "Santa Amália", "Petybon",
  "Liza", "Soya", "Salada", "Gallo", "Andorinha", "Borges", "União", "Da Barra", "Guarani", "Caravelas", "Cisne", "Lebre",
  "Hellmann's", "Heinz", "Quero", "Fugini", "Pomarola", "Elefante", "Knorr", "Maggi", "Sazón", "Kitano", "Yoki", "Hikari", "Arisco", "Fleischmann", "Royal", "Dr. Oetker",
  "Toddy", "Nescau", "Danone", "Activia", "Yakult", "Polenghi", "Président", "Quatá", "Catupiry", "Philadelphia", "Kelloggs", "Quaker", "Mãe Terra",
  "Skol", "Brahma", "Heineken", "Amstel", "Budweiser", "Stella Artois", "Itaipava", "Crystal", "Original", "Minalba", "Bonafont", "São Lourenço", "Crystal",
  "Pedigree", "Whiskas", "Purina", "Golden", "Premier", "Friskies", "Glade", "Bom Ar", "SBP", "Raid", "Baygon",
  "Always", "Intimus", "Pampers", "Huggies", "Johnson's", "Qualitá", "Taeq", "Great Value",
  "Nan", "Nestogeno", "Aptamil", "Milnutri", "Mucilon", "Neston", "Danoninho", "Leite Moça", "Moça",
];

// Abreviações do cupom → palavra com acento (para mostrar e para a busca nas lojas)
const DISPLAY: Record<string, string> = {
  acucar: "açúcar", alcool: "álcool", feijao: "feijão", macarrao: "macarrão", requeijao: "requeijão", higienico: "higiênico",
  sabao: "sabão", file: "filé", pao: "pão", cafe: "café", agua: "água", limao: "limão", mamao: "mamão", maca: "maçã",
  oleo: "óleo", po: "pó", liquido: "líquido", liq: "líquido",
  trad: "tradicional", tradic: "tradicional", integ: "integral", int: "integral", desn: "desnatado", semid: "semidesnatado",
  parb: "parboilizado", parboiliz: "parboilizado", agulh: "agulhinha", carioc: "carioca", cario: "carioca", pret: "preto",
  refinad: "refinado", ref: "refinado", crist: "cristal", extraf: "extrafino", vd: "verde", morang: "morango", choc: "chocolate",
  bco: "branco", br: "branco", pto: "preto", lim: "limão", lav: "lavanda", neut: "neutro", conc: "concentrado", rech: "recheado",
  uht: "UHT", zero: "zero", formula: "fórmula",
};

// Abreviações de duas palavras que mudam o produto
const PHRASES: [RegExp, string][] = [
  [/\bF\.?\s?INF\b/gi, "FORMULA INFANTIL"],
  [/\bPAP\.?\s?HIG\b/gi, "PAPEL HIGIENICO"],
  [/\bCR\.?\s?LEITE\b/gi, "CREME DE LEITE"],
  [/\bLTE\.?\s?COND\b/gi, "LEITE CONDENSADO"],
  [/\bEXT\.?\s?TOM\b/gi, "EXTRATO DE TOMATE"],
];

// Embalagem e ruído do cupom que não descrevem o produto
const NOISE = new Set([
  "pet", "pct", "pc", "cx", "lt", "lata", "sc", "sache", "fd", "fardo", "un", "und", "unid", "emb", "embal", "gf", "garrafa", "vd", "vidro",
  "tp", "tipo", "pote", "bdj", "bandeja", "sl", "kg", "g", "gr", "ml", "l", "c", "s", "p", "cj", "kit", "ref", "refil", "lv", "pg", "leve", "pague",
]);
// "vd" e "ref" ficam ambíguos (verde/vidro, refinado/refil): só viram palavra quando o resto do nome pede (ver variety)

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const rawWords = (s: string) => norm(s).replace(/[^a-z0-9,./]+/g, " ").split(" ").filter(Boolean);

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

/** Acha uma marca conhecida no nome do cupom (aceita abreviação: "PIRAC" ~ Piracanjuba, "3 CORAC" ~ 3 Corações). */
export function findBrand(words: string[], brands: string[]): BrandHit | null {
  let best: BrandHit | null = null;
  for (const b of brands) {
    const bw = rawWords(b).map((w) => w.replace(/[.']/g, "")).filter(Boolean);
    if (!bw.length) continue;
    for (let i = 0; i + bw.length <= words.length; i++) {
      let exact = true;
      const ok = bw.every((w, k) => {
        const t = words[i + k].replace(/[.']/g, "");
        if (/^\d+$/.test(w)) return t === w;
        if (t === w) return true;
        exact = false;
        // abreviação: o cupom corta a palavra (mínimo 4 letras, ou 3 quando a marca tem várias palavras)
        const min = bw.length > 1 ? 3 : 4;
        return t.length >= min && w.startsWith(t);
      });
      if (!ok) continue;
      // Marca escrita inteira vale mais que abreviação ("NAN COMF": Nan, não Comfort); depois, a mais longa
      const score = (exact ? 1000 : 0) + bw.join("").length;
      if (!best || score > best.score || (score === best.score && i < best.start)) best = { brand: b, start: i, len: bw.length, score };
    }
  }
  return best;
}

const expand = (w: string) => {
  const t = tokens(w)[0] ?? w;
  return DISPLAY[t] ?? DISPLAY[w] ?? t;
};

const cap = (s: string) => (s ? s[0].toLocaleUpperCase("pt-BR") + s.slice(1) : s);

/** Palavras do cupom que são tamanho ("5KG", "500", "ML", "12X30M"). */
const isSize = (w: string, next?: string) =>
  /^\d+([.,]\d+)?(kg|g|gr|mg|ml|l|lt|m|mts?|un|und|cm)$/.test(w) ||
  /^\d+x\d+([.,]\d+)?(kg|g|gr|ml|l|lt|m|mts?)?$/.test(w) ||
  (/^\d+([.,]\d+)?$/.test(w) && !!next && /^(kg|g|gr|ml|l|lt|m|un|und)$/.test(next));

/**
 * Descreve um item do cupom. Quando o item já está ligado a um produto da lista, o nome do produto é o da lista
 * e o que sobra do cupom (fora marca e tamanho) vira o tipo.
 */
export function describeReceiptItem(
  receiptName: string,
  opts: { code?: string | null; unit?: string | null; listName?: string | null; brands?: string[] } = {},
): ProductInfo {
  const words = rawWords(PHRASES.reduce((t, [re, to]) => t.replace(re, to), receiptName));
  const brandHit = findBrand(words, [...(opts.brands ?? []), ...COMMON_BRANDS]);
  const byWeight = (opts.unit ?? "").toUpperCase() === "KG" || (opts.unit ?? "").toUpperCase() === "G";
  const pack = byWeight ? null : parsePack(receiptName);

  // Palavras que descrevem o produto: sem marca, sem tamanho, sem embalagem
  const desc: { w: string; afterBrand: boolean }[] = [];
  words.forEach((w, i) => {
    if (brandHit && i >= brandHit.start && i < brandHit.start + brandHit.len) return;
    if (isSize(w, words[i + 1]) || (/^(kg|g|gr|ml|l|lt|m|un|und)$/.test(w) && /^\d/.test(words[i - 1] ?? ""))) return;
    if (/^\d+([.,]\d+)?$/.test(w) && !/^t?\d$/.test(w)) return;
    desc.push({ w, afterBrand: !!brandHit && i > brandHit.start });
  });

  // "T1" / "TP 1" → tipo 1
  const variety: string[] = [];
  const rest: typeof desc = [];
  for (let i = 0; i < desc.length; i++) {
    const { w } = desc[i];
    const t = w.match(/^t(\d)$/);
    if (t) {
      variety.push(`tipo ${t[1]}`);
      continue;
    }
    if ((w === "tp" || w === "tipo") && /^\d$/.test(desc[i + 1]?.w ?? "")) {
      variety.push(`tipo ${desc[i + 1].w}`);
      i++;
      continue;
    }
    if (/^\d$/.test(w)) continue;
    if (NOISE.has(w) && !DISPLAY[w]) continue;
    if (w === "vd" || w === "ref") continue;
    rest.push(desc[i]);
  }

  let product: string;
  if (opts.listName?.trim()) {
    product = opts.listName.trim();
    const have = new Set(tokens(product));
    for (const { w } of rest) {
      const t = tokens(w)[0];
      if (!t || have.has(t) || [...have].some((h) => h.startsWith(t) || t.startsWith(h))) continue;
      variety.push(expand(w));
    }
  } else {
    // Sem produto na lista: o nome vai até a marca (no máximo 3 palavras); o que vem depois da marca é o tipo
    const before = rest.filter((r) => !r.afterBrand);
    const after = rest.filter((r) => r.afterBrand);
    const head = (before.length ? before : rest).slice(0, before.length ? 3 : 2);
    product = cap(head.map((r) => expand(r.w)).join(" ")) || cap(receiptName.toLowerCase());
    const used = new Set(head);
    for (const r of [...before, ...after]) if (!used.has(r)) variety.push(expand(r.w));
  }

  const v = [...new Set(variety.map((x) => x.trim()).filter(Boolean))].join(" ").slice(0, 40).trim();
  return {
    product: product.slice(0, 120),
    brand: brandHit?.brand ?? null,
    variety: v || null,
    pack,
    ean: validGtin(opts.code),
  };
}

/** Tamanho da embalagem para o item da lista: 5000 g → 5 kg; 500 g → 500 g; 1000 ml → 1 L. Unidades não entram. */
export function packToListQty(pack: Pack | null): { quantity: number; unit: string } | null {
  if (!pack || pack.unit === "un") return null;
  if (pack.unit === "g") return pack.qty >= 1000 ? { quantity: round(pack.qty / 1000), unit: "kg" } : { quantity: pack.qty, unit: "g" };
  return pack.qty >= 1000 ? { quantity: round(pack.qty / 1000), unit: "L" } : { quantity: pack.qty, unit: "ml" };
}

/** Texto de tamanho digitado ("5 kg", "500g", "1,5 L", "12 un") → embalagem. */
export function parseSize(text: string): Pack | null {
  const t = text.trim();
  if (!t) return null;
  return parsePack(/^\d/.test(t) && !/[a-z]/i.test(t) ? `${t} un` : t.replace(/(\d)\s+(?=[a-z])/i, "$1"));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Marca do jeito que a pessoa lê: "CAMIL" → "Camil"; mantém "3 Corações", "SBP", "Hellmann's". */
export function tidyBrand(b: string | null | undefined): string | null {
  const s = (b ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!s) return null;
  const known = COMMON_BRANDS.find((k) => norm(k) === norm(s));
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
