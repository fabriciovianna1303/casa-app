"use client";

import { useState } from "react";
import { formatAmount, pluralUnit } from "@/lib/recipes/scale";
import type { WeekItem } from "@/lib/recipes/week";
import { SendToList } from "../[id]/send-to-list";

/** Confere a lista única da semana (tira o que já tem em casa) e escolhe para onde vai. */
export function WeekList({ householdId, items, meals, onSend }: { householdId: string; items: WeekItem[]; meals: number; onSend: (items: WeekItem[], listId: string, listName: string) => Promise<string | null> }) {
  const [off, setOff] = useState<Set<string>>(new Set());
  const chosen = items.filter((i) => !off.has(i.key));
  return (
    <div className="space-y-4" data-sheet-own>
      <p className="text-sm text-muted">Ingredientes de {meals} {meals === 1 ? "refeição" : "refeições"}, somados. Desmarque o que já tem em casa.</p>
      <ul className="max-h-[34dvh] space-y-0.5 overflow-y-auto" aria-label="Lista da semana">
        {items.map((i) => (
          <li key={i.key}>
            <label className="flex min-h-11 items-center gap-3 rounded-2xl px-2 py-1.5 hover:bg-surface-2">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-[var(--foreground)]"
                checked={!off.has(i.key)}
                onChange={() => setOff((prev) => { const n = new Set(prev); if (!n.delete(i.key)) n.add(i.key); return n; })}
              />
              <span className="min-w-0 flex-1 break-words">{i.name}</span>
              <span className="text-right text-sm text-muted tabular-nums">
                {i.quantity != null && `${formatAmount(i.quantity, i.unit)} ${pluralUnit(i.unit ?? "", i.quantity)}`}
                {i.partial && <span className="block">confira: falta medida em parte</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <SendToList householdId={householdId} count={chosen.length} onSend={(id, name) => onSend(chosen, id, name)} />
    </div>
  );
}
