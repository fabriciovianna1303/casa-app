"use client";

import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, ShoppingCart } from "lucide-react";
import { formatBRL, formatQty } from "@/lib/format";
import { orderFor } from "@/lib/online-order";
import { FAVORITE_STORES, favoriteHref, favoriteListUrl } from "@/lib/cart-favorite";
import { productLabel } from "@/lib/prices";
import { vtexCartUrl, vtexStoreOf } from "../../../../supabase/functions/_shared/prices/cart-link";
import type { GroceryItem, Store } from "@/lib/types";
import { RowPrice } from "./row-price";
import type { ItemPrices } from "./use-prices";

/**
 * Comprar online: escolhe a loja e manda a lista para o site dela.
 * Lojas VTEX (Atacadão): um link põe tudo no carrinho do site, no navegador da pessoa (com o login dela).
 * Outras (Tauste, Confiança): compra guiada, abrindo a página de cada produto para adicionar no site.
 * O app nunca vê login, senha nem pagamento da loja.
 */
export function OnlineOrder({
  items: all,
  storeOf,
  prices,
  stores,
  onMarkBought,
}: {
  items: GroceryItem[];
  /** Mercado escolhido para cada item: com a compra dividida, cada site recebe só o que é dele. */
  storeOf: ReadonlyMap<string, string>;
  prices: Map<string, ItemPrices>;
  stores: Map<string, Store>;
  onMarkBought: (item: GroceryItem) => void;
}) {
  const productsOf = (id: string) => prices.get(id)?.products ?? [];
  const options = useMemo(() => {
    const ids = new Set<string>();
    for (const it of all) if (it.on_list && !it.checked) for (const p of prices.get(it.id)?.products ?? []) ids.add(p.store_id);
    const carts = new Set(storeOf.values());
    const divided = carts.size > 1;
    return [...ids].filter((id) => stores.has(id) && (!divided || carts.has(id)))
      .map((id) => ({ id, store: stores.get(id)!, ...orderFor(divided ? all.filter((i) => storeOf.get(i.id) === id) : all, productsOf, id) }))
      .sort((a, b) => b.lines.length - a.lines.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- productsOf lê de prices
  }, [all, storeOf, prices, stores]);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const current = options.find((o) => o.id === storeId) ?? options[0];

  if (!current) {
    return <p className="text-sm text-muted">Nenhum item da lista tem produto ligado a um supermercado ainda. Abra um item e ligue o produto em “Preços nas lojas”.</p>;
  }
  const vtex = vtexStoreOf(current.store);
  const cartUrl = vtex ? vtexCartUrl(vtex, current.lines.map((l) => ({ externalId: l.product.external_id, quantity: l.quantity }))) : null;
  // Lojas sem link de carrinho, mas com o favorito do Hestia: o site abre levando a lista
  const favUrl =
    !cartUrl && FAVORITE_STORES.has(current.id)
      ? favoriteListUrl(current.id, current.lines[0]?.product.location, current.lines.map((l) => ({ externalId: l.product.external_id, quantity: l.quantity })))
      : null;
  async function copyFavorite() {
    try {
      await navigator.clipboard.writeText(favoriteHref());
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Supermercado" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {options.map((o) => (
          <button key={o.id} type="button" onClick={() => setStoreId(o.id)} aria-pressed={o.id === current.id}
            className={`chip min-h-11 shrink-0 ${o.id === current.id ? "border-transparent bg-accent text-accent-fg" : "bg-surface-2"}`}>
            {o.store.name} <span className="opacity-70">{o.lines.length}</span>
          </button>
        ))}
      </div>

      <div className="rounded-2xl bg-surface-2 p-4">
        <p className="text-sm text-muted">{current.lines.length} {current.lines.length === 1 ? "item" : "itens"} no {current.store.name}</p>
        <p className="headline text-3xl">{formatBRL(current.total)}</p>
        {cartUrl ? (
          <>
            <a href={cartUrl} target="_blank" rel="noopener noreferrer" className="btn-primary mt-3 w-full" data-testid="cart-link">
              <ShoppingCart className="size-4" aria-hidden /> Abrir carrinho no {current.store.name}
            </a>
            <p className="mt-2 text-xs text-muted">
              Abre o site com os itens no carrinho. Se o site pedir, entre com o seu login de lá; entrega e pagamento são feitos no site. Confira as quantidades antes de pagar.
            </p>
          </>
        ) : favUrl ? (
          <>
            <a href={favUrl} target="_blank" rel="noopener noreferrer" className="btn-primary mt-3 w-full" data-testid="favorite-link">
              <ShoppingCart className="size-4" aria-hidden /> Abrir no {current.store.name} com a lista
            </a>
            <p className="mt-2 text-xs text-muted">
              No site, entre na sua conta e toque no favorito <strong>Hestia: pôr no carrinho</strong>: ele coloca a lista inteira no carrinho de uma vez. Confira antes de pagar.
            </p>
            <details className="mt-2 rounded-xl bg-surface p-3 text-sm">
              <summary className="cursor-pointer font-medium">Como instalar o favorito (uma vez só)</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted">
                <li>Toque em <strong>Copiar código do favorito</strong>.</li>
                <li>No Safari, abra qualquer site e salve nos Favoritos (botão de compartilhar → Adicionar aos Favoritos), com o nome “Hestia: pôr no carrinho”.</li>
                <li>Abra os Favoritos, toque em <strong>Editar</strong>, escolha o favorito novo e troque o endereço pelo código copiado.</li>
                <li>Pronto: no site do {current.store.name}, já logado, abra os Favoritos e toque nele.</li>
              </ol>
              <button type="button" onClick={copyFavorite} className="btn-secondary mt-3 w-full">
                <Copy className="size-4" aria-hidden /> {copied ? "Código copiado" : "Copiar código do favorito"}
              </button>
              <p className="mt-2 text-xs text-muted">O favorito só roda no site do mercado, só adiciona os itens desta lista e não envia nada para o Hestia.</p>
            </details>
          </>
        ) : (
          <p className="mt-2 text-xs text-muted">
            O {current.store.name} não aceita receber a lista pronta. Abra cada produto, adicione no site e marque aqui o que já foi para o carrinho.
          </p>
        )}
      </div>

      <ul className="space-y-1.5" aria-label={`Itens no ${current.store.name}`}>
        {current.lines.map(({ item, product, quantity }) => {
          const done = opened.has(item.id);
          return (
            <li key={item.id} className="flex items-center gap-3 rounded-2xl bg-surface-2 px-3 py-2">
              {!cartUrl && !favUrl && (
                <button type="button" onClick={() => onMarkBought(item)} className={`btn-ghost size-11 shrink-0 px-0 ${done ? "text-foreground" : "text-muted"}`} aria-label={`Já pus ${item.name} no carrinho`}>
                  <Check className="size-4" />
                </button>
              )}
              {product.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element -- imagem da loja
                <img src={product.image_url} alt="" className="size-10 shrink-0 rounded-lg bg-white object-contain" loading="lazy" />
              ) : null}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.name} {quantity > 1 && <span className="text-muted">× {quantity}</span>}</span>
                <span className="block truncate text-xs text-muted">
                  {[productLabel(product), item.quantity != null && item.unit && quantity === 1 ? formatQty(item.quantity, item.unit) : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              {product.last_price != null && <RowPrice value={Number(product.last_price)} />}
              {!cartUrl && !favUrl && product.url && (
                <a href={product.url} target="_blank" rel="noopener noreferrer" onClick={() => setOpened((s) => new Set(s).add(item.id))}
                  className="btn-ghost size-11 shrink-0 px-0" aria-label={`Abrir ${item.name} no ${current.store.name}`}>
                  <ExternalLink className="size-4" />
                </a>
              )}
            </li>
          );
        })}
      </ul>

      {current.missing.length > 0 && (
        <div className="rounded-2xl border border-border p-3 text-sm">
          <p className="font-medium">Sem produto ligado no {current.store.name}</p>
          <p className="text-xs text-muted">Adicione no site à mão ou ligue o produto no item.</p>
          <p className="mt-1 text-muted">{current.missing.map((i) => i.name).join(", ")}</p>
        </div>
      )}
    </div>
  );
}
