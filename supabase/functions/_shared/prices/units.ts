// Tamanho da embalagem a partir do nome do produto e preço por unidade de medida.
// Código puro (roda no Deno da Edge Function e no Node dos testes).

export type PackUnit = "g" | "ml" | "un";
export type Pack = { qty: number; unit: PackUnit };
export type UnitPrice = { value: number; per: "kg" | "L" | "un" };

export const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** "1,5" e "1.5" → 1.5; "1.000" → 1000 (ponto seguido de três algarismos é milhar; em kg e L, é decimal: "1.135kg"). */
function num(s: string, unit = ""): number {
  const thousands = /^\d{1,3}(\.\d{3})+$/.test(s) && !/^(kg|l|lt|litros?)$/.test(unit);
  return Number(thousands ? s.replace(/\./g, "") : s.replace(",", "."));
}

const N = String.raw`(\d+(?:[.,]\d+)?)`;
const MULTI = new RegExp(String.raw`(\d+)\s*x\s*${N}\s*(kg|g|gr|ml|l|litros?)\b`);
const KIT = new RegExp(String.raw`(\d+)\s*(?:unidades|unid|un)\s*(?:de|c\/|com)\s*${N}\s*(kg|g|gr|ml|l|litros?)\b`);
const SINGLE = new RegExp(String.raw`${N}\s*(kg|g|gr|gramas|mg|ml|l|lt|litros?)\b`, "g");
const COUNT = /(\d+)\s*(?:unidades|unid|un|rolos|saches|sachets|capsulas)\b/;

/** "Arroz Tio João Pacote 5kg" → { qty: 5000, unit: "g" }. Devolve null quando não reconhece. */
export function parsePack(name: string): Pack | null {
  // "Leve 12 pague 11": o que vem na embalagem são 12
  const s = plain(name).replace(/\bpague\s*-?\s*\d*/g, " ");
  // Saco de lixo: os litros são o que cabe no saco; o tamanho da embalagem é quantos sacos vêm
  if (/\bsacos?\b.*\blixo\b/.test(s)) {
    const bags = s.match(/(\d+)\s*x\s*\d+\s*l/) ?? s.match(/(\d+)\s*(?:unidades|unid|un|sacos)\b/);
    return bags ? { qty: Number(bags[1]), unit: "un" } : null;
  }
  // Vários volumes numa embalagem: "6x350ml", "3 unidades de 100,8g"
  const multi = s.match(MULTI) ?? s.match(KIT);
  if (multi) {
    const one = toBase(num(multi[2], multi[3]), multi[3]);
    if (one) return { qty: round(one.qty * Number(multi[1])), unit: one.unit };
  }
  const m = [...s.matchAll(SINGLE)].pop();
  if (m) {
    const b = toBase(num(m[1], m[2]), m[2]);
    if (b) return b;
  }
  const un = s.match(COUNT) ?? s.match(/\bleve\s*(\d+)\b/) ?? s.match(/\bc\/\s*(\d+)\b/);
  if (un) return { qty: Number(un[1]), unit: "un" };
  if (/\bduzia\b/.test(s)) return { qty: 12, unit: "un" };
  return null;
}

const DOSE = new RegExp(String.raw`${N}\s*(g|gr|ml)\b`);
const MANY = /(\d{1,3}(?:\.\d{3})+|\d+)\s*(?:x\s*\d|(?:unidades|unid|un|saches|sachets|sache|sachet|envelopes|sticks)\b)/;
/** Produtos que já são vendidos em porções: nelas, a porção é o normal. */
const ALWAYS_PORTIONED = /\b(chas?|infusao|capsulas?|balas?|chicletes?|gomas?|pastilhas?|drops)\b/;

/**
 * Caixa de porções individuais, como "Sal 1000x0,8g": outro produto que o pacote de mesmo peso.
 * A palavra "sachê" sozinha não diz isso: champignon e refil de amaciante vêm em um sachê só.
 */
export function isPortions(name: string): boolean {
  const s = plain(name);
  if (ALWAYS_PORTIONED.test(s)) return false;
  const dose = s.match(DOSE);
  const many = s.match(MANY);
  return !!dose && !!many && num(dose[1]) <= 20 && num(many[1]) >= 20;
}

function toBase(n: number, u: string): Pack | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  if (u === "kg") return { qty: round(n * 1000), unit: "g" };
  if (u === "g" || u === "gr" || u === "gramas") return { qty: n, unit: "g" };
  if (u === "mg") return null;
  if (u === "ml") return { qty: n, unit: "ml" };
  if (u === "l" || u === "lt" || u.startsWith("litro")) return { qty: round(n * 1000), unit: "ml" };
  return null;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Preço por kg, por litro ou por unidade. */
export function unitPrice(price: number | null | undefined, pack: Pack | null): UnitPrice | null {
  if (price == null || !pack || pack.qty <= 0) return null;
  if (pack.unit === "g") return { value: round4((price / pack.qty) * 1000), per: "kg" };
  if (pack.unit === "ml") return { value: round4((price / pack.qty) * 1000), per: "L" };
  return { value: round4(price / pack.qty), per: "un" };
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Tamanhos compatíveis para similares (±20%, mesma unidade). */
export function compatiblePack(a: Pack | null, b: Pack | null, tolerance = 0.2): boolean {
  if (!a || !b) return true;
  if (a.unit !== b.unit) return false;
  return Math.abs(a.qty - b.qty) / a.qty <= tolerance;
}

const fmt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
/** { 5000, g } → "5 kg"; { 395, g } → "395 g"; { 12, un } → "12 un" */
export function packText({ qty, unit }: Pack): string {
  if (unit === "g") return qty >= 1000 ? `${fmt(qty / 1000)} kg` : `${fmt(qty)} g`;
  if (unit === "ml") return qty >= 1000 ? `${fmt(qty / 1000)} L` : `${fmt(qty)} ml`;
  return `${fmt(qty)} un`;
}

/** Código de barras de produto (EAN-8, 12, 13 ou 14) com o dígito final certo; senão, null. */
export function cleanEan(code: string | null | undefined): string | null {
  const d = (code ?? "").trim();
  if (!/^(\d{8}|\d{12,14})$/.test(d) || /^0+$/.test(d)) return null;
  // Código que começa com 2 é interno da loja (balança): não identifica o produto fora dela
  const full = d.padStart(14, "0");
  if (d.length === 13 && d[0] === "2") return null;
  const sum = [...full.slice(0, 13)].reduce((s, x, i) => s + Number(x) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(full[13]) ? d.replace(/^0+(?=\d{8})/, "") : null;
}
