"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { formatBRL, formatQty } from "@/lib/format";
import { groupBySection } from "@/lib/grocery";
import { estimateItem } from "@/lib/projection";
import type { GroceryItem, GrocerySection } from "@/lib/types";
import { RowPrice } from "./row-price";
import type { ItemPrices } from "./use-prices";

/** Montar a lista tocando nos produtos que a casa já comprou, com a soma prevista do que foi escolhido. */
export function ProductPicker({
  items,
  sections,
  prices,
  listTotal,
  onAdd,
}: {
  items: GroceryItem[];
  sections: GrocerySection[];
  prices: Map<string, ItemPrices>;
  listTotal: number;
  onAdd: (ids: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const offList = items.filter((i) => !i.on_list);
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const shown = q.trim() ? offList.filter((i) => norm(i.name).includes(norm(q.trim()))) : offList;
  const groups = useMemo(() => groupBySection(
        // groupBySection só agrupa o que está na lista; aqui o agrupamento é dos produtos fora dela.
        shown.map((i) => ({ ...i, on_list: true, checked: false })),
        sections,
      ).filter((g) => g.items.length), [sections, shown]);
  const estimate = (i: GroceryItem) => {
    const p = prices.get(i.id);
    return p ? estimateItem(i, p.best, p.paid) : null;
  };
  const pickedTotal = [...picked].reduce((sum, id) => {
    const it = items.find((x) => x.id === id);
    return sum + (it ? (estimate(it)?.total ?? 0) : 0);
  }, 0);
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (offList.length === 0) {
    return <p className="text-sm text-muted">Todos os produtos que vocês já compraram estão na lista. Para um produto novo, digite em “Adicionar”.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input className="input pl-11" placeholder="Buscar produto" aria-label="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {groups.length === 0 && <p className="text-sm text-muted">Nenhum produto com “{q}”.</p>}
      {groups.map(({ section, items: list }) => (
        <section key={section?.id ?? "none"} aria-label={section?.name ?? "Sem setor"}>
          <p className="mb-1 px-2 text-xs font-medium text-muted uppercase">{section ? `${section.icon ?? ""} ${section.name}` : "Sem setor"}</p>
          <ul>
            {list.map((i) => {
              const e = estimate(i);
              return (
                <li key={i.id}>
                  <label className="flex min-h-12 items-center gap-3 rounded-2xl px-2 hover:bg-surface-2">
                    <input type="checkbox" className="size-5 shrink-0 accent-[var(--foreground)]" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{i.name}</span>
                      {i.quantity != null && <span className="block text-xs text-muted">{formatQty(i.quantity, i.unit)}</span>}
                    </span>
                    <span className="shrink-0 text-right text-sm tabular-nums">
                      {e ? <RowPrice value={e.total} /> : <span className="text-xs text-muted">sem preço</span>}
                      {e?.source === "pago" && <span className="block text-[11px] text-muted">último pago</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="sticky bottom-0 -mx-1 space-y-2 rounded-3xl bg-surface p-1 pt-2">
        <p className="flex justify-between px-2 text-sm">
          <span className="text-muted">Lista com os escolhidos</span>
          <strong className="tabular-nums" data-testid="picker-total">{formatBRL(listTotal + pickedTotal)}</strong>
        </p>
        <button onClick={() => onAdd([...picked])} disabled={picked.size === 0} className="btn-primary w-full">
          {picked.size === 0 ? "Escolha os produtos" : `Adicionar ${picked.size} ${picked.size === 1 ? "produto" : "produtos"} (+${formatBRL(pickedTotal)})`}
        </button>
      </div>
    </div>
  );
}
