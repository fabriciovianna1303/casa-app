"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ListChecks, MessageCircleQuestionMark, X } from "lucide-react";
import { useWakeLock } from "@/lib/use-wake-lock";
import { clearCook, writeCook, type CookSession } from "@/lib/recipes/cook-session";
import { formatAmount } from "@/lib/recipes/scale";
import { bySection } from "@/lib/recipes/parts";
import { itemKey } from "@/lib/recipes/shopping";
import { stepIngredients } from "@/lib/recipes/step-ingredients";
import { stepTimes, type KitchenTimer } from "@/lib/recipes/timers";
import { RunningTimers, StepTimers } from "./kitchen-timers";

export type CookIngredient = { id: string; item: string; text: string; scaled: number | null; grams: number | null; section: string | null; used_in: number[] };

function Amount({ i }: { i: CookIngredient }) {
  return <>{i.text}{i.grams != null && <span className="whitespace-nowrap text-muted"> ≈ {formatAmount(i.grams, "g")} g</span>}</>;
}

/** Tela cheia com um passo por vez, letra grande, ingredientes e cronômetros do passo, e a tela sempre ligada. */
export function CookMode({ recipeId, title, steps, ingredients, servings, scaled, initial, onAsk, onClose }: {
  recipeId: string;
  title: string;
  steps: string[];
  ingredients: CookIngredient[];
  servings: number | null;
  /** Porções diferentes das da receita: os números escritos no passo não mudam */
  scaled: boolean;
  initial: CookSession | null;
  onAsk: () => void;
  onClose: () => void;
}) {
  const [idx, setIdx] = useState(initial?.step ?? 0);
  const [timers, setTimers] = useState<KitchenTimer[]>(initial?.timers ?? []);
  const [showIng, setShowIng] = useState(false);
  const awake = useWakeLock(true);
  const byStep = useMemo(() => stepIngredients(steps, ingredients.map((i) => i.item), ingredients.map((i) => i.used_in)), [steps, ingredients]);
  // A parte só ajuda no passo quando o mesmo ingrediente está em outra linha
  const twice = useMemo(() => {
    const keys = ingredients.map((i) => itemKey(i.item));
    return keys.map((k) => keys.indexOf(k) !== keys.lastIndexOf(k));
  }, [ingredients]);
  const times = useMemo(() => steps.map(stepTimes), [steps]);

  useEffect(() => {
    if (idx || timers.length) writeCook(recipeId, { step: idx, servings, timers });
    else clearCook(recipeId);
  }, [recipeId, idx, servings, timers]);

  const go = useCallback((n: number) => {
    setShowIng(false);
    setIdx(Math.min(steps.length - 1, Math.max(0, n)));
  }, [steps.length]);

  const leave = useCallback(() => {
    if (timers.length && !confirm("Sair do modo cozinha? O tempo continua contando, mas o alarme só toca com esta tela aberta.")) return;
    onClose();
  }, [timers.length, onClose]);

  function finish() {
    if (timers.length && !confirm("Ainda há cronômetro ligado. Terminar e apagar?")) return;
    clearCook(recipeId);
    onClose();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Digitando, ou com um painel aberto por cima (o Esc é dele)
      if (e.target instanceof HTMLInputElement || document.querySelector("dialog[open]")) return;
      if (e.key === "ArrowRight") go(idx + 1);
      if (e.key === "ArrowLeft") go(idx - 1);
      if (e.key === "Escape") leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, idx, leave]);

  // "sal (a gosto)" duas vezes na lista aparece uma vez só: sem quantidade, não há o que escolher
  const here = byStep[idx].filter(({ index }, n, all) => ingredients[index].scaled != null || all.findIndex((x) => ingredients[x.index].text === ingredients[index].text) === n);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Modo cozinha: ${title}`} className="pt-safe pb-safe fixed inset-0 z-50 flex flex-col bg-background">
      <div className="flex items-center gap-2 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-sm text-muted">{title}{awake ? " · tela sempre ligada" : ""}</p>
        <button className="btn-ghost size-11 px-0" onClick={onAsk} aria-label="Tirar dúvida"><MessageCircleQuestionMark className="size-5" /></button>
        <button className="btn-ghost size-11 px-0" onClick={() => setShowIng((v) => !v)} aria-pressed={showIng} aria-label="Todos os ingredientes"><ListChecks className="size-5" /></button>
        <button className="btn-ghost size-11 px-0" onClick={leave} aria-label="Sair do modo cozinha"><X className="size-5" /></button>
      </div>
      {showIng ? (
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4 text-xl">
          {bySection(ingredients).map((g) => (
            <section key={g.section ?? ""} aria-label={g.section ?? "Ingredientes"} className="space-y-2">
              {g.section && <p className="text-sm font-medium text-muted">{g.section}</p>}
              <ul className="space-y-2">{g.lines.map((i) => <li key={i.id}><Amount i={i} /></li>)}</ul>
            </section>
          ))}
        </div>
      ) : (
        <div key={idx} className="flex flex-1 flex-col overflow-y-auto px-6 py-4">
          <div className="my-auto space-y-6">
            <p className="text-sm text-muted">Passo {idx + 1} de {steps.length}</p>
            <p className="text-3xl leading-snug font-medium tracking-[-0.02em] break-words md:text-5xl" aria-live="polite">{steps[idx]}</p>
            {here.length > 0 && (
              <section aria-label="Ingredientes deste passo" className="rounded-2xl bg-surface p-4">
                <ul className="space-y-2 text-xl">
                  {here.map(({ index, also, repeated }) => (
                    <li key={ingredients[index].id}>
                      <Amount i={ingredients[index]} />
                      {twice[index] && ingredients[index].section && <span className="block text-sm text-muted">{ingredients[index].section}</span>}
                      {repeated && ingredients[index].scaled != null && <span className="block text-sm font-medium">Está mais de uma vez na lista: confira qual usar aqui.</span>}
                      {!repeated && also.length > 0 && ingredients[index].scaled != null && (
                        <span className="block text-sm text-muted">total da receita, usado também {also.length === 1 ? "no passo" : "nos passos"} {also.map((n) => n + 1).join(", ")}</span>
                      )}
                    </li>
                  ))}
                </ul>
                {scaled && servings && <p className="pt-3 text-sm text-muted">Quantidades para {servings} {servings === 1 ? "porção" : "porções"}. Números e tempos escritos no passo são os da receita original.</p>}
              </section>
            )}
            <StepTimers step={idx} times={times[idx]} timers={timers} setTimers={setTimers} />
          </div>
        </div>
      )}
      <RunningTimers timers={timers} setTimers={setTimers} />
      <div className="grid grid-cols-2 gap-3 p-4">
        <button className="btn-secondary min-h-16 text-lg" disabled={idx === 0} onClick={() => go(idx - 1)}><ChevronLeft className="size-5" aria-hidden /> Anterior</button>
        {idx < steps.length - 1 ? (
          <button className="btn-primary min-h-16 text-lg" onClick={() => go(idx + 1)}>Próximo <ChevronRight className="size-5" aria-hidden /></button>
        ) : (
          <button className="btn-primary min-h-16 text-lg" onClick={finish}>Terminei</button>
        )}
      </div>
    </div>
  );
}
