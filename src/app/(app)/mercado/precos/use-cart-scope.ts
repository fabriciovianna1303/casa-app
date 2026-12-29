"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import type { GroceryItem, GroceryList, GroceryListItem } from "@/lib/types";

/** Comparar sem lista: todos os produtos acompanhados. */
export const ALL = "todos";

type Saved = { base: string | null; choices: [string, string][] };
const savedKey = (hh: string) => `casa:lista:carrinho:${hh}`; // prefixo "casa:lista:" é apagado ao sair da conta

function readSaved(hh: string): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(savedKey(hh)) ?? "null") as Saved | null;
    if (s && Array.isArray(s.choices)) return s;
  } catch {}
  return { base: null, choices: [] };
}

/**
 * Os itens em comparação e o mercado escolhido para cada um. Numa lista, a escolha fica no banco (os dois celulares veem);
 * em "todos os produtos" é só uma simulação guardada neste aparelho.
 */
export function useCartScope(householdId: string, scope: string | null, list: GroceryList | null, catalog: GroceryItem[], setBaseStore: (listId: string, storeId: string) => Promise<string | null>) {
  const [members, setMembers] = useState<GroceryListItem[] | null>(null);
  const [local, setLocal] = useState<Saved>({ base: null, choices: [] });
  const [error, setError] = useState("");
  const listId = scope && scope !== ALL ? scope : null;

  const load = useCallback(async () => {
    if (!listId) return;
    const { data, error: e } = await createClient().from("grocery_list_items").select("*").eq("list_id", listId).eq("on_list", true);
    if (e) setError(ptError(e));
    setMembers((data ?? []) as GroceryListItem[]);
  }, [listId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage e busca no Supabase ao trocar de lista
    setMembers(null);
    setLocal(readSaved(householdId));
    load();
    if (!listId) return;
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`carrinho:${listId}:${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_list_items", filter: `household_id=eq.${householdId}` }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(load, 800);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [householdId, listId, load]);

  const items = useMemo(() => {
    if (!listId) return catalog.filter((i) => i.monitored);
    const by = new Map((members ?? []).filter((m) => !m.checked).map((m) => [m.item_id, m]));
    return catalog.filter((i) => by.has(i.id)).map((i) => ({ ...i, quantity: by.get(i.id)!.quantity ?? i.quantity, unit: by.get(i.id)!.unit ?? i.unit }));
  }, [listId, members, catalog]);
  const choices = useMemo(
    () => (listId ? new Map((members ?? []).filter((m) => m.store_id).map((m) => [m.item_id, m.store_id!])) : new Map(local.choices)),
    [listId, members, local],
  );
  const base = listId ? (list?.base_store_id ?? null) : local.base;

  const saveLocal = (next: Saved) => {
    setLocal(next);
    try {
      localStorage.setItem(savedKey(householdId), JSON.stringify(next));
    } catch {}
  };

  /** Grava a escolha inteira que mudou: base e/ou mercado de alguns itens (nulo = segue a base). */
  async function apply(nextBase: string, changes: Map<string, string | null>) {
    setError("");
    if (!listId) {
      const m = new Map(local.choices);
      for (const [id, to] of changes) {
        if (to) m.set(id, to);
        else m.delete(id);
      }
      saveLocal({ base: nextBase, choices: [...m] });
      return;
    }
    setMembers((prev) => (prev ?? []).map((m) => (changes.has(m.item_id) ? { ...m, store_id: changes.get(m.item_id)! } : m)));
    const byStore = new Map<string | null, string[]>();
    for (const [id, to] of changes) byStore.set(to, [...(byStore.get(to) ?? []), id]);
    const supabase = createClient();
    // A base vai primeiro: um item só "segue a base" depois que ela está gravada
    const baseError = base === nextBase ? null : await setBaseStore(listId, nextBase);
    const results = baseError ? [] : await Promise.all([...byStore].map(([store_id, ids]) => supabase.from("grocery_list_items").update({ store_id }).eq("list_id", listId).in("item_id", ids)));
    const failed = baseError ?? results.find((r) => r.error)?.error;
    if (failed) {
      setError(typeof failed === "string" ? failed : ptError(failed));
      load();
    }
  }

  return { items, choices, base, apply, error, loading: !!listId && members === null };
}
