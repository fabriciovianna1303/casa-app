"use client";

import { useState } from "react";
import { ShoppingCart } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatQty } from "@/lib/format";
import { guessSection } from "@/lib/grocery";
import { stepQty } from "@/lib/catalog";
import { packLabel, parseSize } from "@/lib/nfce-product";
import { isFresh, soldByKg } from "../../../../supabase/functions/_shared/prices/match";
import type { GroceryItem, GrocerySection } from "@/lib/types";
import { Stepper } from "@/components/stepper";
import { packOf, qtyText } from "./market-ui";

export type Qty = { quantity: number; unit: string | null };
const WEIGHT = /^(kg|g|l|ml)$/i;

/** Pop-up do produto: tipo, especificação, marca, peso e departamento. Serve para cadastrar e para corrigir. */
export function ProductForm({ householdId, item, sections, sectionId, inCart, start, byWeight, onSaved, onPrices }: {
  householdId: string;
  /** Nulo: produto novo. */
  item: GroceryItem | null;
  sections: GrocerySection[];
  sectionId: string | null;
  /** O que já está no carrinho; nulo = ainda não está. */
  inCart: Qty | null;
  /** Com quanto entra ao tocar em ADD. */
  start: Qty;
  /** Nomes dos produtos ligados nos mercados: vendido por quilo não tem peso de embalagem. */
  byWeight: string[];
  /** toCart: a quantidade para o carrinho; nulo = só salvar; "tirar" = estava e foi a zero. search: o que mudou pede nova busca nos mercados. */
  onSaved: (row: GroceryItem, toCart: Qty | null | "tirar", search: boolean) => void;
  onPrices: (() => void) | null;
}) {
  const usual = item && !packOf(item) && item.quantity && WEIGHT.test(item.unit ?? "") ? formatQty(item.quantity, item.unit) : "";
  const startPack = item ? packLabel(packOf(item)) || usual : "";
  const [name, setName] = useState(item?.name ?? "");
  const [variety, setVariety] = useState(item?.variety ?? "");
  const [brand, setBrand] = useState(item?.preferred_brand ?? "");
  const [pack, setPack] = useState(startPack);
  const [section, setSection] = useState<string | null>(item ? (item.section_id ?? "") : sectionId);
  const [trusted, setTrusted] = useState(item?.brand_trusted !== false);
  const [amount, setAmount] = useState<Qty>(inCart ?? { ...start, quantity: 0 });
  // Estava no carrinho e foi a zero: sai dele
  const leaving = !!inCart && amount.quantity <= 0;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Sem escolha, o departamento segue o nome digitado
  const chosen = section ?? guessSection(name, sections) ?? "";

  async function save(toCart: boolean) {
    if (busy) return;
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) return setError("Escreva o tipo de produto para continuar.");
    const packChanged = pack.trim() !== startPack;
    const size = pack.trim() ? parseSize(pack) : null;
    if (packChanged && pack.trim() && !size) return setError("Escreva o peso com a medida, como 500 g, 1 L ou 12 un.");
    const patch: Partial<GroceryItem> = { name: clean, variety: variety.trim() || null, preferred_brand: brand.trim() || null, section_id: chosen || null, brand_trusted: trusted };
    let cart = amount.quantity > 0 ? amount : start;
    if (packChanged) {
      const loose = isFresh(clean) || byWeight.some(soldByKg);
      if (size && loose && size.unit !== "un") {
        // Hortifrúti e granel: o peso é quanto a casa compra, não uma embalagem
        const big = size.qty >= 1000;
        Object.assign(patch, { pack_qty: null, pack_unit: null, quantity: big ? size.qty / 1000 : size.qty, unit: size.unit === "g" ? (big ? "kg" : "g") : big ? "L" : "ml" });
        cart = { quantity: patch.quantity!, unit: patch.unit! };
      } else {
        Object.assign(patch, { pack_qty: size?.qty ?? null, pack_unit: size?.unit ?? null });
        // O peso passa a ser da embalagem; a quantidade vira contagem
        if (WEIGHT.test(amount.unit ?? "")) {
          Object.assign(patch, { quantity: null, unit: null });
          cart = { quantity: 1, unit: null };
        }
      }
    }
    setBusy(true);
    setError("");
    const table = createClient().from("grocery_items");
    const { data, error: e } = item
      ? await table.update(patch).eq("id", item.id).select().single()
      : await table.insert({ household_id: householdId, on_list: false, ...patch }).select().single();
    setBusy(false);
    if (e) return setError(e.code === "23505" ? "Já existe um produto com esse nome. Dê mais detalhe no tipo, como Arroz integral." : ptError(e));
    const search = !item || packChanged || item.name !== clean || (item.variety ?? null) !== patch.variety || (item.preferred_brand ?? null) !== patch.preferred_brand || (item.brand_trusted !== false) !== trusted;
    onSaved(data as GroceryItem, toCart ? (leaving ? "tirar" : cart) : null, search);
  }

  const step = (dir: 1 | -1) => setAmount((a) => (a.quantity > 0 ? { ...a, quantity: stepQty(a.quantity, a.unit, dir) } : start));

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(true); }} data-testid="product-form">
      <div>
        <label htmlFor="pf-nome" className="label">Tipo de produto</label>
        <input id="pf-nome" className="input" value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pf-esp" className="label">Especificação</label>
          <input id="pf-esp" className="input" value={variety} maxLength={40} autoComplete="off" onChange={(e) => setVariety(e.target.value)} />
        </div>
        <div>
          <label htmlFor="pf-marca" className="label">Marca</label>
          <input id="pf-marca" className="input" value={brand} maxLength={60} autoComplete="off" onChange={(e) => setBrand(e.target.value)} />
        </div>
        <div>
          <label htmlFor="pf-peso" className="label">Peso da embalagem</label>
          <input id="pf-peso" className="input" value={pack} maxLength={20} autoComplete="off" onChange={(e) => setPack(e.target.value)} />
        </div>
        <div>
          <label htmlFor="pf-dep" className="label">Departamento</label>
          <select id="pf-dep" className="input" value={chosen} onChange={(e) => setSection(e.target.value)}>
            <option value="">Sem departamento</option>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" className="size-5.5 shrink-0 accent-[var(--foreground)]" checked={trusted} onChange={(e) => setTrusted(e.target.checked)} />
        <span className="font-medium">
          Confio nesta marca
          <span className="block text-sm font-normal text-muted">O Hestia procura ela primeiro em todos os mercados.</span>
        </span>
      </label>
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">Quantidade</span>
        <Stepper name="quantidade" value={amount.quantity} text={qtyText(amount.quantity, amount.unit)} add="Escolher a quantidade" onStep={step} />
      </div>
      {onPrices && <button type="button" onClick={onPrices} className="btn-ghost w-full">Ver preços e histórico</button>}
      {error && <p role="alert" className="alert-error">{error}</p>}
      <div className="sheet-actions flex-wrap">
        <button type="submit" disabled={busy} className="btn-primary min-h-12 flex-[1_1_12rem]"><ShoppingCart className="size-4" aria-hidden /> {busy ? "Salvando…" : leaving ? "Tirar do carrinho" : "Pôr no carrinho"}</button>
        <button type="button" disabled={busy} onClick={() => save(false)} className="btn-secondary min-h-12 flex-[1_1_7rem]">{item ? "Salvar" : "Só cadastrar"}</button>
      </div>
    </form>
  );
}
