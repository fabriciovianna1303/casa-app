"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { todaySP } from "@/lib/dates";
import { plural } from "@/lib/today";
import { dueLabel, fixWho, parseRepeat, parseWho, repeatLabel, REPEATS, weekShare, whoOptions, type Task } from "@/lib/tasks";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { Avatar, CheckButton, HojeTabs, LoadError, NoticeBar, personTone } from "../parts";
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
  const open = data?.tasks.filter((t) => !t.done_at) ?? [];
  const rooms = new Set(data?.rooms.map((r) => r.id));
  const groups = data
    ? [...data.rooms.map((r) => ({ id: r.id, name: r.name, icon: r.icon, tasks: open.filter((t) => t.room_id === r.id) })),
       { id: "", name: "Outras", icon: null, tasks: open.filter((t) => !t.room_id || !rooms.has(t.room_id)) }].filter((g) => g.tasks.length)
    : [];

  return (
    <>
      <PageHeader title="Hoje" />
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        <HojeTabs />
        <LoadError api={api} />
        {!data ? !api.error && <div className="card h-64 animate-pulse" aria-busy="true" /> : (
          <>
            <QuickTask householdId={household.id} data={data} onAdded={api.load} />
            <NoticeBar api={api} />
            {open.length === 0 ? (
              <section className="card p-5 md:p-6">
                <h2 className="text-lg font-medium tracking-[-0.02em]">Nenhuma tarefa aberta</h2>
                <p className="mt-1 text-sm text-muted">Escreva uma acima ou comece por uma destas:</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {IDEAS.map((i) => (
                    <button key={i.name} className="chip min-h-11" onClick={() => setDraft({ name: i.name, minutes: i.minutes, ...parseRepeat(i.repeat), ...(data.people.length > 1 ? { turn_user: user.id, rotates: true } : {}) })}>
                      <Plus className="size-4" aria-hidden /> {i.name}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {data.people.length > 1 && (open.length > 0 || data.completions.length > 0) && <Share data={data} />}
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              {groups.map((g) => (
                <section key={g.id} className="card px-5 pt-5 pb-3" aria-label={g.name}>
                  <h2 className="mb-1 flex items-center gap-2 text-lg font-medium tracking-[-0.02em]">{g.icon && <span aria-hidden>{g.icon}</span>}{g.name}</h2>
                  <ul>{g.tasks.map((t) => <TaskRow key={t.id} task={t} api={api} data={data} onEdit={() => setDraft(t)} />)}</ul>
                </section>
              ))}
            </div>
            <TaskSheet draft={draft} householdId={household.id} data={data} onSaved={api.load} onClose={() => setDraft(null)} />
          </>
        )}
      </div>
    </>
  );
}

function TaskRow({ task, api, data, onEdit }: { task: Task; api: TasksApi; data: TasksData; onEdit: () => void }) {
  const today = todaySP();
  const late = task.due_on < today;
  return (
    <li className="flex min-h-14 items-center gap-2">
      <button onClick={onEdit} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Editar ${task.name}`}>
        <span className="min-w-0 flex-1">
          <span className="block font-medium break-words">{task.name}</span>
          <span className="block text-sm text-muted">{repeatLabel(task)}{task.rotates && data.people.length > 1 ? ", em rodízio" : ""}</span>
        </span>
        <span className={`shrink-0 text-sm ${late ? "font-medium text-danger" : task.due_on === today ? "font-medium" : "text-muted"}`}>{dueLabel(task.due_on, today)}</span>
      </button>
      <Avatar people={data.people} id={task.turn_user} />
      <CheckButton done={false} busy={!!api.busy} label={`Concluir ${task.name}`} onClick={() => api.complete(task)} />
    </li>
  );
}

function Share({ data }: { data: TasksData }) {
  const share = weekShare(data.completions, data.people);
  const total = share.reduce((s, p) => s + p.n, 0);
  return (
    <section className="card p-5" aria-label="Divisão da semana">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-medium tracking-[-0.02em]">Divisão da semana</h2>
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

/** Uma linha para anotar rápido: as escolhas só aparecem quando há texto */
function QuickTask({ householdId, data, onAdded }: { householdId: string; data: TasksData; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [due, setDue] = useState("");
  const [repeat, setRepeat] = useState("");
  const [who, setWho] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await createClient().from("tasks").insert({ household_id: householdId, name: name.trim(), due_on: due || todaySP(), ...parseRepeat(repeat), ...parseWho(fixWho(who, repeat)) });
    setBusy(false);
    if (error) return setMsg(ptError(error));
    setMsg("");
    setName("");
    setDue("");
    setRepeat("");
    setWho("");
    onAdded();
  }

  return (
    <form onSubmit={add} className="card p-1.5">
      <div className="flex items-center gap-2">
        <input className="min-h-12 min-w-0 flex-1 rounded-full bg-transparent px-4 text-base placeholder:text-muted" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nova tarefa" aria-label="Nova tarefa" />
        <button className="btn-primary size-12 shrink-0 px-0" disabled={busy || !name.trim()} aria-label="Adicionar tarefa"><Plus className="size-5" aria-hidden /></button>
      </div>
      {name.trim() && (
        <div className="flex flex-wrap gap-2 p-2.5">
          <input type="date" className="chip min-h-11 bg-transparent" value={due || todaySP()} onChange={(e) => setDue(e.target.value)} aria-label="Dia" />
          <select className="chip min-h-11 bg-transparent" value={repeat} onChange={(e) => { setRepeat(e.target.value); setWho((w) => fixWho(w, e.target.value)); }} aria-label="Repete">
            {REPEATS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <select className="chip min-h-11 bg-transparent" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Quem faz">
            {whoOptions(data.people, !!repeat).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      )}
      {msg && <p role="alert" className="px-4 pb-3 text-sm text-danger">{msg}</p>}
    </form>
  );
}
