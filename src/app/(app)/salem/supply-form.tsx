"use client";

import { useState } from "react";
import { todaySP } from "@/lib/dates";
import { parseDecimal } from "@/lib/format";
import { PURCHASE_CATEGORIES } from "@/lib/pets";
import type { PetPurchase, PetPurchaseCategory } from "@/lib/types";

export type SupplyDraft = Pick<PetPurchase, "category" | "item_name" | "quantity" | "unit" | "price_paid" | "store_name" | "purchased_at" | "lasts_days">;

export function SupplyForm({
  initial,
  known,
  onSave,
  onDelete,
}: {
  initial: Partial<SupplyDraft>;
  known: string[];
  onSave: (d: SupplyDraft) => Promise<void> | void;
  onDelete?: () => void;
}) {
  const [category, setCategory] = useState<PetPurchaseCategory>(initial.category ?? "racao");
  const [name, setName] = useState(initial.item_name ?? "");
  const [qty, setQty] = useState(initial.quantity != null ? String(initial.quantity).replace(".", ",") : "");
  const [unit, setUnit] = useState(initial.unit ?? "kg");
  const [price, setPrice] = useState(initial.price_paid != null ? String(initial.price_paid).replace(".", ",") : "");
  const [store, setStore] = useState(initial.store_name ?? "");
  const [date, setDate] = useState(initial.purchased_at ?? todaySP());
  const [lasts, setLasts] = useState(initial.lasts_days ? String(initial.lasts_days) : "");

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const l = Number(lasts);
        onSave({
          category,
          item_name: name.trim(),
          quantity: parseDecimal(qty),
          unit: unit.trim() || null,
          price_paid: parseDecimal(price),
          store_name: store.trim() || null,
          purchased_at: date,
          lasts_days: l >= 1 && l <= 365 ? Math.round(l) : null,
        });
      }}
    >
      <fieldset>
        <legend className="label">Categoria</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {PURCHASE_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={category === c.id}
              onClick={() => setCategory(c.id)}
              className={`chip min-h-10 ${category === c.id ? "border-transparent bg-accent text-accent-fg" : ""}`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="sname" className="label">Produto</label>
        <input id="sname" className="input" list="pet-known" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Ração Golden gatos castrados" />
        <datalist id="pet-known">{known.map((k) => <option key={k} value={k} />)}</datalist>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label htmlFor="sqty" className="label">Qtd.</label>
          <input id="sqty" className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="10" />
        </div>
        <div>
          <label htmlFor="sunit" className="label">Unidade</label>
          <input id="sunit" className="input" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </div>
        <div>
          <label htmlFor="sprice" className="label">Preço pago</label>
          <input id="sprice" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="R$" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="sdate" className="label">Data da compra</label>
          <input id="sdate" type="date" className="input" value={date} max={todaySP()} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="sstore" className="label">Loja</label>
          <input id="sstore" className="input" value={store} onChange={(e) => setStore(e.target.value)} placeholder="Petz, Cobasi…" />
        </div>
      </div>
      <div>
        <label htmlFor="slasts" className="label">Costuma durar quantos dias? (opcional)</label>
        <input id="slasts" type="number" min={1} max={365} className="input" value={lasts} onChange={(e) => setLasts(e.target.value)} />
        <p className="mt-1 text-xs text-muted">Sem isso, o app calcula pela média entre as compras.</p>
      </div>
      <div className="flex gap-2">
        {onDelete && <button type="button" onClick={onDelete} className="btn-secondary flex-1 text-danger">Apagar</button>}
        <button type="submit" className="btn-primary flex-1">Salvar</button>
      </div>
    </form>
  );
}
