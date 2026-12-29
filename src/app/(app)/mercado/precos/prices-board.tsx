"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, RefreshCw, TriangleAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, formatDate, formatQty } from "@/lib/format";
import { checkedText, compareWithPaid, formatUnitPrice, productLabel, sortByChange } from "@/lib/prices";
import { cartLines, splitCart, storeTotals, type StoreOffer } from "@/lib/store-cart";
import type { GroceryItem, GrocerySection, StoreProduct } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/sheet";
import { ChangeText, PricePanel } from "../price-panel";
import { BasePicker, CartTiles, CartVerdict, SwapList } from "../store-cart-summary";
import { useLists } from "../use-lists";
import { usePrices, type ItemPrices } from "../use-prices";
import { ALL, useCartScope } from "./use-cart-scope";

type Sort = "queda" | "alta" | "nome";

export function PricesBoard() {
  const { household } = useHousehold();
  const { byItem, stores, reload } = usePrices(household.id);
  const L = useLists(household.id);
  const [catalog, setCatalog] = useState<GroceryItem[]>([]);
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("queda");
  const [section, setSection] = useState("");
  const [cart, setCart] = useState("");
  const [open, setOpen] = useState<GroceryItem | null>(null);
  const [swapsOpen, setSwapsOpen] = useState(false);
  const [undo, setUndo] = useState<{ label: string; base: string; choices: Map<string, string> } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);

  // Abre na lista pedida no endereço ou na última usada; sem itens nela, em todos os produtos
  const scope = !L.ready ? null : picked && (picked === ALL || L.lists.some((l) => l.id === picked)) ? picked : L.active && (L.counts.get(L.active.id)?.total ?? 0) > 0 ? L.active.id : ALL;
  const list = L.lists.find((l) => l.id === scope) ?? null;
  const C = useCartScope(household.id, scope, list, catalog, L.setBaseStore);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("lista");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lista pedida no endereço
    if (id) setPicked(id);
  }, []);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [i, s] = await Promise.all([
      supabase.from("grocery_items").select("*").eq("household_id", household.id),
      supabase.from("grocery_sections").select("*").eq("household_id", household.id).order("position"),
    ]);
    setCatalog((i.data ?? []) as GroceryItem[]);
    setSections((s.data ?? []) as GrocerySection[]);
    setLoading(false);
  }, [household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(t);
  }, [undo]);

  async function refreshAll() {
    setRefreshing(true);
    setMsg("");
    // Itens no automático: procura de novo o mais barato (no máximo a cada 6 horas); depois atualiza os preços
    if (catalog.some((i) => i.monitored && i.auto_price !== false)) {
      for (let round = 0; round < 6; round++) {
        const r = await createClient().functions.invoke("precos", { body: { action: "auto", householdId: household.id } });
        if (r.error || !r.data?.pending) break;
      }
    }
    const { data, error } = await createClient().functions.invoke("precos", { body: { action: "refresh", householdId: household.id } });
    setRefreshing(false);
    if (error) setMsg("Não deu para atualizar agora. Mostrando os últimos preços conhecidos.");
    else setMsg(data.checked ? `${data.checked} ${data.checked === 1 ? "preço consultado" : "preços consultados"}${data.failed ? `, ${data.failed} sem resposta` : ""}.` : "Os preços já estavam atualizados.");
    reload();
  }

  const storeName = (id: string) => stores.get(id)?.name ?? "Loja";
  const lines = useMemo(() => cartLines(C.items, (id) => byItem.get(id)?.products ?? []), [C.items, byItem]);
  const totals = useMemo(() => storeTotals(lines), [lines]);
  const split = useMemo(() => splitCart(lines, { base: C.base, choices: C.choices }), [lines, C.base, C.choices]);
  const offers = useMemo(() => new Map(lines.map((l) => [l.id, l.offers])), [lines]);
  const activeCart = split.carts.some((c) => c.storeId === cart) ? cart : "";

  const rows = useMemo(() => {
    const all = C.items
      .filter((i) => (!section || i.section_id === section) && (!activeCart || split.storeOf.get(i.id) === activeCart))
      // A ordem usa o menor preço, não a escolha: o cartão não pula de lugar quando a pessoa troca de mercado
      .map((item) => ({ itemId: item.id, item, comparison: byItem.get(item.id)?.comparison ?? null }));
    return sortByChange(all, sort, (r) => r.item.name);
  }, [C.items, byItem, section, sort, activeCart, split]);

  function move(moves: { id: string; to: string }[]) {
    if (!split.base) return;
    const base = split.base;
    C.apply(base, new Map(moves.map((m) => [m.id, m.to === base ? null : m.to])));
  }

  function allIn(storeId: string) {
    const before = new Map(C.choices);
    const base = split.base;
    const changed = split.carts.length > 1;
    setCart("");
    C.apply(storeId, new Map([...before.keys()].map((id) => [id, null])));
    if (changed && base) setUndo({ label: `Tudo no ${storeName(storeId)}`, base, choices: before });
  }

  const used = new Set(lines.flatMap((l) => [...l.offers.keys()]));
  const broken = [...stores.values()].filter((s) => used.has(s.id) && s.status === "broken");
  const busy = loading || scope === null || C.loading;
  const n = C.items.length;

  return (
    <>
      <PageHeader title="Preços">
        <Link href={list ? `/mercado?lista=${list.id}` : "/mercado"} className="btn-ghost min-h-11 gap-1.5 px-3 text-sm"><ArrowLeft className="size-4" aria-hidden /> {list ? "Lista" : "Mercado"}</Link>
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-3 px-4 pb-44 md:px-6 md:pb-8">
        <section className="card space-y-5 bg-lilac p-5 md:p-6" aria-label="Quanto custa a compra">
          <div className="flex items-center justify-between gap-2">
            <select className="chip min-h-11 min-w-0 bg-transparent font-medium" value={scope ?? ""} onChange={(e) => { setPicked(e.target.value); setCart(""); setUndo(null); }} aria-label="O que comparar" data-testid="cart-scope">
              {scope === null && <option value="">Carregando…</option>}
              {L.lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({L.counts.get(l.id)?.total ?? 0})</option>)}
              <option value={ALL}>Todos os produtos</option>
            </select>
            <button onClick={refreshAll} disabled={refreshing} className="btn-secondary shrink-0 gap-1.5 px-0 max-sm:size-11 sm:px-4" aria-label="Atualizar preços">
              <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden /> <span className="max-sm:hidden">{refreshing ? "Atualizando…" : "Atualizar preços"}</span>
            </button>
          </div>
          {!busy && split.base && (
            <>
              <div>
                <p className="headline text-5xl tabular-nums md:text-6xl" data-testid="cart-total">{formatBRL(split.total)}</p>
                <p className="mt-2 text-sm text-foreground/75">
                  {split.carts.length > 1 ? `Em ${split.carts.length} mercados` : `Tudo no ${storeName(split.base)}`}
                  {split.priced === n ? ` · ${n} ${n === 1 ? "produto" : "produtos"}` : ` · ${split.priced} de ${n} produtos com preço`}
                </p>
              </div>
              <BasePicker totals={totals} count={n} split={split} storeName={storeName} onPick={allIn} />
              {split.carts.length > 1 && <CartTiles split={split} storeName={storeName} selected={activeCart} onSelect={(id) => setCart(id === activeCart ? "" : id)} />}
              <CartVerdict split={split} storeName={storeName} onOpen={() => setSwapsOpen(true)} />
            </>
          )}
        </section>

        {broken.map((s) => (
          <p key={s.id} role="status" className="flex items-center gap-2 rounded-2xl bg-peach p-3 text-sm">
            <TriangleAlert className="size-4 shrink-0" aria-hidden /> O site do {s.name} não respondeu na última coleta. Mostrando o último preço conhecido.
          </p>
        ))}
        {(C.error || L.error) && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{C.error || L.error}</p>}
        {msg && <p role="status" className="rounded-2xl bg-sky p-3 text-sm">{msg}</p>}

        {n > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2" role="group" aria-label="Ordenar e filtrar">
            {(["queda", "alta", "nome"] as Sort[]).map((s) => (
              <button key={s} onClick={() => setSort(s)} aria-pressed={sort === s} className={`chip min-h-11 ${sort === s ? "border-transparent bg-foreground text-background" : ""}`}>
                {s === "queda" ? "Maior queda" : s === "alta" ? "Maior alta" : "Nome"}
              </button>
            ))}
            <select className="chip min-h-11 max-w-full bg-transparent" value={section} onChange={(e) => setSection(e.target.value)} aria-label="Filtrar por setor">
              <option value="">Todos os setores</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {activeCart && <button onClick={() => setCart("")} className="chip min-h-11">Só no {storeName(activeCart)} · ver todos</button>}
          </div>
        )}

        {busy ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-36 animate-pulse rounded-[28px] bg-surface" />)}</div>
        ) : n === 0 ? (
          <div className="card space-y-4 bg-sage p-6">
            <p className="headline text-3xl">{list ? "Esta lista está vazia" : "Nenhum produto acompanhado"}</p>
            <p className="text-sm">Escolha os produtos no Mercado para comparar quanto custam em cada loja.</p>
            <Link href="/mercado" className="btn-primary">Escolher produtos</Link>
          </div>
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-muted">Nenhum produto com este filtro.</p>
        ) : (
          <ul className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {rows.map(({ item }) => (
              <PriceCard
                key={item.id}
                item={item}
                info={byItem.get(item.id)}
                offers={offers.get(item.id) ?? new Map()}
                order={totals.map((t) => t.storeId)}
                chosen={split.storeOf.get(item.id) ?? null}
                showQty={!!list}
                storeName={storeName}
                onChoose={(to) => move([{ id: item.id, to }])}
                onOpen={() => setOpen(item)}
              />
            ))}
          </ul>
        )}
      </div>

      {/* O total acompanha a rolagem: cada escolha mostra o efeito na hora */}
      {!busy && split.base && (
        <div className="fixed inset-x-0 bottom-0 z-20 bg-background px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+5.75rem)] md:sticky md:px-6 md:pb-4">
          <div className="mx-auto flex max-w-5xl items-center gap-4 rounded-3xl bg-surface-2 px-5 py-3 text-sm" aria-live="polite" data-testid="cart-bar">
            <p className="min-w-0 flex-1">
              {split.carts.map((c) => (
                <span key={c.storeId} className="mr-4 inline-block">
                  {storeName(c.storeId)} <span className="text-muted">({c.items.length})</span> <span className="font-medium tabular-nums">{formatBRL(c.total)}</span>
                </span>
              ))}
            </p>
            <p className="shrink-0 text-right">
              <span className="block text-lg font-medium tabular-nums">{formatBRL(split.total)}</span>
              {Math.abs(split.versusBase.saved) >= 0.01 && (
                <span className={`block text-xs ${split.versusBase.saved > 0 ? "text-down" : "text-up"}`}>
                  {split.versusBase.saved > 0 ? `economia de ${formatBRL(split.versusBase.saved)}` : `${formatBRL(-split.versusBase.saved)} a mais`}
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {undo && (
        <div role="status" className="fixed inset-x-4 bottom-48 z-40 mx-auto flex max-w-md items-center gap-3 rounded-full bg-foreground px-5 py-3 text-sm text-background shadow-lg md:bottom-28">
          <span className="flex-1">{undo.label}</span>
          <button onClick={() => { C.apply(undo.base, undo.choices); setUndo(null); }} className="rounded-full bg-lime px-3 py-1 font-medium text-foreground">Desfazer</button>
        </div>
      )}

      <Sheet open={swapsOpen} title="Onde economizar" onClose={() => setSwapsOpen(false)}>
        <SwapList split={split} offerOf={(id, s) => offers.get(id)?.get(s)} storeName={storeName} onMove={move} />
      </Sheet>
      <Sheet open={!!open} title={open?.name ?? "Preços"} onClose={() => { setOpen(null); load(); reload(); }}>
        {open && (
          <PricePanel
            item={open}
            last={(() => {
              const pd = byItem.get(open.id)?.paid;
              return pd ? { price_paid: pd.price, purchased_at: pd.at, store_name: pd.store, quantity: null, unit: null } : null;
            })()}
          />
        )}
      </Sheet>
    </>
  );
}

const label = (p: StoreProduct) => productLabel(p).replace(/ (?=(?:kg|g|L|ml|un)$)/, "\u00a0") || p.name;

/** Um produto: tocar no mercado escolhe onde comprar. */
function PriceCard({ item, info, offers, order, chosen, showQty, storeName, onChoose, onOpen }: {
  item: GroceryItem;
  info: ItemPrices | undefined;
  offers: Map<string, StoreOffer>;
  order: string[];
  chosen: string | null;
  showQty: boolean;
  storeName: (id: string) => string;
  onChoose: (storeId: string) => void;
  onOpen: () => void;
}) {
  const ids = order.filter((id) => offers.has(id));
  // Melhor preço para a mesma quantidade; sem produto equivalente, o menor valor no caixa
  const fair = ids.filter((id) => offers.get(id)!.fair != null);
  const best = (fair.length ? fair : ids).reduce<string | null>((b, id) => {
    const v = (x: string) => offers.get(x)!.fair ?? offers.get(x)!.pay;
    return b == null || v(id) < v(b) ? id : b;
  }, null);
  const mine = chosen ? offers.get(chosen) : undefined;
  const cmp = mine ? compareWithPaid(mine.product, info?.paid ?? null) : null;
  const paid = info?.paid;

  return (
    <li className="card min-w-0 space-y-3 p-4 md:p-5" data-testid="price-row">
      <button onClick={onOpen} className="flex min-h-11 w-full items-center gap-2 text-left" aria-label={`Ver detalhes de ${item.name}`} data-testid="price-details">
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-medium tracking-[-0.02em]">
            {item.name}
            {showQty && item.quantity != null && <span className="ml-2 text-sm font-normal text-muted">{formatQty(item.quantity, item.unit)}</span>}
          </span>
          {paid && <span className="block text-xs text-muted">Último pago: {formatBRL(paid.price)} em {formatDate(paid.at + "T12:00:00").slice(0, 5)}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
      </button>
      {ids.length === 0 ? (
        <p className="text-sm text-muted">Sem preço em nenhum mercado. Abra os detalhes para vincular um produto.</p>
      ) : (
        <fieldset>
          <legend className="sr-only">Onde comprar {item.name}</legend>
          {ids.map((id) => {
            const o = offers.get(id)!;
            const on = id === chosen;
            const unit = formatUnitPrice(o.product);
            return (
              <label key={id} className={`-mx-2 flex min-h-13 cursor-pointer items-center gap-3 rounded-2xl px-2 py-1.5 has-focus-visible:outline-2 has-focus-visible:outline-foreground ${on ? "bg-surface-2" : "hover:bg-surface-2/60"}`} data-testid="store-option">
                <input type="radio" name={`mercado-${item.id}`} checked={on} onChange={() => onChoose(id)} className="size-5 shrink-0 accent-[var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${on ? "font-medium" : ""}`}>{storeName(id)}</span>
                  <span className="block text-xs break-words text-muted">
                    {label(o.product)}
                    {o.fair == null && fair.length > 0 && " · produto diferente"}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={`inline-block text-sm font-medium tabular-nums ${id === best && ids.length > 1 ? "rounded-full bg-sage px-2 py-0.5" : ""}`}>
                    {formatBRL(o.pay)}
                    {id === best && ids.length > 1 && <span className="sr-only"> (melhor preço)</span>}
                  </span>
                  <span className="block text-xs text-muted tabular-nums">{o.packs > 1 ? `${o.packs} × ${formatBRL(Number(o.product.last_price))}` : unit}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {chosen && !mine && ids.length > 0 && <p className="text-xs font-medium text-up">Sem preço no {storeName(chosen)}. Escolha outro mercado para entrar na soma.</p>}
      {mine && (
        <div className="space-y-0.5">
          {cmp && <ChangeText cmp={cmp} paidAt={paid?.at ?? null} />}
          <p className="text-xs text-muted">Preço consultado {checkedText(mine.product.last_checked_at)}</p>
        </div>
      )}
    </li>
  );
}
