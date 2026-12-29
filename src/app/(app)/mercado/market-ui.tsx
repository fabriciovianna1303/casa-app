"use client";

import { packLabel } from "@/lib/nfce-product";
import type { Status } from "@/lib/market-pages";
import type { GroceryItem } from "@/lib/types";

export const STATUS_BORDER: Record<Status, string> = { ok: "border-ok", similar: "border-similar", out: "border-out" };

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const packOf = (i: Pick<GroceryItem, "pack_qty" | "pack_unit">) => (i.pack_qty && i.pack_unit ? { qty: Number(i.pack_qty), unit: i.pack_unit } : null);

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
