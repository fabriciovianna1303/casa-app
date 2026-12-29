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
