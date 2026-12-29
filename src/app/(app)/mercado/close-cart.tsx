"use client";

import { useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import { FAVORITE_STORES, favoriteListUrl } from "@/lib/cart-favorite";
import { formatBRL } from "@/lib/format";
import type { StoreOffer } from "@/lib/store-cart";
import type { GroceryItem, Store } from "@/lib/types";
import { vtexCartUrl, vtexStoreOf } from "../../../../supabase/functions/_shared/prices/cart-link";
import { FavoriteHelp } from "./favorite-help";

export type CartEntry = { item: GroceryItem; offer: StoreOffer };
const units = (o: StoreOffer) => Math.max(1, Math.min(99, Math.round(o.packs)));

/** Fechar a compra de um mercado: leva os itens para o carrinho do site ou abre um produto por vez. */
export function CloseCart({ store, entries, onBought }: { store: Store; entries: CartEntry[]; onBought: () => void }) {
  const [opened, setOpened] = useState(0);
  const total = entries.reduce((s, e) => s + e.offer.pay, 0);
  const lines = entries.map((e) => ({ externalId: e.offer.product.external_id, quantity: units(e.offer) }));
  const vtex = vtexStoreOf(store);
  const cartUrl = vtex ? vtexCartUrl(vtex, lines) : null;
  const favUrl = !cartUrl && FAVORITE_STORES.has(store.id) ? favoriteListUrl(store.id, entries[0]?.offer.product.location, lines) : null;
  const url = cartUrl ?? favUrl;
  // Mercado que não recebe a lista: um produto por vez, na ordem
  const pages = url ? [] : entries.filter((e) => e.offer.product.url);
  const next = pages[opened];

  return (
    <div className="space-y-4" data-testid="close-cart">
      <p>
        {cartUrl
          ? "O site abre com estes itens no carrinho. Você entra com a sua conta, confere e paga lá."
          : favUrl
            ? <>O site abre com a lista. Entre na sua conta e toque no favorito <strong className="font-medium">Hestia: pôr no carrinho</strong> para todos os itens irem para o carrinho.</>
            : "Este mercado não aceita receber a lista pronta. O Hestia abre um produto por vez para você tocar em comprar."}
      </p>
      <ul className="divide-y divide-border">
        {entries.map(({ item, offer }) => (
          <li key={item.id} className="flex justify-between gap-3 py-2.5">
            <span className="min-w-0 break-words">{units(offer)} x {offer.product.name}</span>
            <span className="shrink-0 font-medium tabular-nums">{formatBRL(offer.pay)}</span>
          </li>
        ))}
      </ul>
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">Total previsto</span>
        <span className="headline text-2xl tabular-nums">{formatBRL(total)}</span>
      </p>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-12 w-full" data-testid={cartUrl ? "cart-link" : "favorite-link"}>
          <ExternalLink className="size-4" aria-hidden /> Levar itens para o site
        </a>
      ) : next ? (
        <>
          <a href={next.offer.product.url!} target="_blank" rel="noopener noreferrer" onClick={() => setOpened((n) => n + 1)} className="btn-primary min-h-12 w-full" data-testid="open-next">
            <ExternalLink className="size-4" aria-hidden /> {opened ? "Abrir o próximo produto" : "Abrir o primeiro produto"}
          </a>
          <p role="status" className="text-sm text-muted">Próximo: {next.item.name}, {opened + 1} de {pages.length}.</p>
        </>
      ) : pages.length ? (
        <p role="status" className="rounded-2xl bg-sage p-3.5">Todos os produtos foram abertos. <button type="button" className="font-medium underline" onClick={() => setOpened(0)}>Abrir de novo</button></p>
      ) : store.website ? (
        <a href={store.website} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-12 w-full"><ExternalLink className="size-4" aria-hidden /> Abrir o site</a>
      ) : null}
      {favUrl && <FavoriteHelp storeName={store.name} />}
      <button type="button" onClick={onBought} className="btn-secondary min-h-12 w-full" data-testid="mark-bought"><Check className="size-4" aria-hidden /> Marcar como comprada</button>
      <p className="text-sm text-muted">Login, entrega e pagamento ficam no site do mercado. O Hestia não vê sua senha.</p>
    </div>
  );
}
