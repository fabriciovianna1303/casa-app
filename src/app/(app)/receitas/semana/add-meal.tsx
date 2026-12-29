"use client";

import { useState } from "react";
import { Check, Minus, Plus, Search } from "lucide-react";
import { normText } from "@/lib/recipes/search";
import { MEALS } from "@/lib/recipes/week";
import type { Meal, Recipe } from "@/lib/types";

export type PlanRecipe = Pick<Recipe, "id" | "title" | "servings" | "tags" | "favorite">;

export function Portions({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1 rounded-full bg-surface-2 p-1" role="group" aria-label="Porções">
      <button type="button" className="flex size-9 items-center justify-center rounded-full bg-surface disabled:opacity-40" disabled={value <= 1} onClick={() => onChange(value - 1)} aria-label="Menos porções"><Minus className="size-3.5" /></button>
      <span className="min-w-20 text-center text-sm whitespace-nowrap" aria-live="polite">{value} {value === 1 ? "porção" : "porções"}</span>
      <button type="button" className="flex size-9 items-center justify-center rounded-full bg-surface disabled:opacity-40" disabled={value >= 100} onClick={() => onChange(value + 1)} aria-label="Mais porções"><Plus className="size-3.5" /></button>
    </div>
  );
}

/** Escolhe refeição, receita e porções para um dia. */
export function AddMeal({ recipes, preset, onAdd }: { recipes: PlanRecipe[]; preset: string | null; onAdd: (meal: Meal, recipe: PlanRecipe, servings: number | null) => Promise<string | null> }) {
  const first = recipes.find((r) => r.id === preset) ?? null;
  const [meal, setMeal] = useState<Meal>("jantar");
  const [recipe, setRecipe] = useState<PlanRecipe | null>(first);
  const [servings, setServings] = useState(first?.servings ?? 1);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const terms = normText(query).split(/\s+/).filter(Boolean);
  const visible = recipes.filter((r) => terms.every((t) => normText([r.title, ...r.tags].join(" ")).includes(t)));

  async function add() {
    if (!recipe || busy) return;
    setBusy(true);
    setMsg("");
    const err = await onAdd(meal, recipe, recipe.servings ? servings : null);
    setBusy(false);
    if (err) setMsg(err);
  }

  return (
    <div className="space-y-4" data-sheet-own>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Refeição">
        {MEALS.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={meal === m.id} onClick={() => setMeal(m.id)} className={`chip min-h-11 ${meal === m.id ? "border-transparent bg-accent text-accent-fg" : ""}`}>{m.label}</button>
        ))}
      </div>
      <label className="relative block">
        <span className="sr-only">Buscar receita</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input className="input pl-11" type="search" placeholder="Buscar receita" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <ul className="max-h-[36dvh] space-y-1.5 overflow-y-auto" role="radiogroup" aria-label="Receita">
        {visible.map((r) => {
          const on = recipe?.id === r.id;
          return (
            <li key={r.id}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setRecipe(r);
                  setServings(r.servings ?? 1);
                }}
                className={`flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 py-2 text-left ${on ? "bg-accent text-accent-fg" : "bg-surface-2"}`}
              >
                <span className="min-w-0 flex-1 break-words">{r.title}</span>
                {on && <Check className="size-4 shrink-0" aria-hidden />}
              </button>
            </li>
          );
        })}
        {!visible.length && <li className="text-sm text-muted">Nenhuma receita encontrada.</li>}
      </ul>
      {recipe && (recipe.servings ? <Portions value={servings} onChange={setServings} /> : <p className="text-sm text-muted">Esta receita não informa porções. As quantidades entram como estão nela.</p>)}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <button type="button" className="btn-primary w-full" disabled={!recipe || busy} onClick={add}>{busy ? "Salvando…" : "Pôr na semana"}</button>
    </div>
  );
}
