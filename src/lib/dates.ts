/** Datas "puras" (AAAA-MM-DD) no fuso de São Paulo, sem surpresas de fuso. */
const TZ = "America/Sao_Paulo";

export function todaySP(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const toUTC = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

/** b - a em dias */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

export function addDays(d: string, n: number): string {
  return new Date(toUTC(d) + n * 86400000).toISOString().slice(0, 10);
}

export function addMonths(d: string, n: number): string {
  const y = +d.slice(0, 4);
  const m = +d.slice(5, 7) - 1 + n;
  const day = +d.slice(8, 10);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
}

/** "12/03/2026" a partir de "2026-03-12" */
export function formatDay(d: string): string {
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
}

/** "12/03" */
export function formatShortDay(d: string): string {
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
}

/** "3 anos e 2 meses", "5 meses", "2 semanas" */
export function ageText(birth: string, today = todaySP()): string {
  let months = (+today.slice(0, 4) - +birth.slice(0, 4)) * 12 + (+today.slice(5, 7) - +birth.slice(5, 7));
  if (+today.slice(8, 10) < +birth.slice(8, 10)) months--;
  if (months < 1) {
    const w = Math.max(0, Math.floor(daysBetween(birth, today) / 7));
    return `${w} ${w === 1 ? "semana" : "semanas"}`;
  }
  const y = Math.floor(months / 12);
  const m = months % 12;
  const ys = y ? `${y} ${y === 1 ? "ano" : "anos"}` : "";
  const ms = m ? `${m} ${m === 1 ? "mês" : "meses"}` : "";
  return [ys, ms].filter(Boolean).join(" e ");
}

/** "hoje", "amanhã", "em 5 dias", "há 2 dias" */
export function relativeDays(target: string, today = todaySP()): string {
  const n = daysBetween(today, target);
  if (n === 0) return "hoje";
  if (n === 1) return "amanhã";
  if (n === -1) return "ontem";
  return n > 0 ? `em ${n} dias` : `há ${-n} dias`;
}
