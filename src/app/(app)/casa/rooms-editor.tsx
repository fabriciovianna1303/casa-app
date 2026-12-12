"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import type { Room } from "@/lib/types";

export function RoomsEditor({ householdId, rooms, onChange }: { householdId: string; rooms: Room[]; onChange: () => void }) {
  const [list, setList] = useState(() => [...rooms].sort((a, b) => a.position - b.position));
  const [newName, setNewName] = useState("");
  const [msg, setMsg] = useState("");

  async function persistOrder(next: Room[]) {
    setList(next);
    const supabase = createClient();
    const results = await Promise.all(next.map((r, idx) => supabase.from("rooms").update({ position: idx + 1 }).eq("id", r.id)));
    const err = results.find((r) => r.error)?.error;
    if (err) setMsg(ptError(err));
    onChange();
  }

  function move(idx: number, dir: -1 | 1) {
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    const next = list.slice();
    [next[idx], next[j]] = [next[j], next[idx]];
    persistOrder(next);
  }

  async function rename(r: Room, name: string) {
    if (!name.trim() || name === r.name) return;
    const { error } = await createClient().from("rooms").update({ name: name.trim() }).eq("id", r.id);
    if (error) setMsg(ptError(error));
    onChange();
  }

  async function remove(r: Room) {
    if (!confirm(`Apagar o cômodo “${r.name}”? Os itens dele ficam sem cômodo.`)) return;
    const { error } = await createClient().from("rooms").delete().eq("id", r.id);
    if (error) return setMsg(ptError(error));
    setList((l) => l.filter((x) => x.id !== r.id));
    onChange();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const { data, error } = await createClient()
      .from("rooms")
      .insert({ household_id: householdId, name: newName.trim(), icon: "🏠", position: list.length + 1 })
      .select()
      .single();
    if (error) return setMsg(ptError(error));
    setList((l) => [...l, data as Room]);
    setNewName("");
    onChange();
  }

  return (
    <div className="space-y-4">
      <ol className="space-y-1">
        {list.map((r, idx) => (
          <li key={r.id} className="flex items-center gap-1">
            <span className="w-6 text-center" aria-hidden>{r.icon}</span>
            <input defaultValue={r.name} onBlur={(e) => rename(r, e.target.value)} className="input min-h-10 flex-1 text-sm" aria-label={`Nome do cômodo ${idx + 1}`} />
            <button onClick={() => move(idx, -1)} disabled={idx === 0} className="btn-ghost size-10 px-0" aria-label={`Subir ${r.name}`}><ArrowUp className="size-4" /></button>
            <button onClick={() => move(idx, 1)} disabled={idx === list.length - 1} className="btn-ghost size-10 px-0" aria-label={`Descer ${r.name}`}><ArrowDown className="size-4" /></button>
            <button onClick={() => remove(r)} className="btn-ghost size-10 px-0 text-danger" aria-label={`Apagar ${r.name}`}><Trash2 className="size-4" /></button>
          </li>
        ))}
      </ol>
      <form onSubmit={add} className="flex gap-2">
        <input className="input" placeholder="Novo cômodo" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Nome do novo cômodo" />
        <button className="btn-secondary shrink-0">Adicionar</button>
      </form>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
    </div>
  );
}
