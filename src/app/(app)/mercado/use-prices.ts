"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { comparePaid, lowest, type Comparison } from "@/lib/prices";
import type { Store, StoreProduct } from "@/lib/types";

export type ItemPrices = {
  products: StoreProduct[];
  best: StoreProduct | null;
  paid: { price: number; at: string; store: string | null } | null;
  comparison: Comparison | null;
};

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
        .select("item_id, price_paid, purchased_at, store_name")
        .eq("household_id", householdId)
        .not("item_id", "is", null)
        .order("purchased_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase.from("stores").select("*"),
    ]);
    if (sp.error) return; // sem internet: a lista segue sem preços
    const paid = new Map<string, ItemPrices["paid"]>();
    for (const p of pu.data ?? []) {
      if (!paid.has(p.item_id)) paid.set(p.item_id, { price: Number(p.price_paid), at: p.purchased_at, store: p.store_name });
    }
    const grouped = new Map<string, StoreProduct[]>();
    for (const p of (sp.data ?? []) as StoreProduct[]) grouped.set(p.item_id, [...(grouped.get(p.item_id) ?? []), p]);
    const next = new Map<string, ItemPrices>();
    for (const [itemId, products] of grouped) {
      const best = lowest(products);
      const pd = paid.get(itemId) ?? null;
      next.set(itemId, { products, best, paid: pd, comparison: comparePaid(best?.last_price == null ? null : Number(best.last_price), pd?.price) });
    }
    // itens só com preço pago também aparecem no painel
    for (const [itemId, pd] of paid) if (!next.has(itemId)) next.set(itemId, { products: [], best: null, paid: pd, comparison: null });
    setByItem(next);
    setStores(new Map(((st.data ?? []) as Store[]).map((s) => [s.id, s])));
  }, [householdId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    const channel = supabase
      .channel(`prices:${householdId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "store_products", filter: `household_id=eq.${householdId}` }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [householdId, load]);

  return { byItem, stores, reload: load };
}
