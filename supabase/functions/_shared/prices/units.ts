// Tamanho da embalagem a partir do nome do produto e preço por unidade de medida.
// Código puro (roda no Deno da Edge Function e no Node dos testes).

export type PackUnit = "g" | "ml" | "un";
export type Pack = { qty: number; unit: PackUnit };
export type UnitPrice = { value: number; per: "kg" | "L" | "un" };

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

/** "Arroz Tio João Pacote 5kg" → { qty: 5000, unit: "g" }. Devolve null quando não reconhece. */
export function parsePack(name: string): Pack | null {
  const s = name.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  // multipack: "6x350ml", "12 x 1l", "leve 3 pague 2" é ignorado
  const multi = s.match(/(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|litros?)\b/);
  if (multi) {
    const one = toBase(num(multi[2]), multi[3]);
    if (one) return { qty: round(one.qty * Number(multi[1])), unit: one.unit };
  }
  const m = [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gramas|mg|ml|l|lt|litros?)\b/g)].pop();
  if (m) {
    const b = toBase(num(m[1]), m[2]);
    if (b) return b;
  }
  const un = s.match(/(?:c\/|com|caixa com|pacote com)?\s*(\d+)\s*(?:unidades|unid|un|rolos|saches|sachets|capsulas)\b/);
  if (un) return { qty: Number(un[1]), unit: "un" };
  if (/\bduzia\b/.test(s)) return { qty: 12, unit: "un" };
  return null;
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
