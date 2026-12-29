"use client";

import { stepQty } from "@/lib/catalog";
import { formatQty } from "@/lib/format";
import { packLabel } from "@/lib/nfce-product";
import type { Status } from "@/lib/market-pages";
import type { GroceryItem } from "@/lib/types";
import { Stepper } from "@/components/stepper";

export const STATUS_BORDER: Record<Status, string> = { ok: "border-ok", similar: "border-similar", out: "border-out" };
export const STATUS_DOT: Record<Status, string> = { ok: "bg-ok", similar: "bg-similar", out: "bg-out" };

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Quantidade para o Stepper: "un" não precisa aparecer. */
export const qtyText = (quantity: number, unit: string | null) => formatQty(quantity, unit === "un" ? null : unit);
export const packOf = (i: { pack_qty?: GroceryItem["pack_qty"]; pack_unit?: GroceryItem["pack_unit"] }) => (i.pack_qty && i.pack_unit ? { qty: Number(i.pack_qty), unit: i.pack_unit } : null);

/** Especificação, marca e peso, nesta ordem. */
export const describe = (i: GroceryItem) => [i.variety, i.preferred_brand, packLabel(packOf(i))].filter(Boolean).join(", ");

export function Photo({ url, name, faded = false }: { url: string | null | undefined; name: string; faded?: boolean }) {
  return (
    <span className={`flex size-13 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-white text-lg font-medium text-[#141414] ${faded ? "opacity-50" : ""}`} aria-hidden>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagem da loja
        <img src={url} alt="" className="size-full object-contain" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

export function Pills<T extends string>({ label, options, value, onChange, soft = false }: { label: string; options: { id: T; name: string }[]; value: T; onChange: (id: T) => void; soft?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={o.id === value} className={`pill ${soft ? "pill-soft" : ""} ${o.id === value ? "pill-on" : ""}`}>{o.name}</button>
      ))}
    </div>
  );
}

/** Quantidade de um item da lista; no último passo o menos vira lixeira e tira o item. */
export function ListStepper({ name, quantity, unit, onStep }: { name: string; quantity: number | null; unit: string | null; onStep: (next: number) => void }) {
  const now = quantity ?? 1;
  return <Stepper name={name} value={now} text={qtyText(now, unit)} trash={stepQty(now, unit, -1) <= 0 ? `Tirar ${name} da lista` : undefined} onStep={(dir) => onStep(stepQty(now, unit, dir))} />;
}
