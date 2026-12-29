"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { todaySP } from "@/lib/dates";
import { fixWho, hhmm, parseRepeat, parseWho, REPEATS, repeatValue, whoOptions, whoValue, type Routine, type Task } from "@/lib/tasks";
import { Sheet } from "@/components/sheet";
import type { TasksData } from "./use-tasks";

export type Draft = Partial<Task>;
type Props = { householdId: string; data: TasksData; onSaved: () => void; onClose: () => void };
const NEW = "nova";

export function TaskSheet({ draft, ...rest }: Props & { draft: Draft | null }) {
  return (
    <Sheet open={!!draft} title={draft?.id ? "Editar tarefa" : "Nova tarefa"} onClose={rest.onClose}>
      {draft && <TaskForm key={draft.id ?? "nova"} draft={draft} {...rest} />}
    </Sheet>
  );
}

function TaskForm({ draft, householdId, data, onSaved, onClose }: Props & { draft: Draft }) {
  const [name, setName] = useState(draft.name ?? "");
  const [due, setDue] = useState(draft.due_on ?? todaySP());
  const [time, setTime] = useState(hhmm(draft.start_time ?? null));
  const [minutes, setMinutes] = useState(draft.minutes ? String(draft.minutes) : "");
  const [repeat, setRepeat] = useState(repeatValue({ repeat_every: draft.repeat_every ?? null, repeat_unit: draft.repeat_unit ?? null }));
  // Quem saiu da casa não aparece mais nas opções
  const turn = data.people.some((p) => p.id === draft.turn_user) ? draft.turn_user! : null;
  const [who, setWho] = useState(whoValue({ turn_user: turn, rotates: draft.rotates ?? false }));
  const [room, setRoom] = useState(draft.room_id ?? "");
  const [routine, setRoutine] = useState(data.routines.some((r) => r.id === draft.routine_id) ? draft.routine_id! : "");
  const [newRoutine, setNewRoutine] = useState({ name: "", time: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setMsg("Dê um nome para a tarefa.");
    if (routine === NEW && !newRoutine.name.trim()) return setMsg("Dê um nome para a rotina.");
    setBusy(true);
    setMsg("");
    const supabase = createClient();
    let routineId: string | null = routine || null;
    if (routine === NEW) {
      const { data: r, error } = await supabase.from("routines").insert({ household_id: householdId, name: newRoutine.name.trim(), start_time: newRoutine.time || null }).select().single();
      if (error) {
        setBusy(false);
        return setMsg(ptError(error));
      }
      routineId = (r as Routine).id;
    }
    const row = {
      name: name.trim(), due_on: due, start_time: routineId ? null : time || null, minutes: minutes ? Number(minutes) : null,
      room_id: room || null, routine_id: routineId, ...parseRepeat(repeat), ...parseWho(fixWho(who, repeat)),
    };
    const { error } = draft.id
      ? await supabase.from("tasks").update(row).eq("id", draft.id)
      : await supabase.from("tasks").insert({ household_id: householdId, ...row });
    setBusy(false);
    if (error) {
      // A rotina já foi criada: tentar de novo não pode criar outra igual
      if (routine === NEW) onSaved();
      return setMsg(ptError(error));
    }
    onSaved();
    onClose();
  }

  async function remove() {
    if (!confirm(`Apagar a tarefa “${draft.name}”? O histórico dela também sai da divisão da semana.`)) return;
    setBusy(true);
    const { error } = await createClient().from("tasks").delete().eq("id", draft.id!);
    setBusy(false);
    if (error) return setMsg(ptError(error));
    onSaved();
    onClose();
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <label className="block"><span className="label">Tarefa</span>
        <input className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Limpar a cozinha" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block min-w-0"><span className="label">{repeat ? "Próxima vez" : "Dia"}</span>
          <input type="date" className="input" required value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label className="block min-w-0"><span className="label">Repete</span>
          <select className="input" value={repeat} onChange={(e) => { setRepeat(e.target.value); setWho((w) => fixWho(w, e.target.value)); }}>
            {!REPEATS.some((r) => r.value === repeat) && <option value={repeat}>Repete</option>}
            {REPEATS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
      </div>
      <label className="block"><span className="label">Quem faz</span>
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          {whoOptions(data.people, !!repeat).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className="block"><span className="label">Rotina</span>
        <select className="input" value={routine} onChange={(e) => setRoutine(e.target.value)}>
          <option value="">Nenhuma</option>
          {data.routines.map((r) => <option key={r.id} value={r.id}>{r.name}{r.start_time ? `, ${hhmm(r.start_time)}` : ""}</option>)}
          <option value={NEW}>Criar rotina…</option>
        </select>
      </label>
      {routine === NEW && (
        <div className="grid grid-cols-[1fr_8.5rem] gap-3">
          <label className="block min-w-0"><span className="label">Nome da rotina</span>
            <input className="input" maxLength={60} value={newRoutine.name} onChange={(e) => setNewRoutine((r) => ({ ...r, name: e.target.value }))} placeholder="Rotina da noite" />
          </label>
          <label className="block min-w-0"><span className="label">Hora da rotina</span>
            <input type="time" className="input" value={newRoutine.time} onChange={(e) => setNewRoutine((r) => ({ ...r, time: e.target.value }))} />
          </label>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {!routine && (
          <label className="block min-w-0"><span className="label">Hora (opcional)</span>
            <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        )}
        <label className="block min-w-0"><span className="label">Minutos (opcional)</span>
          <input type="number" inputMode="numeric" min={1} max={600} className="input" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
      </div>
      <label className="block"><span className="label">Cômodo</span>
        <select className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
          <option value="">Nenhum</option>
          {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <div className="flex gap-2">
        <button className="btn-primary min-h-12 flex-1" disabled={busy}>Salvar</button>
        {draft.id && <button type="button" onClick={remove} disabled={busy} className="btn-secondary min-h-12 text-danger"><Trash2 className="size-4" aria-hidden /> Apagar</button>}
      </div>
    </form>
  );
}

export function RoutineSheet({ routine, onSaved, onClose }: { routine: Routine | null; onSaved: () => void; onClose: () => void }) {
  return (
    <Sheet open={!!routine} title="Editar rotina" onClose={onClose}>
      {routine && <RoutineForm key={routine.id} routine={routine} onSaved={onSaved} onClose={onClose} />}
    </Sheet>
  );
}

function RoutineForm({ routine, onSaved, onClose }: { routine: Routine; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(routine.name);
  const [time, setTime] = useState(hhmm(routine.start_time));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(call: PromiseLike<{ error: unknown }>) {
    setBusy(true);
    const { error } = await call;
    setBusy(false);
    if (error) return setMsg(ptError(error));
    onSaved();
    onClose();
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return setMsg("Dê um nome para a rotina.");
        run(createClient().from("routines").update({ name: name.trim(), start_time: time || null }).eq("id", routine.id));
      }}
    >
      <label className="block"><span className="label">Nome</span><input className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block"><span className="label">Hora (opcional)</span><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <div className="flex gap-2">
        <button className="btn-primary min-h-12 flex-1" disabled={busy}>Salvar</button>
        <button
          type="button"
          disabled={busy}
          className="btn-secondary min-h-12 text-danger"
          onClick={() => confirm(`Apagar a rotina “${routine.name}”? As tarefas dela continuam, sem horário.`) && run(createClient().from("routines").delete().eq("id", routine.id))}
        >
          <Trash2 className="size-4" aria-hidden /> Apagar
        </button>
      </div>
    </form>
  );
}
