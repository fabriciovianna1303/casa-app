/** Ajuste de porções e formatação de quantidades ("1/2 xícara", "1 e 1/2"). */

export function scaleQuantity(q: number | null, from: number | null, to: number | null): number | null {
  if (q == null) return null;
  if (!from || !to || from === to) return q;
  return (q * to) / from;
}

const FRACTIONS: [number, string][] = [
  [1 / 4, "1/4"],
  [1 / 3, "1/3"],
  [1 / 2, "1/2"],
  [2 / 3, "2/3"],
  [3 / 4, "3/4"],
];

/** Mostra frações comuns para medidas caseiras e decimais para g/ml/kg. */
export function formatAmount(q: number | null, unit: string | null): string {
  if (q == null) return "";
  const metric = !!unit && /^(g|kg|ml|l|mg)$/i.test(unit.trim());
  if (metric) {
    const rounded = q >= 100 ? Math.round(q / 5) * 5 : q >= 10 ? Math.round(q) : Math.round(q * 10) / 10;
    return rounded.toLocaleString("pt-BR");
  }
  const whole = Math.floor(q + 1e-9);
  const frac = q - whole;
  if (frac < 0.06) return whole > 0 ? String(whole) : (Math.round(q * 100) / 100).toLocaleString("pt-BR");
  if (frac > 0.94) return String(whole + 1);
  const near = FRACTIONS.find(([v]) => Math.abs(v - frac) < 0.06);
  if (near) return whole ? `${whole} e ${near[1]}` : near[1];
  return (Math.round(q * 10) / 10).toLocaleString("pt-BR");
}

/** "pacote" → "pacotes", "colher de sopa" → "colheres de sopa"; abreviações (g, kg, ml, un) ficam iguais. */
export function pluralUnit(unit: string, q: number | null): string {
  if (q == null || q <= 1 || /^(g|kg|mg|ml|l|un|und|cx|pct|dz)\.?$/i.test(unit)) return unit;
  const [first, ...rest] = unit.split(" ");
  if (/s$/i.test(first)) return unit;
  const plural = /ão$/i.test(first) ? first.replace(/ão$/i, "ões") : /[rz]$/i.test(first) ? `${first}es` : /l$/i.test(first) ? first.replace(/l$/i, "is") : /[aeiouáéíóú]$/i.test(first) ? `${first}s` : first;
  return [plural, ...rest].join(" ");
}

/** "2 xícaras de farinha", "3 ovos", "sal (a gosto)" */
export function ingredientText(q: number | null, unit: string | null, item: string, note: string | null): string {
  const amount = formatAmount(q, unit);
  const u = unit?.trim() ? pluralUnit(unit.trim(), q) : undefined;
  let text: string;
  if (u && amount) text = `${amount} ${u} de ${item}`;
  else if (u) text = `${u} de ${item}`;
  else if (amount) text = `${amount} ${item}`;
  else text = item;
  return note ? `${text} (${note})` : text;
}
