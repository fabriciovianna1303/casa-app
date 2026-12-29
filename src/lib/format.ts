import { pluralUnit } from "./recipes/scale";

const TZ = "America/Sao_Paulo";

export function formatDate(iso: string | Date) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(
    typeof iso === "string" ? new Date(iso) : iso,
  );
}

export function formatBRL(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

/** "2,5" ou "2.5" → 2.5; vazio → null */
export function parseDecimal(input: string): number | null {
  const s = input.trim().replace(/\s/g, "").replace(/^R\$/i, "");
  if (!s) return null;
  // "1.299" ou "1.299.000" (sem vírgula) é milhar em português, não decimal
  const thousands = !s.includes(",") && /^\d{1,3}(\.\d{3})+$/.test(s);
  const normalized = s.includes(",") || thousands ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  // Negativo ou texto inválido não vale como número
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** "200 g", "1 maço", "2 maços" */
export function formatQty(quantity: number | null, unit: string | null) {
  if (quantity == null && !unit) return "";
  const q = quantity == null ? "" : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(quantity);
  return [q, unit && pluralUnit(unit, quantity)].filter(Boolean).join(" ");
}
