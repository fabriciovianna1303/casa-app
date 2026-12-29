"use client";

import { useState } from "react";
import { Check, ListPlus } from "lucide-react";
import { useLists } from "../../mercado/use-lists";

/** Escolhe a lista do Mercado (ou cria uma) para onde vão os ingredientes marcados da receita. */
export function SendToList({
  householdId,
  count,
  onSend,
}: {
  householdId: string;
  count: number;
  onSend: (listId: string, listName: string) => Promise<string | null>;
}) {
  const { lists, counts, active, create } = useLists(householdId);
  const [chosen, setChosen] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const target = lists.find((l) => l.id === (chosen ?? active?.id)) ?? null;

  async function createList() {
    setMsg("");
    const err = await create(newName);
    if (err) return setMsg(err);
    setNewName("");
    setChosen(null); // a lista nova vira a ativa e fica escolhida
  }

  async function send() {
    if (!target || busy) return;
    setBusy(true);
    setMsg("");
    const err = await onSend(target.id, target.name);
    setBusy(false);
    if (err) setMsg(err);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Os {count} ingredientes marcados vão para a lista escolhida, para entrar na próxima compra.</p>
      <ul className="space-y-1.5" role="radiogroup" aria-label="Lista do mercado">
        {lists.map((l) => {
          const on = target?.id === l.id;
          const c = counts.get(l.id);
          return (
            <li key={l.id}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setChosen(l.id)}
                className={`flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left ${on ? "bg-accent text-accent-fg" : "bg-surface-2"}`}
              >
                <span className="flex-1">{l.name}</span>
                <span className="text-xs opacity-70">{c ? `${c.total - c.checked} a comprar` : ""}</span>
                {on && <Check className="size-4" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
      <div>
        <label htmlFor="nova-lista-receita" className="label">Nova lista</label>
      <div className="flex gap-2">
        <input id="nova-lista-receita" className="input" maxLength={40} value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Nome da nova lista" />
        <button type="button" onClick={createList} disabled={!newName.trim()} className="btn-secondary shrink-0">
          <ListPlus className="size-4" aria-hidden /> Criar
        </button>
      </div>
      </div>
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <button type="button" onClick={send} disabled={!target || busy || !count} className="btn-primary w-full">
        {busy ? "Enviando…" : target ? `Enviar ${count} para “${target.name}”` : "Escolha uma lista"}
      </button>
    </div>
  );
}
