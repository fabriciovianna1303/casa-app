"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export const ALERTS_READ_EVENT = "casa:alerts-read";

/** Quantos alertas da casa chegaram depois da última vez que a pessoa abriu a tela de alertas. */
export function useUnreadAlerts(householdId: string | undefined) {
  const [count, setCount] = useState(0);
  // Barra de baixo e menu lateral usam o hook ao mesmo tempo: cada um precisa do seu canal
  const instance = useId();

  const load = useCallback(async () => {
    if (!householdId) return;
    const supabase = createClient();
    const { data: read } = await supabase.from("alert_reads").select("read_at").eq("household_id", householdId).maybeSingle();
    let q = supabase.from("alerts").select("id", { count: "exact", head: true }).eq("household_id", householdId);
    if (read?.read_at) q = q.gt("created_at", read.read_at);
    else q = q.gt("created_at", new Date(Date.now() - 7 * 86400_000).toISOString());
    const { count: n } = await q;
    setCount(n ?? 0);
  }, [householdId]);

  useEffect(() => {
    if (!householdId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    const ch = supabase
      .channel(`alerts-unread:${householdId}:${instance}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "alerts", filter: `household_id=eq.${householdId}` }, () => load())
      .subscribe();
    const onRead = () => setCount(0);
    window.addEventListener(ALERTS_READ_EVENT, onRead);
    window.addEventListener("focus", load);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener(ALERTS_READ_EVENT, onRead);
      window.removeEventListener("focus", load);
    };
  }, [householdId, load, instance]);

  return count;
}
