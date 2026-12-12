"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import type { GrocerySection } from "@/lib/types";

export function SectionsEditor({
  householdId,
  sections,
  onChange,
}: {
  householdId: string;
  sections: GrocerySection[];
  onChange: () => void;
}) {
  const [list, setList] = useState(() => [...sections].sort((a, b) => a.position - b.position));
  const [newName, setNewName] = useState("");
  const [msg, setMsg] = useState("");

  async function persistOrder(next: GrocerySection[]) {
    setList(next);
    const supabase = createClient();
    const results = await Promise.all(
      next.map((s, idx) => supabase.from("grocery_sections").update({ position: idx + 1 }).eq("id", s.id)),
    );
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

  async function rename(s: GrocerySection, name: string) {
    if (!name.trim() || name === s.name) return;
    const { error } = await createClient().from("grocery_sections").update({ name: name.trim() }).eq("id", s.id);
    if (error) setMsg(ptError(error));
    onChange();
  }

  async function remove(s: GrocerySection) {
    if (!confirm(`Apagar o setor “${s.name}”? Os itens dele ficam sem setor.`)) return;
    const { error } = await createClient().from("grocery_sections").delete().eq("id", s.id);
    if (error) return setMsg(ptError(error));
    setList((l) => l.filter((x) => x.id !== s.id));
    onChange();
  }

  async function addSection(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const { data, error } = await createClient()
      .from("grocery_sections")
      .insert({ household_id: householdId, name: newName.trim(), icon: "🛒", position: list.length + 1 })
      .select()
      .single();
    if (error) return setMsg(ptError(error));
    setList((l) => [...l, data as GrocerySection]);
    setNewName("");
    onChange();
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Deixe na ordem em que vocês andam pela loja. A lista segue esta ordem.</p>
      <ol className="space-y-1">
        {list.map((s, idx) => (
          <li key={s.id} className="flex items-center gap-1">
            <span className="w-6 text-center" aria-hidden>{s.icon}</span>
            <input
              defaultValue={s.name}
              onBlur={(e) => rename(s, e.target.value)}
              className="input min-h-10 flex-1 text-sm"
              aria-label={`Nome do setor ${idx + 1}`}
            />
            <button onClick={() => move(idx, -1)} disabled={idx === 0} className="btn-ghost size-10 px-0" aria-label={`Subir ${s.name}`}><ArrowUp className="size-4" /></button>
            <button onClick={() => move(idx, 1)} disabled={idx === list.length - 1} className="btn-ghost size-10 px-0" aria-label={`Descer ${s.name}`}><ArrowDown className="size-4" /></button>
            <button onClick={() => remove(s)} className="btn-ghost size-10 px-0 text-danger" aria-label={`Apagar ${s.name}`}><Trash2 className="size-4" /></button>
          </li>
        ))}
      </ol>
      <form onSubmit={addSection} className="flex gap-2">
        <input className="input" placeholder="Novo setor" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Nome do novo setor" />
        <button className="btn-secondary shrink-0">Adicionar</button>
      </form>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
    </div>
  );
}
