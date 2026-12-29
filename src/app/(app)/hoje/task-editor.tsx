"use client";

import { useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { addDays, todaySP } from "@/lib/dates";
import { fixWho, hhmm, parseRepeat, parseWho, REPEATS, repeatValue, whoValue, type Routine, type Task } from "@/lib/tasks";
import { Choice } from "@/components/choice";
import { useHousehold } from "@/components/household-provider";
import { Sheet } from "@/components/sheet";
import { useToast } from "@/components/toast";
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

/** O mesmo formulário para criar (botão Adicionar) e editar */
export function TaskForm({ draft, householdId, data, onSaved, onClose }: Props & { draft: Draft }) {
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
  const { show } = useToast();
  const { user } = useHousehold();
  const today = todaySP();
  const tomorrow = addDays(today, 1);
  const [otherDay, setOtherDay] = useState(due !== today && due !== tomorrow);
  const [more, setMore] = useState(!!(time || minutes || room || routine));
  const rotating = who.startsWith("r:");
  const people = data.people;

  function changeRepeat(v: string) {
    setRepeat(v);
    setWho((w) => fixWho(w, v));
  }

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
    show(draft.id ? "Tarefa salva" : `“${row.name}” adicionada`);
    onSaved();
    onClose();
  }

  async function remove() {
    if (!confirm(`Excluir a tarefa “${draft.name}”? O histórico dela também sai da divisão da semana.`)) return;
    setBusy(true);
    const { error } = await createClient().from("tasks").delete().eq("id", draft.id!);
    setBusy(false);
    if (error) return setMsg(ptError(error));
    show("Tarefa excluída");
    onSaved();
    onClose();
  }

  return (
    <form onSubmit={save} className="space-y-5" noValidate>
      <label className="block"><span className="label">Tarefa</span>
        <input className={`input ${msg && !name.trim() ? "border-2 border-danger" : ""}`} aria-invalid={!!msg && !name.trim()} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="space-y-3">
        <Choice
          label={repeat ? "Próxima vez" : "Quando"}
          value={otherDay ? "outro" : due}
          options={[{ value: today, label: "Hoje" }, { value: tomorrow, label: "Amanhã" }, { value: "outro", label: "Outro dia" }]}
          onChange={(v) => {
            setOtherDay(v === "outro");
            if (v !== "outro") setDue(v);
          }}
        />
        {otherDay && <input type="date" className="input" aria-label="Dia" value={due} onChange={(e) => setDue(e.target.value || today)} />}
      </div>
      <label className="block"><span className="label">Repete</span>
        <select className="input" value={repeat} onChange={(e) => changeRepeat(e.target.value)}>
          {!REPEATS.some((r) => r.value === repeat) && <option value={repeat}>Repete</option>}
          {REPEATS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </label>
      {people.length > 1 && (
        <div className="space-y-3">
          <Choice
            label="Quem faz"
            value={rotating ? "rodizio" : who}
            options={[{ value: "", label: "Quem puder" }, ...(repeat ? [{ value: "rodizio", label: "Rodízio" }] : []), ...people.map((p) => ({ value: `f:${p.id}`, label: p.name }))]}
            onChange={(v) => setWho(v === "rodizio" ? `r:${user.id}` : v)}
          />
          {rotating && (
            <label className="block"><span className="label">De quem é a vez</span>
              <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
                {people.map((p) => <option key={p.id} value={`r:${p.id}`}>{p.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      <div>
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-[0.9375rem] font-medium">
          Hora, cômodo e rotina <ChevronDown className={`size-5 shrink-0 transition-transform ${more ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {more && (
          <div className="mt-3 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {!routine && (
                <label className="block min-w-0"><span className="label">Hora</span>
                  <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
                </label>
              )}
              <label className="block min-w-0"><span className="label">Duração em minutos</span>
                <input type="number" inputMode="numeric" min={1} max={600} className="input" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
              </label>
            </div>
            <label className="block"><span className="label">Cômodo</span>
              <select className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
                <option value="">Nenhum</option>
                {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label className="block"><span className="label">Rotina</span>
              <select className="input" value={routine} onChange={(e) => setRoutine(e.target.value)}>
                <option value="">Nenhuma</option>
                {data.routines.map((r) => <option key={r.id} value={r.id}>{r.name}{r.start_time ? `, ${hhmm(r.start_time)}` : ""}</option>)}
                <option value={NEW}>Criar rotina…</option>
              </select>
              <span className="help">Rotina junta tarefas que você faz em sequência, na mesma hora.</span>
            </label>
            {routine === NEW && (
              <div className="grid grid-cols-[1fr_8.5rem] gap-3">
                <label className="block min-w-0"><span className="label">Nome da rotina</span>
                  <input className="input" maxLength={60} value={newRoutine.name} onChange={(e) => setNewRoutine((r) => ({ ...r, name: e.target.value }))} />
                </label>
                <label className="block min-w-0"><span className="label">Hora da rotina</span>
                  <input type="time" className="input" value={newRoutine.time} onChange={(e) => setNewRoutine((r) => ({ ...r, time: e.target.value }))} />
                </label>
              </div>
            )}
          </div>
        )}
      </div>
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <div className="sheet-actions">
        {draft.id && <button type="button" onClick={remove} disabled={busy} className="btn-danger min-h-12"><Trash2 className="size-4.5" aria-hidden /> Excluir</button>}
        <button className="btn-primary min-h-12 flex-1" disabled={busy}>{busy ? "Salvando…" : draft.id ? "Salvar" : "Adicionar tarefa"}</button>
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

  const { show } = useToast();

  async function run(call: PromiseLike<{ error: unknown }>, done: string) {
    setBusy(true);
    const { error } = await call;
    setBusy(false);
    if (error) return setMsg(ptError(error));
    show(done);
    onSaved();
    onClose();
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return setMsg("Dê um nome para a rotina.");
        run(createClient().from("routines").update({ name: name.trim(), start_time: time || null }).eq("id", routine.id), "Rotina salva");
      }}
    >
      <label className="block"><span className="label">Nome da rotina</span><input className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block"><span className="label">Hora (opcional)</span><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          className="btn-danger min-h-12"
          onClick={() => confirm(`Excluir a rotina “${routine.name}”? As tarefas dela continuam, sem horário.`) && run(createClient().from("routines").delete().eq("id", routine.id), "Rotina excluída")}
        >
          <Trash2 className="size-4.5" aria-hidden /> Excluir
        </button>
        <button className="btn-primary min-h-12 flex-1" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
      </div>
    </form>
  );
}
