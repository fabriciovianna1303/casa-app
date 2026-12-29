"use client";

import { useCallback, useEffect, useState } from "react";
import { ptError } from "@/lib/errors";
import { parseIfoodStore, type IfoodStore } from "@/lib/ifood";
import { createClient } from "@/lib/supabase/client";

const byName = (a: IfoodStore, b: IfoodStore) => a.name.localeCompare(b.name, "pt-BR");

/** Mercados do iFood da casa: carrega, liga, desliga e adiciona pelo link. */
export function useIfoodStores(householdId: string) {
  const [stores, setStores] = useState<IfoodStore[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    createClient().from("ifood_stores").select("id, household_id, name, path, active").eq("household_id", householdId).then(({ data, error: e }) => {
      if (!alive) return;
      if (e) setError(ptError(e));
      setStores(((data ?? []) as IfoodStore[]).sort(byName));
    });
    return () => { alive = false; };
  }, [householdId]);

  const toggle = useCallback(async (id: string, active: boolean) => {
    const put = (v: boolean) => setStores((prev) => prev && prev.map((s) => (s.id === id ? { ...s, active: v } : s)));
    setError("");
    put(active);
    const { error: e } = await createClient().from("ifood_stores").update({ active }).eq("id", id);
    if (e) {
      put(!active);
      setError(ptError(e));
    }
  }, []);

  /** Devolve a mensagem para a tela. Link repetido só liga o mercado de novo, sem trocar o nome. */
  async function add(link: string): Promise<{ ok: boolean; text: string }> {
    const found = parseIfoodStore(link);
    if (!found) return { ok: false, text: "Cole o link da página do mercado no iFood." };
    const old = stores?.find((s) => s.path === found.path);
    if (old) {
      if (!old.active) await toggle(old.id, true);
      return { ok: true, text: `${old.name} já está na lista.` };
    }
    const { data, error: e } = await createClient().from("ifood_stores").insert({ household_id: householdId, ...found, active: true }).select("id, household_id, name, path, active").single();
    if (e) return { ok: false, text: ptError(e) };
    setStores((prev) => [...(prev ?? []), data as IfoodStore].sort(byName));
    return { ok: true, text: `${found.name} adicionado.` };
  }

  return { stores, error, toggle, add };
}

/** Escolher quais mercados do iFood aparecem na hora de comprar a lista. */
export function IfoodStores({ ifood }: { ifood: ReturnType<typeof useIfoodStores> }) {
  const { stores, error, toggle, add } = ifood;
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState("");
  const [adding, setAdding] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (adding) return;
    setAdding(true);
    const r = await add(link);
    setAdding(false);
    setMsg(r.text);
    if (r.ok) setLink("");
  }

  return (
    <div className="space-y-4" data-testid="ifood-stores" data-sheet-own>
      <p className="text-sm text-muted">Ligue os mercados que você usa. Eles aparecem na hora de comprar a lista.</p>
      {error && <p role="alert" className="alert-error">{error}</p>}
      {!stores ? (
        <div className="h-40 animate-pulse rounded-[18px] bg-surface" />
      ) : !stores.length ? (
        <p>Nenhum mercado do iFood ainda. Adicione pelo link abaixo.</p>
      ) : (
        <ul className="space-y-1.5">
          {stores.map((s) => (
            <li key={s.id}>
              <label className="flex min-h-13 cursor-pointer items-center gap-3 rounded-[18px] bg-field px-3.5 py-1.5">
                <span className="min-w-0 flex-1 font-medium break-words">{s.name}</span>
                <input type="checkbox" role="switch" className="peer sr-only" checked={s.active} onChange={(e) => toggle(s.id, e.target.checked)} />
                <span aria-hidden className="flex h-6.5 w-11 shrink-0 rounded-full p-[3px] peer-checked:justify-end peer-checked:bg-accent peer-not-checked:bg-[#8c8c91] peer-checked:[&>span]:bg-accent-fg dark:peer-not-checked:bg-[#6c6c73] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground">
                  <span className="size-5 rounded-full bg-white dark:bg-[#f2f2f0]" />
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="border-t border-border pt-3.5">
        <label htmlFor="ifood-link" className="label">Link de outro mercado no iFood</label>
        <div className="flex gap-2">
          <input id="ifood-link" className="input min-w-0 flex-1" inputMode="url" autoComplete="off" value={link} onChange={(e) => { setLink(e.target.value); setMsg(""); }} />
          <button type="submit" disabled={adding || !link.trim()} className="btn-primary shrink-0">{adding ? "Adicionando…" : "Adicionar"}</button>
        </div>
        {msg && <p role="status" className="mt-1.5 text-sm">{msg}</p>}
      </form>
    </div>
  );
}
