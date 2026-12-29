"use client";

import { RECIPE_PERIODS, togglePeriod } from "@/lib/recipes/periods";
import type { RecipePeriod } from "@/lib/types";

/** Quando servir: dá para marcar mais de um */
export function PeriodPicker({ value, onChange, disabled }: { value: RecipePeriod[]; onChange: (v: RecipePeriod[]) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Quando servir" className="flex flex-wrap gap-2">
      {RECIPE_PERIODS.map((p) => (
        <button key={p.id} type="button" disabled={disabled} aria-pressed={value.includes(p.id)} onClick={() => onChange(togglePeriod(value, p.id))} className={`pill pill-soft flex-auto ${value.includes(p.id) ? "pill-on" : ""}`}>
          {p.label}
        </button>
      ))}
    </div>
  );
}
