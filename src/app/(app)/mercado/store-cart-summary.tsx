"use client";

import { ArrowRight, Check } from "lucide-react";
import { formatBRL } from "@/lib/format";
import type { CartSplit, StoreOffer, StoreTotal } from "@/lib/store-cart";

const products = (n: number) => `${n} ${n === 1 ? "produto" : "produtos"}`;

/** Um bloco por mercado: quantos produtos e quanto pagar em cada um. */
export function CartTiles({ split, storeName, selected, onSelect }: { split: CartSplit; storeName: (id: string) => string; selected?: string; onSelect?: (id: string) => void }) {
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Quanto pagar em cada mercado">
      {split.carts.map((c) => {
        const body = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate font-medium">{storeName(c.storeId)}</span>
              <span className="shrink-0 text-lg font-medium tabular-nums">{formatBRL(c.total)}</span>
            </span>
            <span className="block text-xs opacity-75">
              {products(c.items.length)}
              {c.unpriced > 0 && ` · ${c.unpriced} sem preço`}
            </span>
          </>
        );
        const on = selected === c.storeId;
        return (
          <li key={c.storeId} data-testid="store-cart">
            {onSelect ? (
              <button type="button" aria-pressed={on} onClick={() => onSelect(c.storeId)} className={`w-full rounded-2xl px-4 py-3 text-left ${on ? "bg-foreground text-background" : "bg-foreground/10"}`}>
                {body}
              </button>
            ) : (
              <div className="rounded-2xl bg-foreground/10 px-4 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A escolha valeu a pena? Compara com tudo no mercado base e com a combinação mais barata. Só informa. */
export function CartVerdict({ split, storeName, onOpen }: { split: CartSplit; storeName: (id: string) => string; onOpen?: () => void }) {
  if (!split.base || !split.priced) return null;
  const { saved, onlyElsewhere } = split.versusBase;
  const base = storeName(split.base);
  const left = split.swaps.reduce((s, x) => s + x.saving, 0);
  const canMove = split.unpriced.filter((u) => u.elsewhere.length).length;
  return (
    <div className="space-y-1 text-sm" data-testid="cart-verdict">
      {split.carts.length > 1 && (
        <p className="font-medium">
          {Math.abs(saved) < 0.01
            ? `Sua escolha custa o mesmo que comprar no ${base}.`
            : saved > 0
              ? `Você economiza ${formatBRL(saved)} em relação a comprar no ${base}.`
              : `Sua escolha custa ${formatBRL(-saved)} a mais que comprar no ${base}.`}
          {onlyElsewhere > 0 && <span className="font-normal text-foreground/75"> {products(onlyElsewhere)} sem preço no {base} {onlyElsewhere === 1 ? "ficou" : "ficaram"} fora desta conta.</span>}
        </p>
      )}
      <p className="text-foreground/75">
        {split.swaps.length
          ? `Dá para economizar ${split.carts.length > 1 && saved > 0 ? "mais " : ""}${formatBRL(left)} trocando ${products(split.swaps.length)} de mercado.`
          : split.unpriced.length
            ? "Entre os produtos com preço, esta é a combinação mais barata."
            : "Esta é a combinação mais barata com os preços de hoje."}
      </p>
      {onOpen && (split.swaps.length > 0 || canMove > 0) && (
        <button type="button" onClick={onOpen} className="btn mt-2 bg-foreground text-background" data-testid="open-swaps">
          {split.swaps.length ? "Ver onde economizar" : "Ver produtos sem preço"}
        </button>
      )}
    </div>
  );
}

/** Um toque põe tudo no mesmo mercado: é a base da comparação. */
export function BasePicker({ totals, count, split, storeName, onPick }: { totals: StoreTotal[]; count: number; split: CartSplit; storeName: (id: string) => string; onPick: (id: string) => void }) {
  const together = split.carts.length === 1;
  return (
    <div>
      <p className="mb-2 text-sm text-foreground/75" id="base-picker">Colocar tudo no mesmo mercado</p>
      <div role="group" aria-labelledby="base-picker" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {totals.map((t) => {
          const on = together && split.base === t.storeId;
          return (
            <button
              key={t.storeId}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(t.storeId)}
              className={`shrink-0 rounded-2xl border px-4 py-2.5 text-left ${on ? "border-transparent bg-accent text-accent-fg" : "border-foreground/20"}`}
              data-testid="base-store"
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {on && <Check className="size-3.5" aria-hidden />}
                {storeName(t.storeId)} · {formatBRL(t.total)}
              </span>
              <span className="block text-xs opacity-75">
                {t.covered === count ? `todos os ${count} produtos` : `${t.covered} de ${products(count)} com preço`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Trocas possíveis e produtos sem preço no mercado escolhido. Cada troca é uma decisão da pessoa. */
export function SwapList({ split, offerOf, storeName, onMove }: { split: CartSplit; offerOf: (itemId: string, storeId: string) => StoreOffer | undefined; storeName: (id: string) => string; onMove: (moves: { id: string; to: string }[]) => void }) {
  const missing = split.unpriced.filter((u) => u.elsewhere.length);
  if (!split.swaps.length && !missing.length) return <p className="text-sm">Nada a trocar: esta é a combinação mais barata com os preços de hoje.</p>;
  return (
    <div className="space-y-5">
      {split.swaps.length > 0 && (
        <section className="space-y-2" aria-label="Onde economizar">
          <p className="text-sm text-muted">Mesma quantidade, por menos. Vale pesar se compensa ir a mais um mercado.</p>
          <ul className="divide-y divide-border">
            {split.swaps.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{s.name}</p>
                  <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                    {storeName(s.from)} <ArrowRight className="size-3" aria-label="para" /> {storeName(s.to)} · {formatBRL(offerOf(s.id, s.to)?.pay ?? 0)}
                  </p>
                  {s.otherBrand && <p className="text-xs text-up">Outra marca: {s.otherBrand}</p>}
                </div>
                <span className="shrink-0 text-sm font-medium text-down tabular-nums">−{formatBRL(s.saving)}</span>
                <button type="button" onClick={() => onMove([{ id: s.id, to: s.to }])} className="btn-secondary shrink-0 px-4" aria-label={`Levar ${s.name} no ${storeName(s.to)}`}>Trocar</button>
              </li>
            ))}
          </ul>
          {split.swaps.length > 1 && (
            <button type="button" onClick={() => onMove(split.swaps.map((s) => ({ id: s.id, to: s.to })))} className="btn-primary w-full" data-testid="swap-all">
              Trocar os {split.swaps.length} e pagar {formatBRL(split.bestTotal)}
            </button>
          )}
        </section>
      )}
      {missing.length > 0 && (
        <section className="space-y-2" aria-label="Sem preço no mercado escolhido">
          <p className="font-medium">Sem preço no mercado escolhido</p>
          <ul className="divide-y divide-border">
            {missing.map((u) => (
              <li key={u.id} className="space-y-2 py-3">
                <p>{u.name}</p>
                <div className="flex flex-wrap gap-2">
                  {u.elsewhere.map((to) => (
                    <button key={to} type="button" onClick={() => onMove([{ id: u.id, to }])} className="chip min-h-11">
                      {storeName(to)} · {formatBRL(offerOf(u.id, to)?.pay ?? 0)}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
