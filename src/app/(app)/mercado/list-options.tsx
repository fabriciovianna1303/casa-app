"use client";

import { useState } from "react";
import { useToast } from "@/components/toast";
import type { GroceryList } from "@/lib/types";

type Api = {
  lists: GroceryList[];
  active: GroceryList;
  rename: (id: string, name: string) => Promise<string | null>;
  remove: (id: string) => Promise<void>;
  copyInto: (from: string, to: string) => Promise<{ n: number; error: string | null }>;
};

/** Renomear, trazer itens de outra lista e excluir. */
export function ListOptions({ api, onDone }: { api: Api; onDone: () => void }) {
  const { show } = useToast();
  const { active, lists } = api;
  const [name, setName] = useState(active.name);
  const [from, setFrom] = useState("");
  const [msg, setMsg] = useState("");
  const [info, setInfo] = useState("");
  const others = lists.filter((l) => l.id !== active.id);

  return (
    <div className="space-y-5">
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg("");
          if (name.trim() === active.name) return onDone();
          const err = await api.rename(active.id, name);
          if (err) setMsg(err);
          else {
            show("Lista renomeada");
            onDone();
          }
        }}
      >
        <label htmlFor="lren" className="label">Nome</label>
        <div className="flex gap-2">
          <input id="lren" className="input min-w-0 flex-1" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn-secondary shrink-0 px-4">Renomear</button>
        </div>
      </form>

      {others.length > 0 && (
        <div className="space-y-2">
          <label htmlFor="lcopy" className="label">Trazer itens de outra lista</label>
          <div className="flex gap-2">
            <select id="lcopy" className="input min-w-0 flex-1" value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Escolha a lista</option>
              {others.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <button
              type="button"
              className="btn-secondary shrink-0 px-4"
              disabled={!from}
              onClick={async () => {
                setMsg("");
                const r = await api.copyInto(from, active.id);
                if (r.error) setMsg(r.error);
                else setInfo(`${r.n} ${r.n === 1 ? "item copiado" : "itens copiados"} para ${active.name}. A outra lista não muda.`);
              }}
            >
              Copiar
            </button>
          </div>
        </div>
      )}

      {info && <p role="status" className="text-sm">{info}</p>}
      {msg && <p role="alert" className="alert-error">{msg}</p>}

      <button type="button" className="btn-danger min-h-12 w-full" onClick={() => { onDone(); api.remove(active.id); }}>Excluir lista</button>
    </div>
  );
}
