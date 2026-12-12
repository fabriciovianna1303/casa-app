import { addDays, daysBetween, todaySP } from "./dates";
import type { PetEvent, PetEventKind, PetPurchase, PetPurchaseCategory } from "./types";

export const EVENT_KINDS: { id: PetEventKind; label: string; icon: string }[] = [
  { id: "vacina", label: "Vacina", icon: "💉" },
  { id: "vermifugo", label: "Vermífugo", icon: "💊" },
  { id: "antipulgas", label: "Antipulgas", icon: "🛡️" },
  { id: "exame", label: "Exame", icon: "🔬" },
  { id: "consulta", label: "Consulta", icon: "🩺" },
  { id: "peso", label: "Peso", icon: "⚖️" },
  { id: "outro", label: "Outro", icon: "📝" },
];

export const kindLabel = (k: PetEventKind) => EVENT_KINDS.find((x) => x.id === k)?.label ?? k;
export const kindIcon = (k: PetEventKind) => EVENT_KINDS.find((x) => x.id === k)?.icon ?? "📝";

export const PURCHASE_CATEGORIES: { id: PetPurchaseCategory; label: string }[] = [
  { id: "racao", label: "Ração" },
  { id: "areia", label: "Areia" },
  { id: "petisco", label: "Petisco" },
  { id: "remedio", label: "Remédio" },
  { id: "outro", label: "Outro" },
];

/** Intervalos usuais para sugerir a próxima data (o usuário confirma). */
export const NEXT_SUGGESTION: Partial<Record<PetEventKind, { months: number; label: string }>> = {
  vacina: { months: 12, label: "1 ano" },
  vermifugo: { months: 3, label: "3 meses" },
  antipulgas: { months: 1, label: "1 mês" },
  exame: { months: 12, label: "1 ano" },
  consulta: { months: 12, label: "1 ano" },
};

/** Pesos em ordem de data (para o gráfico). */
export function weightSeries(events: PetEvent[]) {
  return events
    .filter((e) => e.weight_kg != null)
    .map((e) => ({ date: e.event_date, kg: Number(e.weight_kg) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type Supply = {
  key: string;
  name: string;
  category: PetPurchaseCategory;
  last: PetPurchase;
  /** dias que uma compra costuma durar */
  lastsDays: number | null;
  basis: "informado" | "media" | null;
  runsOut: string | null;
  daysLeft: number | null;
};

/**
 * Estimativa de "acabando": usa a duração informada na última compra;
 * sem ela, a média de dias entre as compras do mesmo item (precisa de 2+ compras).
 */
export function supplies(purchases: PetPurchase[], today = todaySP()): Supply[] {
  const groups = new Map<string, PetPurchase[]>();
  for (const p of purchases) {
    const key = p.item_name.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const out: Supply[] = [];
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => b.purchased_at.localeCompare(a.purchased_at) || b.created_at.localeCompare(a.created_at));
    const last = sorted[0];
    let lastsDays: number | null = last.lasts_days;
    let basis: Supply["basis"] = lastsDays ? "informado" : null;
    if (!lastsDays && sorted.length >= 2) {
      const gaps: number[] = [];
      for (let i = 0; i < sorted.length - 1 && i < 4; i++) {
        const g = daysBetween(sorted[i + 1].purchased_at, sorted[i].purchased_at);
        if (g > 0) gaps.push(g);
      }
      if (gaps.length) {
        lastsDays = Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length);
        basis = "media";
      }
    }
    const runsOut = lastsDays ? addDays(last.purchased_at, lastsDays) : null;
    out.push({
      key,
      name: last.item_name,
      category: last.category,
      last,
      lastsDays,
      basis,
      runsOut,
      daysLeft: runsOut ? daysBetween(today, runsOut) : null,
    });
  }
  // Os que acabam primeiro vêm antes; sem estimativa por último
  return out.sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) || a.name.localeCompare(b.name));
}

/** Situação de um lembrete para a tela. */
export function reminderState(nextDate: string, remindDays: number, today = todaySP()) {
  const left = daysBetween(today, nextDate);
  if (left < 0) return { tone: "late" as const, left };
  if (left <= remindDays) return { tone: "soon" as const, left };
  return { tone: "ok" as const, left };
}
