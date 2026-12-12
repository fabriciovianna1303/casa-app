"use client";

import { useMemo, useState } from "react";
import { Pin, PinOff } from "lucide-react";
import type { GroceryItem, GrocerySection } from "@/lib/types";

export function StaplesPicker({
  items,
  sections,
  onAdd,
  onToggleStaple,
}: {
  items: GroceryItem[];
  sections: GrocerySection[];
  onAdd: (ids: string[]) => void;
  onToggleStaple: (item: GroceryItem) => void;
}) {
  const staples = items.filter((i) => i.is_staple).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const offList = staples.filter((i) => !i.on_list);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(offList.map((i) => i.id)));
  const [showAll, setShowAll] = useState(false);
  const sectionName = useMemo(() => new Map(sections.map((s) => [s.id, `${s.icon ?? ""} ${s.name}`])), [sections]);
  const frequent = items
    .filter((i) => !i.is_staple && i.times_added >= 2)
    .sort((a, b) => b.times_added - a.times_added)
    .slice(0, 10);

  return (
    <div className="space-y-4">
      {staples.length === 0 ? (
        <p className="text-sm text-muted">
          Itens fixos são o que a casa sempre compra. Marque “Item fixo” ao editar um item, ou fixe abaixo os que vocês mais compram.
        </p>
      ) : offList.length === 0 ? (
        <p className="text-sm text-muted">Todos os itens fixos já estão na lista.</p>
      ) : (
        <>
          <p className="text-sm text-muted">Escolha o que entra na lista desta semana.</p>
          <ul className="space-y-1">
            {offList.map((i) => (
              <li key={i.id}>
                <label className="flex min-h-12 items-center gap-3 rounded-xl px-2 hover:bg-surface-2">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--foreground)]"
                    checked={picked.has(i.id)}
                    onChange={() =>
                      setPicked((p) => {
                        const n = new Set(p);
                        if (n.has(i.id)) n.delete(i.id);
                        else n.add(i.id);
                        return n;
                      })
                    }
                  />
                  <span className="flex-1">{i.name}</span>
                  <span className="text-xs text-muted">{i.section_id ? sectionName.get(i.section_id) : ""}</span>
                </label>
              </li>
            ))}
          </ul>
          <button onClick={() => onAdd([...picked])} disabled={picked.size === 0} className="btn-primary w-full">
            Adicionar {picked.size} {picked.size === 1 ? "item" : "itens"}
          </button>
        </>
      )}

      {frequent.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Vocês compram sempre</p>
          <ul className="flex flex-wrap gap-2">
            {frequent.map((i) => (
              <li key={i.id}>
                <button onClick={() => onToggleStaple(i)} className="flex min-h-9 items-center gap-1 rounded-full border border-border px-3 text-sm">
                  <Pin className="size-3.5" aria-hidden /> Fixar {i.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {staples.length > 0 && (
        <details open={showAll} onToggle={(e) => setShowAll((e.target as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer py-2 text-sm text-muted">Gerenciar itens fixos ({staples.length})</summary>
          <ul className="space-y-1">
            {staples.map((i) => (
              <li key={i.id} className="flex min-h-11 items-center gap-2 px-2 text-sm">
                <span className="flex-1">{i.name}</span>
                <button onClick={() => onToggleStaple(i)} className="btn-ghost min-h-9 px-2 text-muted" aria-label={`Desafixar ${i.name}`}>
                  <PinOff className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
