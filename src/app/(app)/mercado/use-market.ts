"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { isLive } from "@/lib/market-pages";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import { cartLines, type CartLine } from "@/lib/store-cart";
import type { GroceryItem, GroceryListItem, GrocerySection } from "@/lib/types";
import { usePrices } from "./use-prices";

const tag = () => Math.random().toString(36).slice(2, 8);
export type MarketStore = { id: string; name: string; location: string | null };
type HouseStore = { store_id: string; location: string | null; store: { name: string; status: string } | null };

/** O que as páginas do Mercado têm em comum: produtos, departamentos, mercados da casa e preços de hoje. */
export function useMarket(householdId: string) {
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [house, setHouse] = useState<HouseStore[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { byItem, stores: allStores, ready, reload: reloadPrices } = usePrices(householdId);
  const key = `produtos:${householdId}`;

  const load = useCallback(async () => {
    const supabase = createClient();
    const [s, i, h] = await Promise.all([
      supabase.from("grocery_sections").select("*").eq("household_id", householdId).order("position"),
      supabase.from("grocery_items").select("*").eq("household_id", householdId).order("name"),
      supabase.from("household_stores").select("store_id, location, store:stores(name, status)").eq("household_id", householdId),
    ]);
    setLoading(false);
    if (s.error || i.error) {
      if (!readScreen(key)) setError(ptError(s.error ?? i.error));
      return;
    }
    setSections((s.data ?? []) as GrocerySection[]);
    setItems((i.data ?? []) as GroceryItem[]);
    if (!h.error) setHouse((h.data ?? []) as unknown as HouseStore[]);
    writeScreen(key, { sections: s.data, items: i.data, house: h.data ?? [] });
  }, [householdId, key]);

  useEffect(() => {
    // Abre na hora com a cópia do aparelho
    const snap = readScreen<{ sections: GrocerySection[]; items: GroceryItem[]; house?: HouseStore[] }>(key);
    if (snap) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
      setSections(snap.sections ?? []);
      setItems(snap.items ?? []);
      setHouse(snap.house ?? []);
      setLoading(false);
    }
    load();
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`mercado:${householdId}:${tag()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_items", filter: `household_id=eq.${householdId}` }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(load, 800);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [householdId, key, load]);

  const stores = useMemo<MarketStore[]>(() => {
    const mine = house.filter((h) => h.store && h.store.status !== "planned").map((h) => ({ id: h.store_id, name: h.store!.name, location: h.location }));
    if (mine.length) return mine.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    // Casa sem mercado escolhido em Ajustes: vale onde já existe produto ligado
    const used = new Set([...byItem.values()].flatMap((p) => p.products.map((x) => x.store_id)));
    return [...allStores.values()].filter((s) => used.has(s.id)).map((s) => ({ id: s.id, name: s.name, location: null })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [house, byItem, allStores]);

  const linesOf = useCallback(
    (list: GroceryItem[]): CartLine[] => {
      const ids = new Set(stores.map((s) => s.id));
      return cartLines(list, (id) => (byItem.get(id)?.products ?? []).filter((p) => ids.has(p.store_id) && isLive(p)));
    },
    [byItem, stores],
  );
  const storeName = useCallback((id: string) => stores.find((s) => s.id === id)?.name ?? allStores.get(id)?.name ?? "Mercado", [stores, allStores]);

  return { sections, items, setItems, stores, allStores, byItem, linesOf, storeName, loading, pricesReady: ready, error, setError, reload: load, reloadPrices };
}
export type Market = ReturnType<typeof useMarket>;

/** Os itens de uma lista: quantidade, mercado escolhido e o que já foi comprado. */
export function useListLines(householdId: string, listId: string | null) {
  const [state, setState] = useState<{ id: string | null; rows: GroceryListItem[] | null }>({ id: null, rows: null });
  const [error, setError] = useState("");
  // Item tirado continua no estado, fora da lista, para o "Desfazer"
  const rows = useMemo(() => (state.id === listId ? (state.rows?.filter((r) => r.on_list) ?? null) : null), [state, listId]);

  // Gravações em ordem; enquanto houver uma no caminho, o que vem do banco ainda é antigo
  const saving = useRef(0);
  const last = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(async () => {
    if (!listId || saving.current) return;
    const { data, error: e } = await createClient().from("grocery_list_items").select("*").eq("list_id", listId).eq("on_list", true);
    if (e) {
      if (!readScreen(`itens:${listId}`)) setError(ptError(e));
      return;
    }
    if (saving.current) return;
    setState({ id: listId, rows: (data ?? []) as GroceryListItem[] });
    writeScreen(`itens:${listId}`, data);
  }, [listId]);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  }, [load]);

  useEffect(() => {
    if (!listId) return;
    const snap = readScreen<GroceryListItem[]>(`itens:${listId}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
    setState({ id: listId, rows: snap });
    setError("");
    load();
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`itens:${listId}:${tag()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_list_items", filter: `household_id=eq.${householdId}` }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(load, 600);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [householdId, listId, load]);

  /** Muda na tela na hora e grava; se falhar, volta ao que está no banco. */
  async function save(patches: Map<string, Partial<Pick<GroceryListItem, "store_id" | "checked" | "checked_at" | "quantity" | "unit" | "on_list">>>) {
    if (!listId || !patches.size) return;
    setError("");
    setState((s) => ({ ...s, rows: (s.rows ?? []).map((r) => (patches.has(r.item_id) ? { ...r, ...patches.get(r.item_id) } : r)) }));
    const groups = new Map<string, { patch: Partial<GroceryListItem>; ids: string[] }>();
    for (const [id, patch] of patches) {
      const k = JSON.stringify(patch);
      const g = groups.get(k) ?? { patch, ids: [] as string[] };
      g.ids.push(id);
      groups.set(k, g);
    }
    saving.current++;
    const send = async () => {
      const supabase = createClient();
      const results = await Promise.all([...groups.values()].map((g) => supabase.from("grocery_list_items").update(g.patch).eq("list_id", listId).in("item_id", g.ids)));
      return results.find((r) => r.error)?.error;
    };
    const run = last.current.then(send, send);
    last.current = run;
    const failed = await run.catch((e) => e as Error);
    saving.current--;
    if (failed) setError(ptError(failed));
    // A pessoa pode ter trocado de lista enquanto gravava
    latest.current();
  }
  const chooseStores = (to: Map<string, string>) => save(new Map([...to].map(([id, store_id]) => [id, { store_id }])));
  const setBought = (ids: string[], bought: boolean) => {
    const checked_at = bought ? new Date().toISOString() : null;
    return save(new Map(ids.map((id) => [id, { checked: bought, checked_at }])));
  };
  const setQty = (id: string, quantity: number, unit: string | null) => save(new Map([[id, { quantity, unit }]]));
  /** Tira da lista (ou devolve); o produto continua no catálogo da casa. */
  const setOnList = (id: string, on: boolean) => save(new Map([[id, { on_list: on }]]));
  return { rows, error, chooseStores, setBought, setQty, setOnList };
}
