"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, formatDate, parseDecimal } from "@/lib/format";
import { isTempId } from "@/lib/offline-list";
import type { GroceryItem, GrocerySection } from "@/lib/types";
import { PricePanel, type LastPurchase } from "./price-panel";

export function ItemEditor({
  item,
  sections,
  onSave,
  onRemove,
}: {
  item: GroceryItem;
  sections: GrocerySection[];
  onSave: (patch: Partial<GroceryItem>) => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [brand, setBrand] = useState(item.preferred_brand ?? "");
  const [variety, setVariety] = useState(item.variety ?? "");
  const [quantity, setQuantity] = useState(item.quantity?.toString().replace(".", ",") ?? "");
  const [unit, setUnit] = useState(item.unit ?? "");
  const [note, setNote] = useState(item.note ?? "");
  const [section, setSection] = useState(item.section_id ?? "");
  const [staple, setStaple] = useState(item.is_staple);
  const [last, setLast] = useState<LastPurchase | null>(null);

  useEffect(() => {
    createClient()
      .from("purchases")
      .select("price_paid, store_name, purchased_at, quantity, unit, pack_qty, pack_unit")
      .eq("item_id", item.id)
      .order("purchased_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setLast(data as LastPurchase | null));
  }, [item.id]);

  return (
    <div className="space-y-4">
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const patch: Partial<GroceryItem> = {
          name: name.trim(),
          preferred_brand: brand.trim() || null,
          variety: variety.trim() || null,
          quantity: parseDecimal(quantity),
          unit: unit.trim() || null,
          note: note.trim() || null,
          section_id: section || null,
          is_staple: staple,
        };
        // Mudou o que se procura: a escolha automática nas lojas roda de novo na próxima vez que a lista abrir
        const searchChanged =
          patch.name !== item.name ||
          patch.preferred_brand !== (item.preferred_brand ?? null) ||
          patch.variety !== (item.variety ?? null) ||
          patch.quantity !== (item.quantity ?? null) ||
          patch.unit !== (item.unit ?? null);
        if (searchChanged && item.auto_price) patch.auto_checked_at = null;
        onSave(patch);
        // Busca de novo nas lojas já com os dados novos (espera a gravação chegar ao banco); o preço aparece sozinho
        if (searchChanged && item.auto_price && !isTempId(item.id) && navigator.onLine) {
          setTimeout(() => {
            createClient()
              .functions.invoke("precos", { body: { action: "auto", householdId: item.household_id, itemId: item.id, force: true } })
              .catch(() => {});
          }, 2500);
        }
      }}
    >
      <div>
        <label htmlFor="iname" className="label">Nome</label>
        <input id="iname" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Arroz" required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="ibrand" className="label">Marca</label>
          <input id="ibrand" className="input" value={brand} maxLength={60} onChange={(e) => setBrand(e.target.value)} placeholder="Ex.: Camil" autoComplete="off" />
        </div>
        <div>
          <label htmlFor="ivar" className="label">Tipo</label>
          <input id="ivar" className="input" value={variety} maxLength={40} onChange={(e) => setVariety(e.target.value)} placeholder="Ex.: parboilizado" autoComplete="off" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="iq" className="label">Quantidade</label>
          <input id="iq" className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </div>
        <div>
          <label htmlFor="iu" className="label">Unidade</label>
          <input id="iu" className="input" list="units" placeholder="un, kg, L…" value={unit} onChange={(e) => setUnit(e.target.value)} />
          <datalist id="units">
            {["un", "kg", "g", "L", "ml", "pct", "cx", "dz", "lata", "maço", "bandeja"].map((u) => <option key={u} value={u} />)}
          </datalist>
        </div>
        <p className="col-span-2 -mt-1 text-xs text-muted">
          Marca, tipo e tamanho são a sua referência: o app procura esse produto primeiro e, onde não houver, mostra um similar. Ao ler um cupom, vale o que você comprou.
        </p>
      </div>
      <div>
        <label htmlFor="is" className="label">Setor</label>
        <select id="is" className="input" value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">Sem setor</option>
          {sections.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name}</option>)}
        </select>
        <p className="mt-1 text-xs text-muted">Da próxima vez, este item já cai neste setor.</p>
      </div>
      <div>
        <label htmlFor="in" className="label">Observação</label>
        <input id="in" className="input" placeholder="Ex.: marca X, sem lactose" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={staple} onChange={(e) => setStaple(e.target.checked)} />
        Item fixo (a casa sempre compra)
      </label>
      {last && (
        <p className="rounded-xl bg-surface-2 p-3 text-sm">
          Último preço pago: <strong>{formatBRL(Number(last.price_paid))}</strong>
          {last.store_name && ` no ${last.store_name}`} em {formatDate(last.purchased_at + "T12:00:00")}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={onRemove} className="btn-secondary flex-1 text-danger">Tirar da lista</button>
        <button type="submit" className="btn-primary flex-1">Salvar</button>
      </div>
    </form>
    {/* Remonta quando o vínculo automático liga o monitoramento com o painel aberto */}
    {!isTempId(item.id) && <PricePanel key={item.id} item={item} last={last} />}
    </div>
  );
}
