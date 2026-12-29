"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { isNetworkError } from "@/lib/offline-list";
import type { GroceryList, GroceryListItem } from "@/lib/types";
import { TOAST_ACTION_MS, useToast } from "@/components/toast";

export type ListCounts = Map<string, { total: number; checked: number }>;

const metaKey = (hh: string) => `casa:lista:meta:${hh}`; // prefixo "casa:lista:" é apagado ao sair da conta
const activeKey = (hh: string) => `casa:lista:ativa:${hh}`;

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** As listas da casa, quantos itens cada uma tem e qual está aberta (lembrada neste aparelho). */
export function useLists(householdId: string) {
  const { show } = useToast();
  const [all, setLists] = useState<GroceryList[]>([]);
  // Excluída na tela, à espera do "Desfazer"; só depois sai do banco
  const [leaving, setLeaving] = useState<string | null>(null);
  const lists = useMemo(() => all.filter((l) => l.id !== leaving), [all, leaving]);
  const waiting = useRef<{ list: GroceryList; next: GroceryList | null; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [counts, setCounts] = useState<ListCounts>(new Map());
  const [activeId, setActiveIdState] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [l, m] = await Promise.all([
      supabase.from("grocery_lists").select("*").eq("household_id", householdId).order("position").order("created_at"),
      supabase.from("grocery_list_items").select("list_id, checked").eq("household_id", householdId).eq("on_list", true),
    ]);
    if (l.error) {
      if (!isNetworkError(l.error)) setError(ptError(l.error));
      setReady(true);
      return;
    }
    let rows = (l.data ?? []) as GroceryList[];
    if (!rows.length) {
      // Casa nova (ou ainda sem listas): cria a lista padrão
      const r = await supabase.rpc("ensure_default_grocery_list", { p_household: householdId });
      if (r.error) {
        setError(ptError(r.error));
        return;
      }
      const again = await supabase.from("grocery_lists").select("*").eq("household_id", householdId).order("position");
      rows = (again.data ?? []) as GroceryList[];
    }
    setLists(rows);
    try {
      localStorage.setItem(metaKey(householdId), JSON.stringify(rows));
    } catch {}
    const next: ListCounts = new Map();
    for (const x of (m.data ?? []) as Pick<GroceryListItem, "list_id" | "checked">[]) {
      const c = next.get(x.list_id) ?? { total: 0, checked: 0 };
      c.total++;
      if (x.checked) c.checked++;
      next.set(x.list_id, c);
    }
    setCounts(next);
    setReady(true);
  }, [householdId]);

  // Abre na hora com as listas guardadas no aparelho
  useEffect(() => {
    const cached = readJson<GroceryList[]>(metaKey(householdId));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
    if (cached?.length) setLists(cached);
    try {
      setActiveIdState(localStorage.getItem(activeKey(householdId)));
    } catch {}
  }, [householdId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    const again = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(load, 400);
    };
    const channel = supabase
      .channel(`lists:${householdId}:${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_lists", filter: `household_id=eq.${householdId}` }, again)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_list_items", filter: `household_id=eq.${householdId}` }, again)
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(channel);
    };
  }, [householdId, load]);

  const setActive = useCallback(
    (id: string) => {
      setActiveIdState(id);
      try {
        localStorage.setItem(activeKey(householdId), id);
      } catch {}
    },
    [householdId],
  );

  const active = lists.find((l) => l.id === activeId) ?? lists.find((l) => l.is_default) ?? lists[0] ?? null;

  async function createList(name: string, extra: Pick<GroceryList, "shop_on" | "base_store_id"> = {}): Promise<{ list: GroceryList | null; error: string | null }> {
    const clean = name.trim();
    if (!clean) return { list: null, error: "Escreva o nome da lista." };
    if (lists.some((l) => l.name.toLowerCase() === clean.toLowerCase())) return { list: null, error: "Já existe uma lista com esse nome." };
    const { data, error: e } = await createClient()
      .from("grocery_lists")
      .insert({ household_id: householdId, name: clean, position: (lists.at(-1)?.position ?? 0) + 1, ...extra })
      .select()
      .single();
    if (e) return { list: null, error: ptError(e) };
    const row = data as GroceryList;
    // O tempo real pode ter trazido a lista nova antes da resposta
    setLists((prev) => (prev.some((l) => l.id === row.id) ? prev : [...prev, row]));
    setActive(row.id);
    return { list: row, error: null };
  }
  const create = async (name: string) => (await createList(name)).error;

  /** Mercado onde todos os itens da lista começam. */
  const setBaseStore = useCallback(async (id: string, storeId: string): Promise<string | null> => {
    const { error: e } = await createClient().from("grocery_lists").update({ base_store_id: storeId }).eq("id", id);
    if (e) return ptError(e);
    setLists((prev) => prev.map((l) => (l.id === id ? { ...l, base_store_id: storeId } : l)));
    return null;
  }, []);

  async function setDate(id: string, day: string | null): Promise<string | null> {
    const { error: e } = await createClient().from("grocery_lists").update({ shop_on: day }).eq("id", id);
    if (e) return ptError(e);
    setLists((prev) => prev.map((l) => (l.id === id ? { ...l, shop_on: day } : l)));
    return null;
  }

  async function rename(id: string, name: string): Promise<string | null> {
    const clean = name.trim();
    if (!clean) return "Escreva o nome da lista.";
    if (lists.some((l) => l.id !== id && l.name.toLowerCase() === clean.toLowerCase())) return "Já existe uma lista com esse nome.";
    const { error: e } = await createClient().from("grocery_lists").update({ name: clean }).eq("id", id);
    if (e) return ptError(e);
    setLists((prev) => prev.map((l) => (l.id === id ? { ...l, name: clean } : l)));
    return null;
  }

  /** Apaga só a lista: os itens continuam no catálogo da casa. Se era a padrão, outra assume o lugar antes. */
  const commitRemove = useCallback(async () => {
    const w = waiting.current;
    if (!w) return;
    waiting.current = null;
    clearTimeout(w.timer);
    const table = () => createClient().from("grocery_lists");
    let failed = null;
    if (w.list.is_default) {
      failed = (await table().update({ is_default: false }).eq("id", w.list.id)).error;
      if (!failed && w.next) failed = (await table().update({ is_default: true }).eq("id", w.next.id)).error;
    }
    if (!failed) failed = (await table().delete().eq("id", w.list.id)).error;
    if (failed) show({ text: `A lista “${w.list.name}” não foi excluída. ${ptError(failed)}`, tone: "erro" });
    await load();
    setLeaving((id) => (id === w.list.id ? null : id));
  }, [load, show]);

  async function remove(id: string) {
    const target = lists.find((l) => l.id === id);
    if (!target) return;
    // O aviso mostra um "Desfazer" por vez: a exclusão anterior termina antes
    await commitRemove();
    const others = lists.filter((l) => l.id !== id);
    waiting.current = { list: target, next: others[0] ?? null, timer: setTimeout(commitRemove, TOAST_ACTION_MS) };
    setLeaving(id);
    show({
      text: `Lista “${target.name}” excluída.`,
      action: {
        label: "Desfazer",
        run: () => {
          if (waiting.current?.list.id !== id) return;
          clearTimeout(waiting.current.timer);
          waiting.current = null;
          setLeaving(null);
          setActive(id);
        },
      },
    });
  }

  // Saiu do Mercado ou do app antes de o aviso sumir: a exclusão vale
  useEffect(() => {
    const flush = () => document.visibilityState === "hidden" && commitRemove();
    document.addEventListener("visibilitychange", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      commitRemove();
    };
  }, [commitRemove]);

  async function copyInto(from: string, to: string): Promise<{ n: number; error: string | null }> {
    const { data, error: e } = await createClient().rpc("copy_grocery_list", { p_from: from, p_to: to });
    if (e) return { n: 0, error: ptError(e) };
    load();
    return { n: Number(data ?? 0), error: null };
  }

  return { lists, counts, active, setActive, create, createList, setBaseStore, setDate, ready, rename, remove, copyInto, error, reload: load };
}
