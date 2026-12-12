"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ListChecks, X } from "lucide-react";

/** Tela cheia com um passo por vez, letra grande e a tela sempre ligada. */
export function CookMode({ title, steps, ingredients, onClose }: { title: string; steps: string[]; ingredients: string[]; onClose: () => void }) {
  const [idx, setIdx] = useState(0);
  const [showIng, setShowIng] = useState(false);
  const [awake, setAwake] = useState(false);

  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        lock = await navigator.wakeLock?.request("screen");
        setAwake(!!lock);
      } catch {
        setAwake(false);
      }
    };
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIdx((i) => Math.min(steps.length - 1, i + 1));
      if (e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      lock?.release().catch(() => {});
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("keydown", onKey);
    };
  }, [steps.length, onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Modo cozinha: ${title}`} className="pt-safe pb-safe fixed inset-0 z-50 flex flex-col bg-background">
      <div className="flex items-center gap-2 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-sm text-muted">{title}{awake ? " · tela sempre ligada" : ""}</p>
        <button className="btn-ghost size-11 px-0" onClick={() => setShowIng((v) => !v)} aria-pressed={showIng} aria-label="Ingredientes"><ListChecks className="size-5" /></button>
        <button className="btn-ghost size-11 px-0" onClick={onClose} aria-label="Sair do modo cozinha"><X className="size-5" /></button>
      </div>
      {showIng ? (
        <ul className="flex-1 space-y-2 overflow-y-auto px-6 py-4 text-xl">
          {ingredients.map((i, n) => <li key={n}>{i}</li>)}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col justify-center gap-6 overflow-y-auto px-6">
          <p className="text-sm text-muted">Passo {idx + 1} de {steps.length}</p>
          <p className="text-3xl leading-snug font-medium tracking-[-0.02em] md:text-5xl" aria-live="polite">{steps[idx]}</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 p-4">
        <button className="btn-secondary min-h-16 text-lg" disabled={idx === 0} onClick={() => setIdx((i) => i - 1)}><ChevronLeft className="size-5" aria-hidden /> Anterior</button>
        {idx < steps.length - 1 ? (
          <button className="btn-primary min-h-16 text-lg" onClick={() => setIdx((i) => i + 1)}>Próximo <ChevronRight className="size-5" aria-hidden /></button>
        ) : (
          <button className="btn-primary min-h-16 text-lg" onClick={onClose}>Terminei</button>
        )}
      </div>
    </div>
  );
}
