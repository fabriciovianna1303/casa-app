"use client";

import { useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import { IfoodStores, useIfoodStores } from "@/components/ifood-stores";
import { formatQty } from "@/lib/format";
import { ifoodSearchUrl } from "@/lib/ifood";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import type { GroceryItem } from "@/lib/types";
import { count, describe } from "./market-ui";

/** Comprar a lista no iFood: um item por vez, na busca do mercado escolhido. O preço só aparece lá. */
export function IfoodCart({ householdId, items, onBought }: { householdId: string; items: GroceryItem[]; onBought: () => void }) {
  const ifood = useIfoodStores(householdId);
  const lastKey = `ifood-mercado:${householdId}`;
  const [picked, setPicked] = useState<string | null>(() => readScreen<string>(lastKey));
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [managing, setManaging] = useState(false);

  if (managing) {
    return (
      <div className="space-y-4">
        <IfoodStores ifood={ifood} />
        <button type="button" onClick={() => setManaging(false)} className="btn-secondary min-h-12 w-full">Voltar para a lista</button>
      </div>
    );
  }
  if (!ifood.stores) return <div className="h-60 animate-pulse rounded-[28px] bg-surface" />;

  const active = ifood.stores.filter((s) => s.active);
  const store = active.find((s) => s.id === picked) ?? active[0];
  if (!store) {
    return (
      <div className="space-y-4" data-testid="ifood-cart">
        {ifood.error ? <p role="alert" className="alert-error">{ifood.error}</p> : <p>Nenhum mercado do iFood ligado.</p>}
        <button type="button" onClick={() => setManaging(true)} className="btn-primary min-h-12 w-full">Escolher mercados</button>
      </div>
    );
  }

  const next = items.find((i) => !opened.has(i.id));
  const open = (id: string) => setOpened((prev) => new Set(prev).add(id));
  // Mercado novo começa do zero
  const change = (id: string) => {
    setPicked(id);
    writeScreen(lastKey, id);
    setOpened(new Set());
  };

  return (
    <div className="space-y-3.5" data-testid="ifood-cart" data-sheet-own>
      <div>
        <label htmlFor="ifood-mercado" className="label">Supermercado</label>
        <select id="ifood-mercado" className="input" value={store.id} onChange={(e) => change(e.target.value)}>
          {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="button" onClick={() => setManaging(true)} className="min-h-11 text-sm font-medium underline">Escolher mercados</button>
      </div>
      <p className="text-sm text-muted">Cada item abre a busca deste mercado no iFood, na sua conta. Os preços aparecem lá.</p>
      <h3 className="font-medium">{count(items.length, "item da lista", "itens da lista")}</h3>
      <ul className="space-y-1.5">
        {items.map((i) => {
          const done = opened.has(i.id);
          const about = [describe(i), i.quantity ? formatQty(i.quantity, i.unit) : ""].filter(Boolean).join(", ");
          return (
            <li key={i.id}>
              <a
                href={ifoodSearchUrl(store, i) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => open(i.id)}
                aria-label={`Buscar ${i.name} no iFood${done ? ", já aberto" : ""}`}
                className={`flex min-h-15 items-center gap-3 rounded-[18px] border-2 px-3.5 py-2 ${i === next ? "border-foreground" : "border-transparent"} ${done ? "bg-surface-2" : "bg-field"}`}
                data-testid="ifood-item"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{i.name}</span>
                  {about && <span className="block text-[13px] break-words text-muted">{about}</span>}
                </span>
                {done ? <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-medium"><Check className="size-4" aria-hidden /> Aberto</span> : <ExternalLink className="size-4.5 shrink-0" aria-hidden />}
              </a>
            </li>
          );
        })}
      </ul>
      <div className="sticky bottom-0 -mx-5 -mb-5 space-y-2.5 border-t border-border bg-surface px-5 pt-3.5 pb-5">
        <p role="status" className="text-sm text-muted">{next ? `${opened.size} de ${items.length} abertos` : "Todos os itens foram abertos. Confira e pague no iFood."}</p>
        {next ? (
          <a href={ifoodSearchUrl(store, next) ?? undefined} target="_blank" rel="noopener noreferrer" onClick={() => open(next.id)} className="btn-primary min-h-12 w-full" data-testid="ifood-next">Buscar {next.name}</a>
        ) : (
          <button type="button" onClick={onBought} className="btn-primary min-h-12 w-full">Marcar como comprada</button>
        )}
      </div>
    </div>
  );
}
