"use client";

import { ExternalLink, Repeat } from "lucide-react";
import { formatBRL } from "@/lib/format";
import { statusOf } from "@/lib/market-pages";
import { packLabel } from "@/lib/nfce-product";
import { checkedText, parsePack, unitPrice, type Pack } from "@/lib/prices";
import type { GroceryItem, StoreProduct } from "@/lib/types";
import { Sheet } from "@/components/sheet";
import { hasBrand } from "../../../../supabase/functions/_shared/prices/lineup";
import { packOf, STATUS_BORDER } from "./market-ui";

export type Shown = { item: GroceryItem; product: StoreProduct };

const samePack = (a: Pack, b: Pack) => a.unit === b.unit && Math.abs(a.qty - b.qty) < 0.001;

/** O produto como o mercado anuncia, ao lado do cadastro da casa, para conferir marca e peso. */
export function ProductDetail({ shown, storeName, action, onChange, onClose }: { shown: Shown | null; storeName: (id: string) => string; action?: { label: string; run: () => void } | null; /** Trocar por outra opção do mesmo mercado. */ onChange?: () => void; onClose: () => void }) {
  return (
    <Sheet open={!!shown} title={shown ? `No ${storeName(shown.product.store_id)}` : "Produto"} onClose={onClose}>
      {shown && <Detail {...shown} store={storeName(shown.product.store_id)} action={action} onChange={onChange} />}
    </Sheet>
  );
}

function Detail({ item, product, store, action, onChange }: Shown & { store: string; action?: { label: string; run: () => void } | null; onChange?: () => void }) {
  const status = statusOf({ product });
  const mine = packOf(item);
  const theirs = packOf(product) ?? parsePack(product.name);
  const price = product.last_price == null ? null : Number(product.last_price);
  const unit = unitPrice(price, theirs);
  const was = product.last_list_price != null && price != null && Number(product.last_list_price) > price + 0.004 ? Number(product.last_list_price) : null;
  const rows = [
    { name: "Produto", mine: [item.name, item.variety].filter(Boolean).join(", "), theirs: product.name, differs: false },
    { name: "Marca", mine: item.preferred_brand, theirs: product.brand, differs: !!item.preferred_brand && !!product.brand && !hasBrand(product, { product: item.name, brand: item.preferred_brand }) },
    { name: "Peso", mine: packLabel(mine), theirs: packLabel(theirs), differs: !!mine && !!theirs && !samePack(mine, theirs) },
  ];
  return (
    <div className="space-y-4" data-testid="product-detail">
      <div className="flex items-center gap-4">
        {product.image_url && (
          <span className="flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-[20px] bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- imagem da loja */}
            <img src={product.image_url} alt={product.name} className="size-full object-contain" onError={(e) => (e.currentTarget.style.display = "none")} />
          </span>
        )}
        <div className="min-w-0 space-y-2">
          <p className="text-lg leading-snug font-medium break-words">{product.name}</p>
          <p className={`inline-block rounded-full border-2 px-3 py-0.5 text-sm font-medium ${STATUS_BORDER[status]}`}>
            {status === "similar" ? "Similar ao seu cadastro" : product.is_similar ? "Similar aceito por vocês" : "Igual ao seu cadastro"}
          </p>
        </div>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
        <span className="headline text-4xl tabular-nums">{price == null ? "Sem preço" : formatBRL(price)}</span>
        {unit && <span className="tabular-nums text-muted">{formatBRL(unit.value)} por {unit.per}</span>}
        {was != null && <span className="tabular-nums text-muted">Antes {formatBRL(was)}</span>}
      </p>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="text-sm text-muted">
            <td className="py-1.5 pr-2" />
            <th scope="col" className="px-2 py-1.5 font-normal">Seu cadastro</th>
            <th scope="col" className="px-2 py-1.5 font-normal">No mercado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-border align-top">
              <th scope="row" className="py-2.5 pr-2 text-sm font-normal text-muted">{r.name}</th>
              <td className="px-2 py-2.5 break-words">{r.mine || <span className="text-muted">Não informado</span>}</td>
              <td className="px-2 py-2.5 font-medium break-words">
                {r.theirs || <span className="font-normal text-muted">Não informado</span>}
                {r.differs && <span className="mt-1 block w-fit rounded-full border-2 border-similar px-2 text-[13px]">Diferente</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {(action || onChange || product.url) && (
        <div className="flex flex-wrap gap-2">
          {action && <button type="button" onClick={action.run} className="btn-primary min-h-12 flex-[1_1_11rem]">{action.label}</button>}
          {onChange && <button type="button" onClick={onChange} className="btn-secondary min-h-12 flex-[1_1_10rem]"><Repeat className="size-4" aria-hidden /> Trocar produto</button>}
          {product.url && (
            <a href={product.url} target="_blank" rel="noopener noreferrer" className="btn-secondary min-h-12 flex-[1_1_10rem]" aria-label={`Ver no site do ${store}`}>
              <ExternalLink className="size-4" aria-hidden /> Ver no site
            </a>
          )}
        </div>
      )}
      {product.last_checked_at && <p className="text-sm text-muted">Dados do anúncio, consultados {checkedText(product.last_checked_at)}.</p>}
    </div>
  );
}
