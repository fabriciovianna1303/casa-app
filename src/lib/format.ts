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
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function formatQty(quantity: number | null, unit: string | null) {
  if (quantity == null && !unit) return "";
  const q = quantity == null ? "" : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(quantity);
  return [q, unit].filter(Boolean).join(" ");
}
