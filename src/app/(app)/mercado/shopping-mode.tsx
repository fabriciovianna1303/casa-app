"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, CloudOff, X } from "lucide-react";
import { formatBRL, formatQty } from "@/lib/format";
import { groupBySection, sectionTone } from "@/lib/grocery";
import { productLabel } from "@/lib/prices";
import { cartTotals, estimateAt } from "@/lib/shopping";
import { useWakeLock } from "@/lib/use-wake-lock";
import type { GroceryItem, GrocerySection, Store } from "@/lib/types";
import type { ItemPrices } from "./use-prices";

type Props = {
  listName: string;
  items: GroceryItem[];
  sections: GrocerySection[];
  prices: Map<string, ItemPrices>;
  stores: Map<string, Store>;
  /** Mercado escolhido para cada item ainda por comprar. */
  storeOf: ReadonlyMap<string, string>;
  online: boolean;
  pending: number;
  onToggle: (item: GroceryItem) => void;
  /** "Não tinha": tira o item da lista (dá para desfazer) */
  onNotFound: (item: GroceryItem) => void;
  /** Desfaz o "não tinha": o item volta para a lista como estava */
  onRestore: (item: GroceryItem) => void;
  onClose: () => void;
};

const SWIPE = 90;
const storeKey = (listName: string) => `casa:lista:loja:${listName}`;

/** Tela cheia para usar dentro do mercado: letras grandes, toque para marcar, deslizar para "não tinha", tela sempre ligada. */
export function ShoppingMode({ listName, items, sections, prices, stores, storeOf, online, pending, onToggle, onNotFound, onRestore, onClose }: Props) {
  // Item já no carrinho sai da conta da lista, mas continua no mercado em que estava ao abrir
  const [opening] = useState(storeOf);
  const cartOf = (i: GroceryItem) => i.store_id ?? storeOf.get(i.id) ?? opening.get(i.id) ?? null;
  const divided = new Set(storeOf.values()).size > 1 || new Set(opening.values()).size > 1;
  const awake = useWakeLock(true);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [last, setLast] = useState<{ label: string; run: () => void } | null>(null);

  // Lojas que têm preço para algum item da lista
  const storeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const it of items) if (it.on_list) for (const p of prices.get(it.id)?.products ?? []) ids.add(p.store_id);
    return [...ids].filter((id) => stores.has(id));
  }, [items, prices, stores]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storeKey(listName));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage ao abrir
      if (saved && storeIds.includes(saved)) setStoreId(saved);
    } catch {}
  }, [listName, storeIds]);

  function pickStore(id: string | null) {
    setStoreId(id);
    try {
      if (id) localStorage.setItem(storeKey(listName), id);
      else localStorage.removeItem(storeKey(listName));
    } catch {}
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => setLast(null), 6000);
    return () => clearTimeout(t);
  }, [last]);

  // Compra dividida: no mercado escolhido aparecem só os itens que vão para ele
  const here = divided && storeId ? items.filter((i) => cartOf(i) === storeId) : items;
  const groups = groupBySection(here, sections);
  const priceStore = (i: GroceryItem) => storeId ?? (divided ? cartOf(i) : null);
  const parts = [...new Set(here.map(priceStore))].map((s) => cartTotals(here.filter((i) => priceStore(i) === s), (id) => prices.get(id), s));
  const totals = parts.reduce((a, b) => ({ inCart: a.inCart + b.inCart, left: a.left + b.left, unpriced: a.unpriced + b.unpriced }), { inCart: 0, left: 0, unpriced: 0 });
  const onList = here.filter((i) => i.on_list);
  const done = onList.filter((i) => i.checked).length;

  function toggle(item: GroceryItem) {
    onToggle(item);
    setLast({ label: item.checked ? `“${item.name}” voltou para a lista` : `“${item.name}” no carrinho`, run: () => onToggle({ ...item, checked: !item.checked }) });
  }
  function notFound(item: GroceryItem) {
    onNotFound(item);
    setLast({ label: `“${item.name}” não tinha`, run: () => onRestore(item) });
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={`Modo mercado: ${listName}`} className="pt-safe pb-safe fixed inset-0 z-50 flex flex-col bg-background text-foreground">
      <header className="flex items-center gap-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-muted">{listName}{awake ? " · tela ligada" : ""}</p>
          <p className="text-2xl font-medium tracking-[-0.03em]" aria-live="polite">{done} de {onList.length} <span className="text-muted">no carrinho</span></p>
        </div>
        {(!online || pending > 0) && (
          <span className="chip shrink-0 text-xs"><CloudOff className="size-3.5" aria-hidden /> {online ? `${pending} a enviar` : "sem internet"}</span>
        )}
        <button onClick={onClose} className="btn-secondary size-12 shrink-0 px-0" aria-label="Sair do modo mercado"><X className="size-6" /></button>
      </header>

      {storeIds.length > 0 && (
        <div className="px-4 pb-2">
          <div role="group" aria-label="Preços de qual loja" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            <button onClick={() => pickStore(null)} aria-pressed={storeId === null} className={`chip min-h-11 shrink-0 ${storeId === null ? "border-transparent bg-accent text-accent-fg" : "bg-surface"}`}>{divided ? "Todos" : "Menor preço"}</button>
            {storeIds.filter((id) => !divided || id === storeId || items.some((i) => i.on_list && cartOf(i) === id)).map((id) => (
              <button key={id} onClick={() => pickStore(id)} aria-pressed={storeId === id} className={`chip min-h-11 shrink-0 ${storeId === id ? "border-transparent bg-accent text-accent-fg" : "bg-surface"}`}>{stores.get(id)?.name}{divided && ` · ${items.filter((i) => i.on_list && !i.checked && cartOf(i) === id).length}`}</button>
            ))}
          </div>
          <p className="mt-1 text-sm" data-testid="cart-totals">
            No carrinho <strong>{formatBRL(totals.inCart)}</strong> · falta <strong>{formatBRL(totals.left)}</strong>
            {totals.unpriced > 0 && <span className="text-muted"> · {totals.unpriced} sem preço</span>}
          </p>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-3 pb-24">
        {onList.length === 0 ? (
          <p className="p-6 text-center text-muted">{storeId && divided ? "Nenhum item da lista vai para este mercado." : "A lista está vazia."}</p>
        ) : (
          groups.map(({ section, items: list }) => (
            <section key={section?.id ?? "none"} aria-label={section?.name ?? "Sem setor"} className="mb-4">
              <h2 className="sticky top-0 z-10 flex items-center gap-2 bg-background px-2 py-2 text-lg font-medium tracking-[-0.02em]">
                <span className="size-3 rounded-full" style={{ background: sectionTone(section?.position).dot }} aria-hidden />
                {section?.name ?? "Sem setor"}
                <span className="text-sm font-normal text-muted">{list.filter((i) => !i.checked).length}</span>
              </h2>
              <ul className="space-y-1.5">
                {list.map((item) => (
                  <Row key={item.id} item={item} prices={prices.get(item.id)} storeId={priceStore(item)} onToggle={() => toggle(item)} onNotFound={() => notFound(item)} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      {last && (
        <div role="status" className="fixed inset-x-4 bottom-6 z-50 mx-auto flex max-w-md items-center gap-3 rounded-full bg-foreground px-5 py-3 text-sm text-background shadow-lg">
          <span className="flex-1">{last.label}</span>
          <button onClick={() => { last.run(); setLast(null); }} className="rounded-full bg-lime px-3 py-1.5 font-medium text-foreground">Desfazer</button>
        </div>
      )}
    </div>
  );
}

function Row({ item, prices, storeId, onToggle, onNotFound }: { item: GroceryItem; prices?: ItemPrices; storeId: string | null; onToggle: () => void; onNotFound: () => void }) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const est = estimateAt(item, prices ? { products: prices.products, paid: prices.paid } : undefined, storeId);
  const best = storeId ? prices?.products.find((p) => p.store_id === storeId) : prices?.best;
  const label = best ? productLabel(best) : "";

  return (
    <li className="relative overflow-hidden rounded-2xl bg-surface-2">
      {/* Fundo que aparece ao deslizar para a esquerda */}
      <span className="absolute inset-y-0 right-0 flex w-full items-center justify-end bg-peach pr-5 text-base font-medium" aria-hidden>Não tinha</span>
      <div
        className="relative flex min-h-16 items-center bg-surface"
        style={{ transform: `translateX(${dx}px)`, transition: dragging ? "none" : "transform 0.15s", touchAction: "pan-y" }}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, y: e.clientY };
          moved.current = false;
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const d = e.clientX - start.current.x;
          if (Math.abs(d) > 8) moved.current = true;
          setDx(Math.max(-140, Math.min(0, d)));
        }}
        onPointerUp={() => {
          const was = dx;
          start.current = null;
          setDragging(false);
          setDx(0);
          if (was <= -SWIPE) onNotFound();
        }}
        onPointerCancel={() => {
          start.current = null;
          setDragging(false);
          setDx(0);
        }}
        onPointerLeave={() => {
          if (!start.current) return;
          start.current = null;
          setDragging(false);
          setDx(0);
        }}
      >
        <button
          onClick={() => {
            if (!moved.current) onToggle();
          }}
          aria-pressed={item.checked}
          className="flex min-h-16 flex-1 items-center gap-4 px-4 py-2 text-left"
        >
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-full border-2 ${item.checked ? "border-accent bg-accent text-accent-fg" : "border-foreground/30"}`}>
            {item.checked && <Check className="size-5" strokeWidth={3} />}
          </span>
          <span className={`min-w-0 flex-1 ${item.checked ? "text-muted line-through" : ""}`}>
            <span className="block text-xl leading-snug">{item.name}</span>
            {(label || item.note) && <span className="block truncate text-sm text-muted">{[label, item.note].filter(Boolean).join(" · ")}</span>}
          </span>
          <span className="flex shrink-0 flex-col items-end text-right">
            {(item.quantity != null || item.unit) && <span className="rounded-full bg-surface-2 px-3 py-0.5 text-base">{formatQty(item.quantity, item.unit)}</span>}
            {est && !item.checked && <span className="text-sm text-muted tabular-nums">{formatBRL(est.total)}</span>}
          </span>
        </button>
        <button onClick={onNotFound} className="flex size-12 shrink-0 items-center justify-center text-muted" aria-label={`Não tinha: ${item.name}`}>
          <X className="size-5" aria-hidden />
        </button>
      </div>
    </li>
  );
}
