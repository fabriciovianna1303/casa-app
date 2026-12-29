"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChefHat, ChevronDown, ChevronRight, Moon, Pencil, Sun, Sunrise } from "lucide-react";
import { mealLabel } from "@/lib/recipes/week";
import { dueLabel, entryTasks, hhmm, PERIODS, periodOf, repeatLabel, timeSP, type Day, type DayEntry, type DayTask, type PeriodId, type Routine } from "@/lib/tasks";
import { greeting, longDate, plural } from "@/lib/today";
import { Avatar, CheckButton } from "./parts";
import type { TasksApi, TasksData } from "./use-tasks";

const LOOK = { manha: { Icon: Sunrise, tone: "bg-lime" }, tarde: { Icon: Sun, tone: "bg-peach" }, noite: { Icon: Moon, tone: "bg-lilac" } } as const;

/** Hora de Brasília, atualizada a cada meio minuto */
export function useClock(): string {
  const [time, setTime] = useState(() => timeSP());
  useEffect(() => {
    const t = setInterval(() => setTime(timeSP()), 30_000);
    return () => clearInterval(t);
  }, []);
  return time;
}

type Shared = { api: TasksApi; data: TasksData; today: string; onEdit: (t: DayTask["task"]) => void };

/** O dia em períodos que abrem e fecham. O que já passou e está todo feito começa fechado. */
export function DayCard({ day, onEditRoutine, ...shared }: Shared & { day: Day; onEditRoutine: (r: Routine) => void }) {
  const clock = useClock();
  const current = PERIODS.findIndex((p) => p.id === periodOf(clock));
  const [toggled, setToggled] = useState<Partial<Record<PeriodId, boolean>>>({});
  const title = longDate();

  return (
    <section className="card p-5 md:p-6" aria-label="Linha do dia">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{greeting()}</p>
          <h2 className="text-lg font-medium tracking-[-0.02em]">{title.charAt(0).toUpperCase() + title.slice(1)}</h2>
        </div>
        <p className="shrink-0 text-sm text-muted">{day.left ? (day.left === 1 ? "Falta 1" : `Faltam ${day.left}`) : ""}</p>
      </div>
      {PERIODS.map((p, i) => {
        const entries = day.periods[p.id];
        const tasks = entries.flatMap(entryTasks);
        const done = tasks.filter((t) => t.completion).length;
        const open = toggled[p.id] ?? (i >= current || done < tasks.length);
        const { Icon, tone } = LOOK[p.id];
        const before = entries.filter((e) => i < current || (i === current && e.time <= clock));
        return (
          <div key={p.id} className="py-0.5">
            <button className="flex min-h-11 w-full items-center gap-2.5 text-left" aria-expanded={open} onClick={() => setToggled((t) => ({ ...t, [p.id]: !open }))}>
              <span className={`flex items-center gap-2 rounded-full py-1.5 pr-3.5 pl-3 text-sm font-medium ${tone}`}><Icon className="size-4" aria-hidden />{p.label}</span>
              <span className="flex-1 text-sm text-muted">
                {tasks.length ? (done === tasks.length ? plural(done, "feita", "feitas") : `${done} de ${tasks.length} ${tasks.length === 1 ? "feita" : "feitas"}`) : entries.length ? "" : "Livre"}
              </span>
              <ChevronDown className={`size-4.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            </button>
            {open && before.map((e) => <Entry key={entryKey(e)} entry={e} onEditRoutine={onEditRoutine} {...shared} />)}
            {i === current && (
              <p className="flex items-center gap-2.5 py-1 text-sm font-medium"><span className="w-11 shrink-0">{clock}</span><span className="h-0.5 flex-1 rounded-full bg-foreground" aria-hidden /><span className="text-xs">Agora</span></p>
            )}
            {open && entries.slice(before.length).map((e) => <Entry key={entryKey(e)} entry={e} onEditRoutine={onEditRoutine} {...shared} />)}
          </div>
        );
      })}
    </section>
  );
}

export const entryKey = (e: DayEntry) => (e.kind === "task" ? (e.item.completion?.id ?? e.item.task.id) : e.kind === "routine" ? e.routine.id : e.meal.id);

export function Entry({ entry: e, onEditRoutine, untimed, ...shared }: Shared & { entry: DayEntry; onEditRoutine: (r: Routine) => void; untimed?: boolean }) {
  // Refeição não tem hora marcada: a coluna fica vazia
  const time = !untimed && <span className="w-11 shrink-0 pt-4 text-sm text-muted">{e.kind === "meal" ? "" : e.time}</span>;
  if (e.kind === "meal") {
    return (
      <div className="flex gap-2.5">
        {time}
        <Link href={`/receitas/${e.meal.recipe_id}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-peach"><ChefHat className="size-5" aria-hidden /></span>
          <span className="min-w-0 flex-1"><span className="block font-medium break-words">{e.meal.title}</span><span className="block text-sm text-muted">{mealLabel(e.meal.meal)}, do cardápio</span></span>
          <ChevronRight className="size-4.5 shrink-0 text-muted" aria-hidden />
        </Link>
      </div>
    );
  }
  if (e.kind === "task") return <div className="flex gap-2.5">{time}<TaskLine item={e.item} {...shared} /></div>;
  const done = e.items.filter((i) => i.completion).length;
  return (
    <div className="flex gap-2.5 py-1.5">
      {time}
      <section className="min-w-0 flex-1 rounded-[22px] bg-lilac px-4 pt-1.5 pb-2" aria-label={e.routine.name}>
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 font-medium break-words">{e.routine.name}</h3>
          <span className="text-sm">{done} de {e.items.length}</span>
          <button className="-mr-2.5 grid size-11 shrink-0 place-items-center rounded-full" aria-label={`Editar a rotina ${e.routine.name}`} onClick={() => onEditRoutine(e.routine)}><Pencil className="size-4" aria-hidden /></button>
        </div>
        <div className="mb-1 h-1.5 overflow-hidden rounded-full bg-foreground/15" aria-hidden><div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${(done / e.items.length) * 100}%` }} /></div>
        {e.items.map((i) => <TaskLine key={i.completion?.id ?? i.task.id} item={i} compact {...shared} />)}
      </section>
    </div>
  );
}

function TaskLine({ item: { task, completion }, compact, api, data, today, onEdit }: Shared & { item: DayTask; compact?: boolean }) {
  const late = !completion && task.due_on < today;
  const room = data.rooms.find((r) => r.id === task.room_id)?.name;
  const about = [task.minutes ? `${task.minutes} min` : "", room ?? "", !room && task.repeat_unit ? repeatLabel(task) : ""].filter(Boolean).join(", ");
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <button onClick={() => onEdit(task)} aria-label={`Editar ${task.name}`} className={`min-w-0 flex-1 text-left ${compact ? "min-h-11" : "min-h-14"} ${completion ? "line-through decoration-foreground/40" : ""}`}>
        <span className={`block break-words ${compact ? "text-sm" : "font-medium"}`}>{task.name}</span>
        {late ? <span className="block text-sm font-medium text-danger">{dueLabel(task.due_on, today)}</span> : !compact && about && <span className="block text-sm text-muted">{about}</span>}
      </button>
      {/* Feita: mostra quem fez; aberta: de quem é a vez */}
      <Avatar people={data.people} id={completion ? completion.done_by : task.turn_user} />
      <CheckButton
        done={!!completion}
        busy={!!api.busy}
        label={completion ? `Desmarcar ${task.name}` : `Concluir ${task.name}`}
        onClick={() => (completion ? api.undo(completion.id) : api.complete(task))}
      />
    </div>
  );
}

export function NextCard({ next, api, data }: { next: DayTask; api: TasksApi; data: TasksData }) {
  const { task } = next;
  const routine = data.routines.find((r) => r.id === task.routine_id);
  const time = hhmm(routine ? routine.start_time : task.start_time);
  return (
    <section className="card bg-lime p-5" aria-label="A seguir">
      <div className="flex min-h-7 items-center justify-between gap-2 text-sm"><p>A seguir{time ? `, ${time}` : ""}</p><Avatar people={data.people} id={task.turn_user} /></div>
      <p className="mt-2 text-2xl font-medium tracking-[-0.03em] break-words">{task.name}</p>
      {(task.minutes || routine) && <p className="mt-1 text-sm">{[routine?.name, task.minutes ? `cerca de ${task.minutes} min` : ""].filter(Boolean).join(", ")}</p>}
      <button className="btn-primary mt-4" disabled={!!api.busy} onClick={() => api.complete(task)}>Concluir</button>
    </section>
  );
}
