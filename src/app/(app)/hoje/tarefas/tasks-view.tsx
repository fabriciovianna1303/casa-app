"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { todaySP } from "@/lib/dates";
import { plural } from "@/lib/today";
import { dueLabel, groupByDue, parseRepeat, repeatLabel, taskTime, weekShare, type Task } from "@/lib/tasks";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { Avatar, CheckButton, HojeTabs, LoadError, personTone } from "../parts";
import { TaskSheet, type Draft } from "../task-editor";
import { useTasks, type TasksApi, type TasksData } from "../use-tasks";

export function TasksView() {
  const { household } = useHousehold();
  return <TasksInner key={household.id} />;
}

/** Tarefas comuns para começar: abrem já preenchidas, nada é criado sem a pessoa salvar */
const IDEAS: { name: string; repeat: string; minutes: number }[] = [
  { name: "Limpar a cozinha", repeat: "1 day", minutes: 25 },
  { name: "Lavar o banheiro", repeat: "1 week", minutes: 30 },
  { name: "Passar aspirador", repeat: "3 day", minutes: 20 },
  { name: "Levar o lixo", repeat: "2 day", minutes: 5 },
];

function TasksInner() {
  const { household, user } = useHousehold();
  const api = useTasks(household.id);
  const [draft, setDraft] = useState<Draft | null>(null);
  const { data } = api;
  const today = todaySP();
  const open = data?.tasks.filter((t) => !t.done_at) ?? [];
  const groups = groupByDue(open, data?.routines ?? [], today);

  return (
    <>
      <PageHeader title="Hoje">
        {data && <button className="btn-primary max-md:hidden" onClick={() => setDraft({})}><Plus className="size-4.5" aria-hidden /> Nova tarefa</button>}
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        <HojeTabs />
        <LoadError api={api} />
        {!data ? !api.error && <div className="card h-64 animate-pulse" aria-busy="true" /> : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="space-y-4">
              {open.length === 0 && (
                <section className="card p-5 md:p-6">
                  <h2 className="card-title">Nenhuma tarefa aberta</h2>
                  <p className="mt-1 text-muted">Crie a sua ou comece por uma destas:</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button className="btn-primary" onClick={() => setDraft({})}><Plus className="size-4.5" aria-hidden /> Criar tarefa</button>
                    {IDEAS.map((i) => (
                      <button key={i.name} className="pill pill-soft" onClick={() => setDraft({ name: i.name, minutes: i.minutes, ...parseRepeat(i.repeat), ...(data.people.length > 1 ? { turn_user: user.id, rotates: true } : {}) })}>
                        {i.name}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {groups.map((g) => (
                <section key={g.id} className="card px-5 pt-5 pb-2 md:px-6" aria-label={g.label}>
                  <h2 className="card-title flex items-baseline justify-between gap-3">{g.label}<span className="text-sm font-normal text-muted" aria-label={plural(g.tasks.length, "tarefa", "tarefas")}>{g.tasks.length}</span></h2>
                  <ul className="mt-1 divide-y divide-border">{g.tasks.map((t) => <TaskRow key={t.id} task={t} today={today} api={api} data={data} onEdit={() => setDraft(t)} />)}</ul>
                </section>
              ))}
            </div>
            {data.people.length > 1 && (open.length > 0 || data.completions.length > 0) && <Share data={data} />}
            <TaskSheet draft={draft} householdId={household.id} data={data} onSaved={api.load} onClose={() => setDraft(null)} />
          </div>
        )}
      </div>
    </>
  );
}

function TaskRow({ task, today, api, data, onEdit }: { task: Task; today: string; api: TasksApi; data: TasksData; onEdit: () => void }) {
  const late = task.due_on < today;
  const time = taskTime(task, data.routines);
  const room = data.rooms.find((r) => r.id === task.room_id)?.name;
  const about = [task.repeat_unit ? repeatLabel(task) : "", room, task.rotates && data.people.length > 1 ? "em rodízio" : ""].filter(Boolean).join(", ");
  return (
    <li className="flex min-h-15 items-center gap-2">
      <CheckButton done={false} busy={!!api.busy} label={`Concluir ${task.name}`} onClick={() => api.complete(task)} />
      <button onClick={onEdit} className="flex min-h-15 min-w-0 flex-1 items-center gap-3 py-2 text-left" aria-label={`Editar ${task.name}`}>
        <span className="min-w-0 flex-1">
          <span className="block font-medium break-words">{task.name}</span>
          {about && <span className="block text-sm text-muted">{about}</span>}
        </span>
        <span className={`shrink-0 text-sm font-medium ${late ? "text-danger" : "text-muted"}`}>{task.due_on === today ? time : dueLabel(task.due_on, today)}</span>
      </button>
      <Avatar people={data.people} id={task.turn_user} />
    </li>
  );
}

function Share({ data }: { data: TasksData }) {
  const share = weekShare(data.completions, data.people);
  const total = share.reduce((s, p) => s + p.n, 0);
  return (
    <section className="card p-5 md:p-6" aria-label="Divisão da semana">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="card-title">Divisão da semana</h2>
        <p className="text-sm text-muted">{total ? plural(total, "feita", "feitas") : "Nenhuma feita ainda"}</p>
      </div>
      <ul className="mt-3 flex gap-1">
        {share.map((p) => (
          <li key={p.id} style={{ flexGrow: total ? p.n : 1 }} className={`min-w-fit basis-0 rounded-2xl px-4 py-2.5 text-sm font-medium ${personTone(data.people, p.id)}`}>{p.name} {p.n}</li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">No rodízio, ao concluir, a próxima vez passa para a outra pessoa.</p>
    </section>
  );
}
