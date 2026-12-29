"use client";

import { useState } from "react";
import { MoreHorizontal, Plus } from "lucide-react";
import { useToast } from "@/components/toast";
import { Sheet } from "@/components/sheet";
import type { GroceryList } from "@/lib/types";
import type { ListCounts } from "./use-lists";
import { RecipeSends } from "./recipe-sends";

type Api = {
  lists: GroceryList[];
  counts: ListCounts;
  active: GroceryList;
  setActive: (id: string) => void;
  create: (name: string) => Promise<string | null>;
  rename: (id: string, name: string) => Promise<string | null>;
  remove: (id: string) => Promise<string | null>;
  copyInto: (from: string, to: string) => Promise<{ n: number; error: string | null }>;
};

type Panel = null | "new" | "options";

/** Abas das listas ("Lista atual", "Compra do mês"…) com o número de itens de cada uma. */
export function ListsBar({ api }: { api: Api }) {
  const { lists, counts, active } = api;
  const [panel, setPanel] = useState<Panel>(null);

  return (
    <>
      <nav className="flex flex-wrap items-center gap-2" aria-label="Listas de compras">
        <div role="tablist" aria-label="Escolher lista" className="contents">
          {lists.map((l) => {
            const on = l.id === active.id;
            const n = counts.get(l.id)?.total ?? 0;
            return (
              <button
                key={l.id}
                role="tab"
                aria-selected={on}
                onClick={() => api.setActive(l.id)}
                className={`pill ${on ? "pill-on" : ""}`}
              >
                <span>{l.name}</span>
                <span className={`text-xs ${on ? "opacity-80" : "text-muted"}`} aria-label={`${n} ${n === 1 ? "item" : "itens"}`}>{n}</span>
              </button>
            );
          })}
        </div>
        <RecipeSends listId={active.id} version={counts} />
        <button onClick={() => setPanel("new")} className="pill" aria-label="Nova lista">
          <Plus className="size-4" aria-hidden /> Nova lista
        </button>
        <button onClick={() => setPanel("options")} className="btn-icon" aria-label={`Opções de ${active.name}`}>
          <MoreHorizontal className="size-5" aria-hidden />
        </button>
      </nav>

      <Sheet open={panel === "new"} title="Nova lista" onClose={() => setPanel(null)}>
        <NewList onCreate={api.create} onDone={() => setPanel(null)} />
      </Sheet>
      <Sheet open={panel === "options"} title={active.name} onClose={() => setPanel(null)}>
        <ListOptions api={api} onDone={() => setPanel(null)} />
      </Sheet>
    </>
  );
}

export function NewList({ onCreate, onDone }: { onCreate: (name: string) => Promise<string | null>; onDone: () => void }) {
  const { show } = useToast();
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        const err = await onCreate(name);
        setBusy(false);
        if (err) setMsg(err);
        else {
          show(`Lista “${name.trim()}” criada`);
          onDone();
        }
      }}
    >
      <div>
        <label htmlFor="lname" className="label">Nome da lista</label>
        <input id="lname" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
        <p className="mt-1.5 text-xs text-muted">Cada lista tem seus itens e seu total. O mesmo produto pode estar em mais de uma.</p>
      </div>
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <button type="submit" className="btn-primary min-h-12 w-full" disabled={busy}>{busy ? "Criando…" : "Criar lista"}</button>
    </form>
  );
}

function ListOptions({ api, onDone }: { api: Api; onDone: () => void }) {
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

      {active.is_default ? (
        <p className="text-xs text-muted">Esta é a lista padrão: recebe os itens das receitas e das importações. Ela não pode ser apagada.</p>
      ) : (
        <button
          type="button"
          className="btn-danger min-h-12 w-full"
          onClick={async () => {
            if (!confirm(`Excluir a lista “${active.name}”? Os produtos continuam no catálogo, só saem desta lista.`)) return;
            const err = await api.remove(active.id);
            if (err) setMsg(err);
            else {
              show(`Lista “${active.name}” excluída`);
              onDone();
            }
          }}
        >
          Excluir lista
        </button>
      )}
    </div>
  );
}
