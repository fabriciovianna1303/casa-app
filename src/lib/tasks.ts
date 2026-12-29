/** Tarefas da casa: textos, rodízio e montagem do dia por períodos. Código puro. */
import { daysBetween, formatShortDay } from "./dates";
import { weekdayName } from "./recipes/week";
import type { Meal } from "./types";

export type RepeatUnit = "day" | "week" | "month";
export type Task = {
  id: string;
  household_id: string;
  name: string;
  room_id: string | null;
  routine_id: string | null;
  /** AAAA-MM-DD da próxima vez */
  due_on: string;
  /** HH:MM:SS */
  start_time: string | null;
  minutes: number | null;
  repeat_every: number | null;
  repeat_unit: RepeatUnit | null;
  /** De quem é a vez; nulo = quem puder */
  turn_user: string | null;
  rotates: boolean;
  done_at: string | null;
};
export type Routine = { id: string; household_id: string; name: string; start_time: string | null };
export type Completion = { id: string; task_id: string; done_by: string | null; done_on: string; created_at: string };
export type Person = { id: string; name: string };

/** Valor da caixa de escolha: "1 week". Vazio = não repete */
export const REPEATS: { value: string; label: string }[] = [
  { value: "", label: "Não repete" },
  { value: "1 day", label: "Todo dia" },
  { value: "2 day", label: "A cada 2 dias" },
  { value: "3 day", label: "A cada 3 dias" },
  { value: "1 week", label: "Toda semana" },
  { value: "2 week", label: "A cada 15 dias" },
  { value: "1 month", label: "Todo mês" },
  { value: "3 month", label: "A cada 3 meses" },
  { value: "6 month", label: "A cada 6 meses" },
];
type Repeat = Pick<Task, "repeat_every" | "repeat_unit">;
export const repeatValue = (t: Repeat) => (t.repeat_unit ? `${t.repeat_every} ${t.repeat_unit}` : "");
export const repeatLabel = (t: Repeat) => REPEATS.find((r) => r.value === repeatValue(t))?.label ?? "Repete";
export function parseRepeat(value: string): Repeat {
  const [n, unit] = value.split(" ");
  return unit ? { repeat_every: Number(n), repeat_unit: unit as RepeatUnit } : { repeat_every: null, repeat_unit: null };
}

/** Quem faz, numa escolha só: "" = quem puder, "f:id" = sempre a mesma pessoa, "r:id" = reveza, começando por ela */
export type Who = Pick<Task, "turn_user" | "rotates">;
export const whoValue = (t: Who) => (t.turn_user ? `${t.rotates ? "r" : "f"}:${t.turn_user}` : "");
export const parseWho = (v: string): Who => ({ turn_user: v.slice(2) || null, rotates: v.startsWith("r:") });
export function whoOptions(people: Person[], repeats: boolean): { value: string; label: string }[] {
  return [
    { value: "", label: "Quem puder" },
    ...(repeats && people.length > 1 ? people.map((p) => ({ value: `r:${p.id}`, label: `Reveza, vez de ${p.name}` })) : []),
    ...people.map((p) => ({ value: `f:${p.id}`, label: repeats ? `Sempre ${p.name}` : p.name })),
  ];
}
/** Sem repetição não há rodízio: a escolha vira só a pessoa */
export const fixWho = (who: string, repeat: string) => (repeat ? who : who.replace(/^r:/, "f:"));

export const hhmm = (time: string | null) => time?.slice(0, 5) ?? "";

export function dueLabel(due: string, today: string): string {
  const n = daysBetween(today, due);
  if (n < 0) return n === -1 ? "1 dia atrasada" : `${-n} dias atrasada`;
  if (n === 0) return "Hoje";
  if (n === 1) return "Amanhã";
  return n < 7 ? weekdayName(due) : formatShortDay(due);
}

/** Hora da tarefa; dentro de uma rotina, a hora é a da rotina */
export const taskTime = (t: Pick<Task, "routine_id" | "start_time">, routines: Pick<Routine, "id" | "start_time">[]) =>
  hhmm(t.routine_id ? (routines.find((r) => r.id === t.routine_id)?.start_time ?? null) : t.start_time);

export type DueGroup = { id: "atrasadas" | "hoje" | "proximos"; label: string; tasks: Task[] };
/** Abertas por urgência, sem grupos vazios. Dentro do grupo: dia, depois hora (sem hora no fim), depois nome. */
export function groupByDue(tasks: Task[], routines: Pick<Routine, "id" | "start_time">[], today: string): DueGroup[] {
  const key = (t: Task) => `${t.due_on} ${taskTime(t, routines) || "99:99"}`;
  const sorted = [...tasks].sort((a, b) => key(a).localeCompare(key(b)) || a.name.localeCompare(b.name, "pt-BR"));
  const groups: DueGroup[] = [
    { id: "atrasadas", label: "Atrasadas", tasks: sorted.filter((t) => t.due_on < today) },
    { id: "hoje", label: "Hoje", tasks: sorted.filter((t) => t.due_on === today) },
    { id: "proximos", label: "Próximos dias", tasks: sorted.filter((t) => t.due_on > today) },
  ];
  return groups.filter((g) => g.tasks.length);
}

const clock = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** "17:40" no horário de Brasília */
export const timeSP = (now = new Date()) => clock.format(now);

export type PeriodId = "manha" | "tarde" | "noite";
export const PERIODS: { id: PeriodId; label: string }[] = [
  { id: "manha", label: "Manhã" },
  { id: "tarde", label: "Tarde" },
  { id: "noite", label: "Noite" },
];
export const periodOf = (time: string): PeriodId => (time < "12:00" ? "manha" : time < "18:00" ? "tarde" : "noite");

/** `completion`: já feita hoje */
export type DayTask = { task: Task; completion: Completion | null };
export type DayMeal = { id: string; meal: Meal; title: string; recipe_id: string };
export type DayEntry =
  | { kind: "task"; time: string; item: DayTask }
  | { kind: "routine"; time: string; routine: Routine; items: DayTask[] }
  | { kind: "meal"; time: string; meal: DayMeal };
export type Day = { periods: Record<PeriodId, DayEntry[]>; untimed: DayEntry[]; left: number; next: DayTask | null };

/** O cardápio não guarda hora: isto só diz em que altura do dia a refeição aparece */
const MEAL_SLOT: Record<Meal, string> = { cafe: "07:30", almoco: "12:00", lanche: "16:00", jantar: "19:30" };

export const entryTasks = (e: DayEntry): DayTask[] => (e.kind === "task" ? [e.item] : e.kind === "routine" ? e.items : []);

/** Tarefas de hoje e atrasadas, mais as já feitas hoje, na ordem do dia. Tarefa de rotina segue a hora da rotina. */
export function buildDay(tasks: Task[], routines: Routine[], completions: Completion[], meals: DayMeal[], today: string): Day {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const items: DayTask[] = completions.flatMap((c) => {
    const task = byId.get(c.task_id);
    return c.done_on === today && task ? [{ task, completion: c }] : [];
  });
  for (const task of tasks) if (!task.done_at && task.due_on <= today) items.push({ task, completion: null });
  items.sort((a, b) => a.task.name.localeCompare(b.task.name, "pt-BR"));

  const entries: DayEntry[] = [];
  for (const routine of routines) {
    const own = items.filter((i) => i.task.routine_id === routine.id);
    if (own.length) entries.push({ kind: "routine", time: hhmm(routine.start_time), routine, items: own });
  }
  const known = new Set(routines.map((r) => r.id));
  for (const item of items) if (!item.task.routine_id || !known.has(item.task.routine_id)) entries.push({ kind: "task", time: hhmm(item.task.start_time), item });
  for (const meal of meals) entries.push({ kind: "meal", time: MEAL_SLOT[meal.meal], meal });
  entries.sort((a, b) => a.time.localeCompare(b.time));

  const periods: Day["periods"] = { manha: [], tarde: [], noite: [] };
  const untimed: DayEntry[] = [];
  for (const e of entries) (e.time ? periods[periodOf(e.time)] : untimed).push(e);
  const pending = [...periods.manha, ...periods.tarde, ...periods.noite, ...untimed].flatMap(entryTasks).filter((i) => !i.completion);
  return { periods, untimed, left: pending.length, next: pending[0] ?? null };
}

/** Quantas cada pessoa fez, na ordem da casa */
export function weekShare(completions: Completion[], people: Person[]) {
  return people.map((p) => ({ ...p, n: completions.filter((c) => c.done_by === p.id).length }));
}
