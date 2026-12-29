"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ShoppingCart, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL } from "@/lib/format";
import { startQty, stepQty } from "@/lib/catalog";
import { isLive } from "@/lib/market-pages";
import { differsText, marketOptions, optionQueries, type MarketOption, type Prefs } from "@/lib/market-options";
import { packLabel } from "@/lib/nfce-product";
import { unitPrice } from "@/lib/prices";
import { cartLines } from "@/lib/store-cart";
import type { GroceryItem, PriceCandidate, StoreProduct } from "@/lib/types";
import { Stepper } from "@/components/stepper";
import { count, packOf, Photo, qtyText } from "./market-ui";
import { callPrices, chooseProduct } from "./price-panel";
import type { Qty } from "./product-form";
import type { MarketStore } from "./use-market";

/** Tempo sem digitar antes de procurar no site. */
const TYPING_MS = 600;
/** Com tantas opções, não precisa procurar de novo sem a especificação. */
const ENOUGH = 8;

const fromLinked = (p: StoreProduct): PriceCandidate => ({
  externalId: p.external_id, name: p.name, brand: p.brand, url: p.url, imageUrl: p.image_url, onSale: false,
  price: p.last_price == null ? null : Number(p.last_price), listPrice: p.last_list_price == null ? null : Number(p.last_list_price),
  available: p.last_available !== false, pack: packOf(p),
});

/** Escolher, entre o que o mercado tem, o produto do item. O produto vem primeiro; marca, tipo e peso são preferências que a pessoa liga e desliga. */
export function ProductPicker({ item, stores, storeId: firstStore, products, cart, onEdit, onDone }: {
  item: GroceryItem;
  stores: MarketStore[];
  storeId: string;
  /** Os produtos já ligados ao item, em todos os mercados. */
  products: StoreProduct[];
  /** Na página Produtos: o que está no carrinho (nulo = ainda não está). Sem isso, só escolhe o produto. */
  cart?: { now: Qty | null };
  onEdit?: () => void;
  /** search: o nome mudou e os outros mercados precisam de nova busca. */
  onDone: (row: GroceryItem, toCart: Qty | null | "tirar", search: boolean) => void;
}) {
  const linkedAt = (id: string) => {
    const here = products.filter((p) => p.store_id === id && isLive(p));
    const p = here.find((x) => !x.auto) ?? here[0];
    return p ? fromLinked(p) : null;
  };
  const [storeId, setStoreId] = useState(firstStore);
  const store = stores.find((s) => s.id === storeId);
  const [name, setName] = useState(item.name);
  const mine: Prefs = useMemo(() => ({ variety: item.variety?.trim() || null, brand: item.preferred_brand?.trim() || null, pack: packOf(item) }), [item]);
  const [off, setOff] = useState<(keyof Prefs)[]>([]);
  const on: Prefs = useMemo(() => ({ variety: off.includes("variety") ? null : mine.variety, brand: off.includes("brand") ? null : mine.brand, pack: off.includes("pack") ? null : mine.pack }), [mine, off]);
  const [found, setFound] = useState<Record<string, PriceCandidate[]>>({});
  const [picked, setPicked] = useState<PriceCandidate | null>(() => linkedAt(firstStore));
  const [touched, setTouched] = useState(false);
  const [showOut, setShowOut] = useState(false);
  const [showOther, setShowOther] = useState(false);
  const [amount, setAmount] = useState<Qty>(cart?.now ?? { ...startQty(item), quantity: 0 });
  const [error, setError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [taken, setTaken] = useState<{ toCart: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const clean = name.trim().replace(/\s+/g, " ");
  const queries = useMemo(() => (clean.length < 2 ? [] : optionQueries(clean, on)), [clean, on]);
  const wanted = JSON.stringify([storeId, queries]);
  const [answered, setAnswered] = useState("");
  const searching = queries.length > 0 && answered !== wanted;
  // Respostas já vistas nesta tela: voltar um nome não consulta o site de novo
  const seen = useRef(new Map<string, PriceCandidate[]>());
  const typed = useRef(false);

  useEffect(() => {
    if (!queries.length) return;
    let stop = false;
    const timer = setTimeout(async () => {
      let failure = "";
      let got: PriceCandidate[] = [];
      let ok = false;
      setSearchError("");
      for (const [i, query] of queries.entries()) {
        const so = marketOptions(got, clean, on, on);
        const nameOnly = !!on.variety && i === queries.length - 1;
        // A marca já apareceu à venda, ou já há opções de sobra: poupa uma consulta ao site
        if (i > 0 && (nameOnly ? so.live.length >= ENOUGH : so.brand === "ok")) continue;
        const key = `${storeId}|${query}`;
        try {
          const list = seen.current.get(key) ?? ((await callPrices({ action: "search", householdId: item.household_id, storeId, query })).results as PriceCandidate[]);
          seen.current.set(key, list);
          got = [...got, ...list];
          ok = true;
        } catch (e) {
          failure = (e as Error).message;
        }
        if (stop) return;
        const all = got;
        setFound((f) => ({ ...f, [storeId]: [...(f[storeId] ?? []), ...all] }));
      }
      if (!ok) setSearchError(failure);
      setAnswered(wanted);
    }, typed.current ? TYPING_MS : 0);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [queries, storeId, wanted, clean, on, item.household_id]);

  const linked = linkedAt(storeId);
  // O que veio agora do site vale mais que o preço guardado
  const options = marketOptions([...(linked ? [linked] : []), ...(found[storeId] ?? [])], clean, mine, on);
  const isPicked = (o: MarketOption) => o.c.externalId === picked?.externalId;
  // A escolha continua valendo quando o nome digitado muda; só cai se o site disser que acabou
  const chosen = !picked || options.out.some(isPicked) ? null : ([...options.live, ...options.other].find(isPicked) ?? marketOptions([picked], picked.name, mine, on).live[0] ?? null);
  const similar = !!chosen?.differs.length;
  const renamed = clean !== item.name;
  const leaving = !!cart?.now && amount.quantity <= 0;
  const storeName = store?.name ?? "mercado";
  const each = chosen && unitPrice(chosen.c.price, chosen.pack);
  const priced = (c: PriceCandidate) => ({ id: "escolha", item_id: item.id, store_id: storeId, name: c.name, brand: c.brand, last_price: c.price, last_available: true, pack_qty: c.pack?.qty ?? null, pack_unit: c.pack?.unit ?? null }) as StoreProduct;
  const pay = chosen && amount.quantity > 0 ? cartLines([{ ...item, ...amount }], () => [priced(chosen.c)])[0].offers.get(storeId)?.pay : chosen?.c.price;

  function changeStore(id: string) {
    setStoreId(id);
    setPicked(linkedAt(id));
    setTouched(false);
    setError("");
    typed.current = false;
  }
  function pick(c: PriceCandidate) {
    setPicked(c);
    setTouched(true);
    setError("");
  }

  async function save(toCart: boolean, keepName = false) {
    if (busy) return;
    const rename = renamed && !keepName;
    setTaken(null);
    setError("");
    if (rename && !clean) return setError("Escreva o nome do produto para continuar.");
    if (!chosen && !(toCart && leaving) && (toCart ? options.live.length > 0 : !rename)) return setError("Escolha uma opção primeiro.");
    setBusy(true);
    let row = item;
    if (rename) {
      const { data, error: e } = await createClient().from("grocery_items").update({ name: clean, price_query: null }).eq("id", item.id).select().single();
      if (e) {
        setBusy(false);
        if (e.code === "23505") return setTaken({ toCart });
        return setError(ptError(e));
      }
      row = data as GroceryItem;
    }
    if (chosen && (touched || rename || !toCart)) {
      const e = await chooseProduct(row, storeId, store?.location ?? null, chosen.c, similar);
      if (e) {
        setBusy(false);
        return setError(ptError(e));
      }
    }
    setBusy(false);
    onDone(row, toCart ? (leaving ? "tirar" : amount.quantity > 0 ? amount : startQty(item)) : null, rename);
  }

  const chips: { key: keyof Prefs; text: string }[] = [
    ...(mine.variety ? [{ key: "variety" as const, text: mine.variety }] : []),
    ...(mine.brand ? [{ key: "brand" as const, text: mine.brand }] : []),
    ...(mine.pack ? [{ key: "pack" as const, text: packLabel(mine.pack) }] : []),
  ];
  const list = (label: string, of: MarketOption[], disabled = false) => (
    <ul className="space-y-1.5" aria-label={label}>
      {of.map((o) => <OptionRow key={o.c.externalId} o={o} on={picked?.externalId === o.c.externalId} disabled={disabled} onPick={() => pick(o.c)} />)}
    </ul>
  );

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); }} data-testid="product-picker">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pp-nome" className="label">Produto</label>
          <input id="pp-nome" className="input" value={name} maxLength={60} autoComplete="off" enterKeyHint="search" onChange={(e) => { typed.current = true; setName(e.target.value); setTaken(null); setError(""); }} />
        </div>
        <div>
          <label htmlFor="pp-loja" className="label">Supermercado</label>
          <select id="pp-loja" className="input" value={storeId} onChange={(e) => changeStore(e.target.value)}>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      {chips.length > 0 && (
        <div role="group" aria-label="Sua preferência" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted" aria-hidden>Sua preferência</span>
          {chips.map((c) => {
            const isOn = !off.includes(c.key);
            return (
              <button key={c.key} type="button" aria-pressed={isOn} aria-label={isOn ? `Tirar ${c.text} da busca` : `Preferir ${c.text}`} onClick={() => { typed.current = false; setOff(isOn ? [...off, c.key] : off.filter((k) => k !== c.key)); }} className={`pill pill-soft ${isOn ? "pill-on" : ""}`}>
                {c.text}{isOn && <X className="size-3.5" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}

      {on.brand && !searching && !searchError && options.brand !== "ok" && options.live.length > 0 && (
        <p role="status" className="rounded-2xl border-2 border-similar px-3.5 py-2.5 text-sm" data-testid="brand-missing">
          {options.brand === "out" ? `${on.brand} está sem estoque no ${storeName}.` : `Não achei ${on.brand} no ${storeName}.`} Estas são de outras marcas{on.pack ? ", com o peso mais parecido primeiro" : ""}.
        </p>
      )}

      <section className="space-y-2" aria-label={`Opções no ${storeName}`} aria-busy={searching}>
        <h3 className="font-medium" role="status">
          {options.live.length ? `${count(options.live.length, "opção", "opções")} no ${storeName}${searching ? ", procurando mais" : ""}` : searching ? `Procurando no ${storeName}` : clean.length < 2 ? "Escreva o nome do produto" : `Nenhuma opção no ${storeName}`}
        </h3>
        {searching && !options.live.length && <div className="h-17 animate-pulse rounded-[18px] bg-field" />}
        {list(`Opções no ${storeName}`, options.live)}
        {!searching && searchError && <p role="alert" className="alert-error">{searchError}</p>}
        {!searching && !searchError && !options.live.length && clean.length >= 2 && <p className="text-sm text-muted">Nada à venda com esse nome. Tente uma palavra só, como {clean.split(" ")[0]}, ou outro supermercado.</p>}
        {options.other.length > 0 && <More open={showOther} onToggle={() => setShowOther(!showOther)} text={`Outros produtos com esse nome (${options.other.length})`}>{list("Outros produtos com esse nome", options.other)}</More>}
        {options.out.length > 0 && <More open={showOut} onToggle={() => setShowOut(!showOut)} text={`Sem estoque agora (${options.out.length})`}>{list("Sem estoque agora", options.out, true)}</More>}
      </section>

      {onEdit && <button type="button" onClick={onEdit} className="min-h-11 text-sm font-medium underline">Editar marca, peso e departamento</button>}

      <div className="sheet-actions flex-col gap-3 border-t border-border">
        {error && <p role="alert" className="alert-error">{error}</p>}
        {taken && (
          <div role="alert" className="alert-error space-y-2">
            <p>Já existe um produto chamado {clean}. Você pode guardar esta opção e manter o nome {item.name}.</p>
            <button type="button" onClick={() => save(taken.toCart, true)} className="btn-secondary min-h-11 px-4 text-sm">Manter {item.name}</button>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0" data-testid="picked">
            <span className="block text-sm break-words text-muted">
              {chosen ? [similar && "Similar", chosen.c.brand, packLabel(chosen.pack), each && `${formatBRL(each.value)}/${each.per}`].filter(Boolean).join(", ") : "Nenhuma opção escolhida"}
            </span>
            {pay != null && <span className="block text-xl font-medium tabular-nums">{formatBRL(pay)}</span>}
          </p>
          {cart && <Stepper name="quantidade" value={amount.quantity} text={qtyText(amount.quantity, amount.unit)} add="Escolher a quantidade" onStep={(dir) => setAmount((a) => (a.quantity > 0 ? { ...a, quantity: stepQty(a.quantity, a.unit, dir) } : startQty(item)))} />}
        </div>
        <div className="flex flex-wrap gap-2">
          {cart && <button type="button" disabled={busy} onClick={() => save(true)} className="btn-primary min-h-12 flex-[1.6_1_10rem]"><ShoppingCart className="size-4" aria-hidden /> {busy ? "Salvando…" : leaving ? "Tirar do carrinho" : "Pôr no carrinho"}</button>}
          <button type="button" disabled={busy} onClick={() => save(false)} className={`${cart ? "btn-secondary" : "btn-primary"} min-h-12 flex-[1_1_6rem]`}>{cart ? "Salvar" : busy ? "Salvando…" : "Usar este produto"}</button>
        </div>
      </div>
    </form>
  );
}

function OptionRow({ o, on, disabled, onPick }: { o: MarketOption; on: boolean; disabled: boolean; onPick: () => void }) {
  const each = unitPrice(o.c.price, o.pack);
  return (
    <li>
      <button type="button" aria-pressed={on} disabled={disabled} onClick={onPick} className={`flex min-h-17 w-full items-center gap-3 rounded-[18px] border-2 px-2.5 py-2 text-left ${on ? "border-foreground bg-field" : "border-transparent bg-surface-2"} ${disabled ? "text-muted" : ""}`} data-testid="option">
        <Photo url={o.c.imageUrl} name={o.c.name} faded={disabled} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-tight font-medium break-words">{o.c.name}</span>
          <span className="block text-[13px] break-words text-muted">{[o.c.brand, packLabel(o.pack)].filter(Boolean).join(", ")}</span>
          {(disabled || o.differs.length > 0) && (
            <span className="flex items-center gap-1.5 text-[13px] font-medium">
              <span className={`size-2 shrink-0 rounded-full ${disabled ? "bg-out" : "bg-similar"}`} aria-hidden /> {disabled ? "Sem estoque" : differsText(o)}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right tabular-nums">
          {o.c.price != null && <span className="block font-medium">{formatBRL(o.c.price)}</span>}
          {each && <span className="block text-xs text-muted">{formatBRL(each.value)}/{each.per}</span>}
        </span>
      </button>
    </li>
  );
}

function More({ open, text, onToggle, children }: { open: boolean; text: string; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={onToggle} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium">{text} <ChevronDown className={`size-4 transition ${open ? "rotate-180" : ""}`} aria-hidden /></button>
      {open && children}
    </div>
  );
}
