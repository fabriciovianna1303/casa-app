"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { comparePaid, lowest, parsePack, type Comparison, type Pack } from "@/lib/prices";
import type { Store, StoreProduct } from "@/lib/types";

export type ItemPrices = {
  products: StoreProduct[];
  best: StoreProduct | null;
  paid: { price: number; at: string; store: string | null; brand: string | null; pack: Pack | null } | null;
  comparison: Comparison | null;
  /** Quantas vezes aparece nas compras registradas. */
  bought: number;
};

/** Compara por kg/L quando os dois lados têm o tamanho da embalagem na mesma medida; senão, preço da embalagem. */
export function compareToPaid(best: StoreProduct | null, pd: ItemPrices["paid"]) {
  if (best?.last_price == null || !pd) return null;
  const bp = best.pack_qty && best.pack_unit ? { qty: Number(best.pack_qty), unit: best.pack_unit } : parsePack(best.name);
  if (bp && pd.pack && bp.unit === pd.pack.unit) return comparePaid(Number(best.last_price) / bp.qty, pd.price / pd.pack.qty);
  return comparePaid(Number(best.last_price), pd.price);
}

/** Preços atuais vinculados a cada item da casa + último preço pago. */
export function usePrices(householdId: string) {
  const [byItem, setByItem] = useState<Map<string, ItemPrices>>(new Map());
  const [stores, setStores] = useState<Map<string, Store>>(new Map());

  const load = useCallback(async () => {
    const supabase = createClient();
    const [sp, pu, st] = await Promise.all([
      supabase.from("store_products").select("*").eq("household_id", householdId),
      supabase
        .from("purchases")
        .select("item_id, price_paid, purchased_at, store_name, brand, pack_qty, pack_unit")
        .eq("household_id", householdId)
        .not("item_id", "is", null)
        .order("purchased_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase.from("stores").select("*"),
    ]);
    if (sp.error) return; // sem internet: a lista segue sem preços
    const paid = new Map<string, ItemPrices["paid"]>();
    const bought = new Map<string, number>();
    for (const p of pu.data ?? []) {
      bought.set(p.item_id, (bought.get(p.item_id) ?? 0) + 1);
      if (!paid.has(p.item_id))
        paid.set(p.item_id, {
          price: Number(p.price_paid),
          at: p.purchased_at,
          store: p.store_name,
          brand: p.brand ?? null,
          pack: p.pack_qty && p.pack_unit ? { qty: Number(p.pack_qty), unit: p.pack_unit as Pack["unit"] } : null,
        });
    }
    const grouped = new Map<string, StoreProduct[]>();
    for (const p of (sp.data ?? []) as StoreProduct[]) grouped.set(p.item_id, [...(grouped.get(p.item_id) ?? []), p]);
    const next = new Map<string, ItemPrices>();
    for (const [itemId, products] of grouped) {
      const best = lowest(products);
      const pd = paid.get(itemId) ?? null;
      next.set(itemId, { products, best, paid: pd, comparison: compareToPaid(best, pd), bought: bought.get(itemId) ?? 0 });
    }
    // itens só com preço pago também aparecem no painel
    for (const [itemId, pd] of paid) if (!next.has(itemId)) next.set(itemId, { products: [], best: null, paid: pd, comparison: null, bought: bought.get(itemId) ?? 0 });
    setByItem(next);
    setStores(new Map(((st.data ?? []) as Store[]).map((s) => [s.id, s])));
  }, [householdId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    // A escolha automática grava vários produtos seguidos: junta os avisos e recarrega uma vez só
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`prices:${householdId}:${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "store_products", filter: `household_id=eq.${householdId}` }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(load, 800);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [householdId, load]);

  return { byItem, stores, reload: load };
}

/**
 * Vincula sozinho os itens da lista ao produto de menor preço por kg/L em cada supermercado da casa.
 * Roda ao abrir a lista e quando entram itens novos; o servidor só busca o que não foi conferido nas últimas 6 h
 * e processa em lotes, então repete enquanto houver itens pendentes.
 */
export function useAutoLink(householdId: string, items: { id: string; auto_price?: boolean; auto_checked_at?: string | null }[], enabled: boolean, onDone: () => void) {
  const tried = useRef(new Set<string>());
  const running = useRef(false);
  const first = useRef(true);
  const key = items
    .filter((i) => i.auto_price !== false && !i.auto_checked_at)
    .map((i) => i.id)
    .join(",");

  useEffect(() => {
    if (!enabled || running.current) return;
    const fresh = key ? key.split(",").filter((id) => !tried.current.has(id) && !id.startsWith("tmp")) : [];
    // Rodada geral (todos os itens pendentes) no máximo a cada 6 h por aparelho; itens novos vão um a um, na hora
    const stamp = `casa:autolink:${householdId}`;
    const lastRound = Number(typeof localStorage !== "undefined" ? localStorage.getItem(stamp) ?? 0 : 0);
    const roundDue = first.current && Date.now() - lastRound > 6 * 60 * 60 * 1000;
    first.current = false;
    if (!fresh.length && !roundDue) return;
    const t = setTimeout(async () => {
      running.current = true;
      for (const id of fresh) tried.current.add(id);
      const supabase = createClient();
      let changed = false;
      try {
        // Só os itens novos: o preço deles aparece sem esperar o lote da casa inteira
        for (const id of fresh.slice(0, 10)) {
          const { data, error } = await supabase.functions.invoke("precos", { body: { action: "auto", householdId, itemId: id } });
          if (!error && data?.results?.length) changed = true;
        }
        if (roundDue) {
          try {
            localStorage.setItem(stamp, String(Date.now()));
          } catch {}
          for (let round = 0; round < 16; round++) {
            const { data, error } = await supabase.functions.invoke("precos", { body: { action: "auto", householdId } });
            if (error || !data) break;
            if (data.results?.length) changed = true;
            if (!data.pending) break;
          }
        }
        if (changed) onDone();
      } finally {
        running.current = false;
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [householdId, key, enabled, onDone]);
}
