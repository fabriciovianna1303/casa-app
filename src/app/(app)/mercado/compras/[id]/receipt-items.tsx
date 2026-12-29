"use client";

import { useState } from "react";
import { ExternalLink, ListPlus, Pencil } from "lucide-react";
import { formatBRL, formatQty } from "@/lib/format";
import { packLabel } from "@/lib/nfce-product";
import { MatchTag } from "@/components/match-tag";
import { changeLabel, isSimilar, quoteDifferences, type ItemComparison } from "@/lib/receipt-compare";
import type { ItemDetails } from "@/lib/receipt-save";
import { parseSize } from "@/lib/nfce-product";
import type { GroceryList } from "@/lib/types";

const MISSING: Record<NonNullable<ItemComparison["missing"]>, string> = {
  brand_size: "Falta a marca e o tamanho para comparar.",
  brand: "Falta a marca para comparar.",
  size: "Falta o tamanho (peso ou volume) para comparar.",
};

/** Um item da compra: o que foi pago, o preço de hoje (com a base usada) e as ações. */
export function ReceiptItem({
  c,
  storeName,
  busy,
  onSave,
  onAddToList,
}: {
  c: ItemComparison;
  storeName: (id: string) => string;
  busy: boolean;
  onSave: (d: ItemDetails) => Promise<void>;
  onAddToList: () => void;
}) {
  const p = c.purchase;
  const [open, setOpen] = useState(false);
  const pack = p.pack_qty && p.pack_unit ? { qty: p.pack_qty, unit: p.pack_unit } : null;
  const detail = [p.brand, p.variety, c.byWeight ? "a granel" : packLabel(pack) || null].filter(Boolean).join(" · ");
  const per = c.byWeight ? "/kg" : "";
  const best = c.cheapest;
  const tone = c.change == null ? "bg-surface-2" : c.change > 0.005 ? "bg-peach" : c.change < -0.005 ? "bg-sage" : "bg-surface-2";

  return (
    <li className="space-y-1.5 py-3" data-testid="receipt-item">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium break-words">{p.item_name}</p>
          <p className="text-xs text-muted">{c.fee ? "Não entra no comparativo" : detail || (c.missing ? "" : "Sem marca e tamanho")}</p>
          {p.receipt_name && <p className="text-xs break-words text-muted">Na nota: {p.receipt_name}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-medium">{formatBRL(c.paidTotal)}</p>
          <p className={`text-xs text-muted ${!c.byWeight && c.qty === 1 ? "sr-only" : ""}`}>
            {c.byWeight ? `${formatQty(c.qty, "kg")} × ` : c.qty !== 1 ? `${formatQty(c.qty, null)} × ` : ""}
            {formatBRL(p.price_paid)}
            {per}
          </p>
        </div>
      </div>

      {best ? (
        <div className="space-y-0.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className={`rounded-full px-2 py-0.5 font-medium ${tone}`}>
              Hoje {formatBRL(best.price!)}
              {per} · {changeLabel(c.change)}
            </span>
            <span className="text-muted">
              no {storeName(best.store_id)}
              {best.on_sale ? " (oferta)" : ""}
            </span>
            <MatchTag similar={isSimilar(best)} />
            {c.sameStore && c.sameStore.store_id !== best.store_id && (
              <span className="text-muted">
                · {storeName(c.sameStore.store_id)}: {formatBRL(c.sameStore.price!)}
                {per}
              </span>
            )}
            {best.url && (
              <a href={best.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted underline" aria-label={`Ver ${p.item_name} no site do ${storeName(best.store_id)}`}>
                <ExternalLink className="size-3" aria-hidden /> site
              </a>
            )}
          </div>
          {(best.note || best.name) && (
            <p className="text-muted">
              {best.basis === "estimated" ? "Estimado: " : ""}
              {best.note ? `${best.note} (${best.name})` : best.name}
            </p>
          )}
          {isSimilar(best) && <p>O que muda: {quoteDifferences(best).join("; ")}</p>}
        </div>
      ) : c.fee ? null : c.missing ? (
        <p className="text-xs text-muted">{MISSING[c.missing]} Toque em Editar.</p>
      ) : c.checked ? (
        <p className="text-xs text-muted">Não achei hoje este produto, nem um parecido da mesma marca, nas suas lojas.</p>
      ) : null}

      {!c.fee && (
        <div className="flex gap-1">
          <button type="button" className="btn-ghost min-h-9 gap-1 px-2 text-xs" aria-expanded={open} onClick={() => setOpen(!open)} aria-label={`Editar marca, tipo e tamanho de ${p.item_name}`}>
            <Pencil className="size-3.5" aria-hidden /> {open ? "Fechar" : "Editar"}
          </button>
          <button type="button" className="btn-ghost min-h-9 gap-1 px-2 text-xs" onClick={onAddToList} aria-label={`Pôr ${p.item_name} numa lista`}>
            <ListPlus className="size-3.5" aria-hidden /> Pôr na lista
          </button>
        </div>
      )}
      {open && (
        <DetailsForm
          initial={{ brand: p.brand ?? "", variety: p.variety ?? "", size: packLabel(pack) }}
          byWeight={c.byWeight}
          busy={busy}
          onSave={async (d) => {
            await onSave(d);
            setOpen(false);
          }}
        />
      )}
    </li>
  );
}

function DetailsForm({
  initial,
  byWeight,
  busy,
  onSave,
}: {
  initial: { brand: string; variety: string; size: string };
  byWeight: boolean;
  busy: boolean;
  onSave: (d: ItemDetails) => Promise<void>;
}) {
  const [f, setF] = useState(initial);
  return (
    <form
      className="grid grid-cols-2 gap-2 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ brand: f.brand, variety: f.variety, pack: byWeight ? null : parseSize(f.size) });
      }}
    >
      <label className="text-xs">
        <span className="label">Marca</span>
        <input className="input" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} maxLength={60} placeholder="Ex.: Perdigão" />
      </label>
      <label className="text-xs">
        <span className="label">Tipo</span>
        <input className="input" value={f.variety} onChange={(e) => setF({ ...f, variety: e.target.value })} maxLength={40} placeholder="Ex.: hot dog" />
      </label>
      {!byWeight && (
        <label className="col-span-2 text-xs">
          <span className="label">Tamanho da embalagem</span>
          <input className="input" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} maxLength={20} placeholder="Ex.: 500 g, 1 L, 12 un" />
        </label>
      )}
      <button className="btn-primary col-span-2" disabled={busy}>
        {busy ? "Salvando…" : "Salvar e comparar de novo"}
      </button>
    </form>
  );
}

/** Escolher em qual lista de compras pôr o item (ou todos). */
export function ListPicker({
  lists,
  what,
  busy,
  onPick,
  onClose,
}: {
  lists: GroceryList[];
  what: string;
  busy: boolean;
  onPick: (listId: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-4 md:items-center" role="dialog" aria-modal="true" aria-labelledby="list-picker-title" onClick={onClose}>
      <div className="card w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
        <h2 id="list-picker-title" className="text-lg font-medium tracking-[-0.02em]">
          Pôr {what} em qual lista?
        </h2>
        {lists.length === 0 ? (
          <p className="text-sm text-muted">Você ainda não tem listas. Crie uma em Mercado &gt; Listas.</p>
        ) : (
          <ul className="space-y-2">
            {lists.map((l) => (
              <li key={l.id}>
                <button className="btn-secondary w-full justify-start" disabled={busy} onClick={() => onPick(l.id)}>
                  {l.name}
                  {l.is_default ? " (principal)" : ""}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="btn-ghost w-full" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
