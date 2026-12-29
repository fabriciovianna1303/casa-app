"use client";

import { useEffect, useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import { IfoodStores, useIfoodStores } from "@/components/ifood-stores";
import { formatQty } from "@/lib/format";
import { ifoodSearchUrl } from "@/lib/ifood";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import type { GroceryItem } from "@/lib/types";
import { count, describe } from "./market-ui";

type Progress = { day: string; opened: string[]; marked: string[] };
const today = () => new Date().toDateString();
const flip = (set: ReadonlySet<string>, id: string, on: boolean) => {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};

/**
 * Comprar a lista no iFood: um item por vez, na busca do mercado escolhido. O preço só aparece lá.
 * Abrir um item já o marca; só os marcados viram comprados e o resto continua na lista.
 */
export function IfoodCart({ householdId, listId, items, error, onBought }: { householdId: string; listId: string; items: GroceryItem[]; error: string; onBought: (ids: string[], bought: boolean) => void }) {
  const ifood = useIfoodStores(householdId);
  const lastKey = `ifood-mercado:${householdId}`;
  const progressKey = `ifood-andamento:${listId}`;
  const [picked, setPicked] = useState<string | null>(() => readScreen<string>(lastKey));
  // O celular pode fechar o Hestia enquanto a pessoa está no iFood: o andamento do dia fica no aparelho
  const [saved] = useState(() => {
    const p = readScreen<Progress>(progressKey);
    return p?.day === today() ? p : null;
  });
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(saved?.opened));
  const [marks, setMarks] = useState<ReadonlySet<string>>(() => new Set(saved?.marked));
  const [last, setLast] = useState<string[]>([]);
  useEffect(() => writeScreen(progressKey, { day: today(), opened: [...opened], marked: [...marks] } satisfies Progress), [progressKey, opened, marks]);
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

  const marked = items.filter((i) => marks.has(i.id));
  const next = items.find((i) => !opened.has(i.id) && !marks.has(i.id));
  const mark = (id: string, on: boolean) => {
    setMarks((prev) => flip(prev, id, on));
    setLast([]);
  };
  const open = (id: string) => {
    setOpened((prev) => flip(prev, id, true));
    mark(id, true);
  };
  // Mercado novo: o que não foi marcado pode ser procurado de novo
  const change = (id: string) => {
    setPicked(id);
    writeScreen(lastKey, id);
    setOpened(new Set(marks));
  };
  const buy = () => {
    const ids = marked.map((i) => i.id);
    setMarks(new Set());
    setLast(ids);
    onBought(ids, true);
  };
  const undo = () => {
    setMarks(new Set([...marks, ...last]));
    setLast([]);
    onBought(last, false);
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
      {items.length ? (
        <div>
          <h3 className="font-medium">{count(items.length, "item para comprar", "itens para comprar")}</h3>
          <p className="mt-0.5 text-sm text-muted">Abrir um item já marca o círculo. Desmarque o que você não comprou.</p>
        </div>
      ) : (
        <p>Tudo comprado nesta lista.</p>
      )}
      <ul className="space-y-1.5">
        {items.map((i) => {
          const seen = opened.has(i.id);
          const about = [describe(i), i.quantity ? formatQty(i.quantity, i.unit) : "", seen ? "já aberto" : ""].filter(Boolean).join(", ");
          return (
            <li key={i.id} className={`flex items-stretch rounded-[18px] border-2 ${i === next ? "border-foreground" : "border-transparent"} ${seen ? "bg-surface-2" : "bg-field"}`} data-testid="ifood-item">
              <label className="flex w-12 shrink-0 cursor-pointer items-center justify-center">
                <input type="checkbox" className="peer sr-only" checked={marks.has(i.id)} onChange={(e) => mark(i.id, e.target.checked)} aria-label={`Comprei ${i.name}`} />
                <span aria-hidden className="flex size-6 items-center justify-center rounded-full border-2 border-muted text-transparent peer-checked:border-accent peer-checked:bg-accent peer-checked:text-accent-fg peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground">
                  <Check className="size-3.5" strokeWidth={2.5} />
                </span>
              </label>
              <a href={ifoodSearchUrl(store, i) ?? undefined} target="_blank" rel="noopener noreferrer" onClick={() => open(i.id)} aria-label={`Buscar ${i.name} no iFood${seen ? ", já aberto" : ""}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-3.5">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{i.name}</span>
                  {about && <span className="block text-[13px] break-words text-muted">{about}</span>}
                </span>
                <ExternalLink className="size-4.5 shrink-0" aria-hidden />
              </a>
            </li>
          );
        })}
      </ul>
      {(next || marked.length > 0 || last.length > 0 || error) && (
        <div className="sticky bottom-0 -mx-5 -mb-5 space-y-2 border-t border-border bg-surface px-5 pt-3.5 pb-5">
          {error ? (
            <p role="alert" className="alert-error">{error}</p>
          ) : last.length > 0 && (
            <div role="status" className="flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-foreground pr-1.5 pl-4 text-sm text-background">
              <span>{count(last.length, "item comprado", "itens comprados")}.</span>
              <button type="button" onClick={undo} className="min-h-11 px-2.5 font-semibold text-lime">Desfazer</button>
            </div>
          )}
          {next && <a href={ifoodSearchUrl(store, next) ?? undefined} target="_blank" rel="noopener noreferrer" onClick={() => open(next.id)} className="btn-primary min-h-12 w-full" data-testid="ifood-next">Buscar {next.name}</a>}
          {marked.length > 0 && <button type="button" onClick={buy} className={`${next ? "btn-secondary" : "btn-primary"} min-h-12 w-full`} data-testid="ifood-bought">{marked.length === 1 ? "Marcar 1 item como comprado" : `Marcar ${marked.length} itens como comprados`}</button>}
        </div>
      )}
    </div>
  );
}
