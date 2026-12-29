import { normText } from "./search";

/** Tempo escrito num passo. Em faixas ("10 a 15 minutos") `seconds` é o menor e `upTo` o maior. */
export type StepTime = { seconds: number; upTo: number | null };

const ONES: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
const TENS: Record<string, number> = { dez: 10, doze: 12, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, noventa: 90 };
const NUM = `(?:\\d+\\s+e\\s+1/2|\\d+\\s+1/2|1/2|\\d+(?:[.,]\\d+)?|(?:vinte|trinta|quarenta|cinquenta)\\s+e\\s+(?:${Object.keys(ONES).join("|")})|${[...Object.keys(TENS), ...Object.keys(ONES)].join("|")})`;
const MIN = "(?:minutos?|mins?)(?![a-z])";
const HOUR = "(?:horas?|hrs?|h)(?![a-z])";
const SEC = "(?:segundos?|segs?)(?![a-z])";
const TIME = new RegExp(
  `(?<![\\w/.,])(?:(meia)\\s+hora(?![a-z])|(${NUM})(?:\\s*(?:a|ou|ate|-|–)\\s*(${NUM}))?\\s*(?:(${HOUR})(?:\\s*(?:e\\s+)?(${NUM})\\s*${MIN}|\\s+e\\s+(meia)(?![a-z])|(\\d{2})(?!\\d))?|(${MIN})(?:\\s+e\\s+(meio)(?![a-z]))?|${SEC}))`,
  "g",
);
/** "a cada 5 minutos", "nos últimos 5 minutos": não é tempo de espera do passo */
const NOT_BEFORE = /(\bcada|\bultimos|\bfaltando|\bfaltarem|\bintervalos de)\s*$/;
const NOT_AFTER = /^\s*(antes\b|de antecedencia\b)/;
const MAX = 24 * 3600;

function toNumber(s: string): number {
  const half = s.match(/^(?:(\d+)\s+(?:e\s+)?)?1\/2$/);
  if (half) return Number(half[1] ?? 0) + 0.5;
  if (/^\d/.test(s)) return Number(s.replace(",", "."));
  return s.split(/\s+e\s+/).reduce((sum, w) => sum + (TENS[w] ?? ONES[w] ?? 0), 0);
}

/** Tempos citados no passo, na ordem do texto e sem repetir. */
export function stepTimes(step: string): StepTime[] {
  const text = normText(step);
  const found: (StepTime & { end: number })[] = [];
  for (const m of text.matchAll(TIME)) {
    const [all, halfHour, a, b, hour, extraMin, hourHalf, glued, min, minHalf] = m;
    const end = m.index + all.length;
    let low: number;
    let high: number | null = null;
    if (halfHour) low = 1800;
    else {
      const unit = hour ? 3600 : min ? 60 : 1;
      const extra = extraMin ? toNumber(extraMin) * 60 : glued ? Number(glued) * 60 : hourHalf ? 1800 : minHalf ? 30 : 0;
      low = toNumber(a) * unit + (b ? 0 : extra);
      if (b) high = toNumber(b) * unit + extra;
    }
    const prev = found.at(-1);
    // "1 hora a 1 hora e meia": as duas pontas têm unidade própria
    if (prev && prev.upTo == null && low > prev.seconds && /^\s*(a|ou|ate|-|–)\s*$/.test(text.slice(prev.end, m.index))) {
      prev.upTo = Math.round(high ?? low);
      prev.end = end;
      continue;
    }
    if (NOT_BEFORE.test(text.slice(0, m.index)) || NOT_AFTER.test(text.slice(end))) continue;
    if (low <= 0 || low > MAX) continue;
    found.push({ seconds: Math.round(low), upTo: high != null && high > low ? Math.round(high) : null, end });
  }
  const seen = new Set<string>();
  return found
    .map(({ seconds, upTo }) => ({ seconds, upTo }))
    .filter((t) => !seen.has(`${t.seconds}-${t.upTo}`) && !!seen.add(`${t.seconds}-${t.upTo}`));
}

/** 5400 → "1 h 30 min"; 90 → "1 min 30 s" */
export function timeText(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(" ") || "0 s";
}

/** Contagem: "4:05", "1:20:00" */
export function clockText(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(t % 60)}` : `${m}:${two(t % 60)}`;
}

/**
 * Cronômetro guardado pela hora em que termina, não por contagem: continua certo se a tela apagar ou o app recarregar.
 * Pausado: `endsAt` nulo e `left` com o que falta (ms).
 */
export type KitchenTimer = { id: string; step: number; seconds: number; upTo: number | null; endsAt: number | null; left: number };

export const startTimer = (id: string, step: number, time: StepTime, now: number): KitchenTimer => ({ id, step, ...time, endsAt: now + time.seconds * 1000, left: time.seconds * 1000 });
export const timeLeft = (t: KitchenTimer, now: number) => (t.endsAt == null ? t.left : Math.max(0, t.endsAt - now));
export const isRinging = (t: KitchenTimer, now: number) => t.endsAt != null && t.endsAt <= now;
export const togglePause = (t: KitchenTimer, now: number): KitchenTimer => (t.endsAt == null ? { ...t, endsAt: now + t.left } : { ...t, endsAt: null, left: timeLeft(t, now) });
/** Mais um minuto; se já tocou, volta a contar a partir de agora. */
export const addMinute = (t: KitchenTimer, now: number): KitchenTimer => (t.endsAt == null ? { ...t, left: t.left + 60_000 } : { ...t, endsAt: Math.max(t.endsAt, now) + 60_000 });
