"use client";

import { useEffect, useState } from "react";

/** Mantém a tela ligada enquanto `active` (modo mercado). Devolve se conseguiu; sem suporte, só não faz nada. */
export function useWakeLock(active: boolean) {
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    if (!active) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const request = async () => {
      try {
        lock = (await navigator.wakeLock?.request("screen")) ?? null;
        if (alive) setAwake(!!lock);
      } catch {
        if (alive) setAwake(false);
      }
    };
    request();
    // O sistema solta a trava quando a tela apaga ou o app sai de cena: pede de novo ao voltar
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      lock?.release().catch(() => {});
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active]);
  return active && awake;
}
