"use client";

import { useState } from "react";
import { AttachmentField } from "@/components/attachment-field";
import { addMonths, todaySP } from "@/lib/dates";
import { parseDecimal } from "@/lib/format";
import { EVENT_KINDS, NEXT_SUGGESTION } from "@/lib/pets";
import type { PetEvent, PetEventKind } from "@/lib/types";

export type EventDraft = Pick<PetEvent, "kind" | "title" | "dose" | "vet" | "weight_kg" | "notes" | "attachment_path" | "event_date" | "next_date" | "remind_days">;

export function EventForm({
  householdId,
  initial,
  editing,
  defaultVet,
  onSave,
  onDelete,
}: {
  householdId: string;
  initial: Partial<EventDraft>;
  editing: boolean;
  defaultVet: string | null;
  onSave: (draft: EventDraft) => Promise<void> | void;
  onDelete?: () => void;
}) {
  const [kind, setKind] = useState<PetEventKind>(initial.kind ?? "vacina");
  const [title, setTitle] = useState(initial.title ?? "");
  const [date, setDate] = useState(initial.event_date ?? todaySP());
  const [dose, setDose] = useState(initial.dose ?? "");
  const [vet, setVet] = useState(initial.vet ?? (editing ? "" : (defaultVet ?? "")));
  const [weight, setWeight] = useState(initial.weight_kg != null ? String(initial.weight_kg).replace(".", ",") : "");
  const [next, setNext] = useState(initial.next_date ?? "");
  const [remind, setRemind] = useState(String(initial.remind_days ?? 7));
  const [notes, setNotes] = useState(initial.notes ?? "");
  const [file, setFile] = useState(initial.attachment_path ?? null);
  const [msg, setMsg] = useState("");
  const suggestion = NEXT_SUGGESTION[kind];
  const isWeight = kind === "peso";

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const w = parseDecimal(weight);
        if (isWeight && !w) return setMsg("Informe o peso em kg.");
        if (next && next < date) return setMsg("A próxima data precisa ser depois da data do registro.");
        onSave({
          kind,
          title: title.trim() || null,
          dose: dose.trim() || null,
          vet: isWeight ? null : vet.trim() || null,
          weight_kg: w,
          notes: notes.trim() || null,
          attachment_path: file,
          event_date: date,
          next_date: isWeight ? null : next || null,
          remind_days: Math.min(90, Math.max(0, Number(remind) || 0)),
        });
      }}
    >
      <fieldset>
        <legend className="label">Tipo</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {EVENT_KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={kind === k.id}
              onClick={() => setKind(k.id)}
              className={`chip min-h-10 ${kind === k.id ? "border-transparent bg-accent text-accent-fg" : ""}`}
            >
              <span aria-hidden>{k.icon}</span> {k.label}
            </button>
          ))}
        </div>
      </fieldset>
      {!isWeight && (
        <div>
          <label htmlFor="etitle" className="label">{kind === "vacina" ? "Qual vacina" : kind === "exame" ? "Qual exame" : "Produto ou motivo"}</label>
          <input
            id="etitle"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === "vacina" ? "V4, V5, antirrábica…" : kind === "exame" ? "Hemograma, ultrassom…" : kind === "consulta" ? "Check-up" : "Nome do produto"}
          />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="edate" className="label">Data</label>
          <input id="edate" type="date" className="input" value={date} max={todaySP()} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="eweight" className="label">Peso (kg){isWeight ? "" : ", se pesou"}</label>
          <input id="eweight" className="input" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="4,2" required={isWeight} />
        </div>
      </div>
      {!isWeight && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="edose" className="label">Dose</label>
              <input id="edose" className="input" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="1 comprimido" />
            </div>
            <div>
              <label htmlFor="evet" className="label">Veterinário</label>
              <input id="evet" className="input" value={vet} onChange={(e) => setVet(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2 rounded-2xl bg-surface-2 p-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="enext" className="label">Próxima data</label>
                <input id="enext" type="date" className="input bg-surface" value={next} min={date} onChange={(e) => setNext(e.target.value)} />
              </div>
              <div>
                <label htmlFor="eremind" className="label">Lembrar dias antes</label>
                <input id="eremind" type="number" min={0} max={90} className="input bg-surface" value={remind} onChange={(e) => setRemind(e.target.value)} />
              </div>
            </div>
            {suggestion && !next && (
              <button type="button" className="chip bg-surface" onClick={() => setNext(addMonths(date, suggestion.months))}>
                Repetir em {suggestion.label}
              </button>
            )}
          </div>
        </>
      )}
      <AttachmentField householdId={householdId} folder="salem" value={file} onChange={setFile} label="Foto do cartão ou PDF do exame" />
      <div>
        <label htmlFor="enotes" className="label">Observações</label>
        <textarea id="enotes" className="input min-h-20 py-3" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <div className="flex gap-2">
        {onDelete && <button type="button" onClick={onDelete} className="btn-secondary flex-1 text-danger">Apagar</button>}
        <button type="submit" className="btn-primary flex-1">Salvar</button>
      </div>
    </form>
  );
}
