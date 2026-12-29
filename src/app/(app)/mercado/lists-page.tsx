"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ExternalLink, Info, ListChecks, Plus, ShoppingBasket, Trash2 } from "lucide-react";
import { formatBRL } from "@/lib/format";
import { assignStores, cheapestStore, comparePair, statusOf, storeGap, type StoreGap } from "@/lib/market-pages";
import { formatPct } from "@/lib/prices";
import { createClient } from "@/lib/supabase/client";
import type { GroceryItem } from "@/lib/types";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import { splitCart } from "@/lib/store-cart";
import { useHousehold } from "@/components/household-provider";
import { Sheet } from "@/components/sheet";
import { useToast } from "@/components/toast";
import { CloseCart, type CartEntry } from "./close-cart";
import { IfoodCart } from "./ifood-cart";
import { count, describe, ListStepper, STATUS_BORDER } from "./market-ui";
import { ProductDetail } from "./product-detail";
import { ProductPicker } from "./product-picker";
import { useListLines, type Market } from "./use-market";
import type { useLists } from "./use-lists";

/** Um ou dois mercados, e quais: lembrado por lista neste aparelho. */
type Choice = { mode?: "um" | "dois"; a?: string; b?: string };
const choiceKey = (listId: string) => `mercados-da-lista:${listId}`;
const dayMonth = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Página 2: a lista em um mercado só ou dividida em dois, com o produto e o preço de cada um e um carrinho por mercado. */
export function ListsPage({ market, lists, onNew, onEdit, onShop }: { market: Market; lists: ReturnType<typeof useLists>; onNew: () => void; onEdit: (id: string) => void; onShop: (listId: string, storeId: string | null, storeOf: ReadonlyMap<string, string>) => void }) {
  const { household } = useHousehold();
  const { show: toast } = useToast();
  const { items: catalog, stores, allStores, linesOf, storeName } = market;
  const list = lists.active;
  const { rows, error, chooseStores, setBought, setQty, setOnList } = useListLines(household.id, list?.id ?? null);
  const [choice, setChoice] = useState<Choice>({});
  const [detail, setDetail] = useState<{ itemId: string; storeId: string } | null>(null);
  // Item aberto em "Escolher produto", no mercado em que ele falta ou em que vai ser trocado
  const [picking, setPicking] = useState<{ itemId: string; storeId: string } | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [ifood, setIfood] = useState(false);
  const [dateError, setDateError] = useState("");
  const listId = list?.id;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage ao trocar de lista
    setChoice((listId && readScreen<Choice>(choiceKey(listId))) || {});
  }, [listId]);

  const items = useMemo(() => {
    const by = new Map((rows ?? []).map((r) => [r.item_id, r]));
    return catalog.filter((i) => by.has(i.id)).map((i) => {
      const r = by.get(i.id)!;
      return { ...i, quantity: r.quantity ?? i.quantity, unit: r.unit ?? i.unit, checked: r.checked, store_id: r.store_id };
    });
  }, [catalog, rows]);
  const lines = useMemo(() => linesOf(items), [items, linesOf]);
  const offers = useMemo(() => new Map(lines.map((l) => [l.id, l.offers])), [lines]);
  const chosen = useMemo(() => new Map(items.flatMap((i) => (i.store_id ? [[i.id, i.store_id] as const] : []))), [items]);
  const split = useMemo(() => splitCart(lines, { base: list?.base_store_id, choices: chosen }), [lines, chosen, list?.base_store_id]);

  const covered = (id: string) => lines.filter((l) => l.offers.has(id)).length;
  const picked = (id: string) => [...split.storeOf.values()].filter((s) => s === id).length;
  // Sem escolha neste aparelho, vale como a lista já está dividida
  const byUse = [...stores].sort((x, y) => picked(y.id) - picked(x.id) || covered(y.id) - covered(x.id));
  const known = (id: string | undefined | null) => (id && stores.some((s) => s.id === id) ? id : null);
  const a = known(choice.a) ?? known(split.base) ?? byUse[0]?.id ?? null;
  const b = [known(choice.b), ...byUse.map((s) => s.id)].find((id) => id && id !== a) ?? null;
  const mode = !b ? "um" : (choice.mode ?? (byUse.filter((s) => picked(s.id)).length > 1 ? "dois" : "um"));
  const active = [a, mode === "dois" ? b : null].filter((id): id is string => !!id);
  const target = assignStores(items.map((i) => i.id), active, new Map([...split.storeOf, ...chosen]));
  /** O mercado do item, só quando ele tem preço lá. */
  const storeOf = (id: string) => {
    const s = target.get(id);
    return s && offers.get(id)?.has(s) ? s : null;
  };
  const both = mode === "dois" && a && b ? comparePair(lines, a, b) : null;
  function choose(next: Choice) {
    const full = { mode, a: a ?? undefined, b: b ?? undefined, ...next } as Choice;
    setChoice(full);
    if (list) writeScreen(choiceKey(list.id), full);
  }

  const carts = stores.flatMap((s) => {
    const mine = items.filter((i) => storeOf(i.id) === s.id);
    return mine.length ? [{ store: s, items: mine, total: mine.reduce((t, i) => t + offers.get(i.id)!.get(s.id)!.pay, 0), done: mine.every((i) => i.checked) }] : [];
  });
  const missing = items.filter((i) => !storeOf(i.id));
  const missingAt = (id: string) => missing.filter((i) => target.get(i.id) === id);
  const total = carts.reduce((t, c) => t + c.total, 0);
  const names = (list: typeof items) => list.map((i) => i.name).join(", ");

  const allAt = (id: string) => chooseStores(new Map(items.map((i) => [i.id, id])));
  const allBest = () => chooseStores(new Map(lines.flatMap((l) => {
    const to = cheapestStore(l, [a!, b!]);
    return to ? [[l.id, to] as const] : [];
  })));

  const cart = carts.find((c) => c.store.id === closing);
  const entries: CartEntry[] = cart ? cart.items.filter((i) => !i.checked).map((item) => ({ item, offer: offers.get(item.id)!.get(cart.store.id)! })) : [];
  const toBuy = items.filter((i) => !i.checked);
  function bought(ids: string[]) {
    setClosing(null);
    setBought(ids, true);
    toast({ text: "Compra marcada como feita.", action: { label: "Desfazer", run: () => setBought(ids, false) } });
  }

  function step(id: string, name: string, unit: string | null, next: number) {
    if (next > 0) return void setQty(id, next, unit);
    setOnList(id, false);
    toast({ text: `${name} saiu da lista.`, action: { label: "Desfazer", run: () => setOnList(id, true) } });
  }
  const gapText = (g: StoreGap) => (g.cheaper ? `${storeName(g.cheaper === "a" ? a! : b!)} ${formatBRL(g.diff)} mais barato (${formatPct(g.pct)})` : "Mesmo preço");

  const pickItem = picking && catalog.find((i) => i.id === picking.itemId);
  function onPicked(row: GroceryItem, search: boolean) {
    market.setItems((prev) => prev.map((x) => (x.id === row.id ? row : x)));
    setPicking(null);
    market.reloadPrices();
    toast(`${row.name} salvo.`);
    // Nome novo: procura de novo nos outros mercados, por trás
    if (search && row.auto_price !== false)
      createClient().functions.invoke("precos", { body: { action: "auto", householdId: household.id, itemId: row.id, force: true } }).then(() => market.reloadPrices());
  }

  const detailItem = detail && items.find((i) => i.id === detail.itemId);
  const detailOffer = detail && offers.get(detail.itemId)?.get(detail.storeId);

  const loading = market.loading || !market.pricesReady || (!!list && rows === null);
  return (
    <div className="space-y-4 pb-8">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Listas">
        {lists.lists.map((l) => (
          <button key={l.id} type="button" aria-pressed={l.id === list?.id} onClick={() => lists.setActive(l.id)} className={`pill ${l.id === list?.id ? "pill-on" : ""}`} data-testid="list-pill">
            {l.name} {l.shop_on && <span className="font-normal">{dayMonth(l.shop_on)}</span>}
          </button>
        ))}
        <button type="button" onClick={onNew} className="pill border border-foreground/50" data-testid="new-list" style={{ background: "transparent" }}><Plus className="size-4" aria-hidden /> Nova lista</button>
      </div>
      {list && (
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="dia" className="label">Data da compra</label>
            <input id="dia" type="date" className="input w-44" value={list.shop_on ?? ""} onChange={async (e) => setDateError((await lists.setDate(list.id, e.target.value || null)) ?? "")} />
          </div>
          <button type="button" onClick={() => onEdit(list.id)} className="btn-secondary min-h-12" data-testid="edit-list"><ListChecks className="size-4" aria-hidden /> Editar itens</button>
          <button type="button" onClick={() => lists.remove(list.id)} className="btn-secondary min-h-12" data-testid="delete-list"><Trash2 className="size-4" aria-hidden /> Excluir lista</button>
        </div>
      )}
      {(error || dateError || lists.error) && <p role="alert" className="alert-error">{error || dateError || lists.error}</p>}

      {loading ? (
        <div className="h-60 animate-pulse rounded-[28px] bg-surface" />
      ) : !items.length ? (
        <div className="card space-y-4 p-5">
          <p>Esta lista está vazia. Escolha os itens em Produtos e guarde o carrinho nela.</p>
          <button type="button" onClick={onNew} className="btn-primary">Escolher produtos</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
          <section className="card space-y-2 bg-lime p-5 lg:col-start-2" aria-label="Total da lista">
            <p className="text-sm">{!a ? "Total da lista" : mode === "um" ? `Total no ${storeName(a)}` : `Total, ${count(carts.length, "carrinho", "carrinhos")}`}</p>
            <p className="headline text-4xl tabular-nums" data-testid="list-total">{formatBRL(total)}</p>
            {a && mode === "um" && <p className="text-sm">{items.length - missing.length} de {count(items.length, "item tem", "itens têm")} preço no {storeName(a)}.</p>}
            {both && both.count > 0 && (
              <p className="text-sm" data-testid="pair-summary">
                {both.count === 1 ? "No item que os dois têm" : `Nos ${both.count} itens que os dois têm`}: {storeName(a!)} {formatBRL(both.a)}, {storeName(b!)} {formatBRL(both.b)}. {Math.abs(both.a - both.b) < 0.005 ? "Mesmo total." : `${storeName(both.a < both.b ? a! : b!)} sai ${formatBRL(Math.abs(both.a - both.b))} mais barato (${formatPct((Math.abs(both.a - both.b) / Math.max(both.a, both.b)) * 100)}).`}
              </p>
            )}
          </section>

          <section className="card space-y-4 p-4 md:p-5 lg:col-start-1 lg:row-span-3 lg:row-start-1" aria-label="Itens da lista">
            {a && b && (
              <div role="group" aria-label="Onde comprar" className="flex gap-1 rounded-full bg-surface-2 p-1">
                {([["um", "Um mercado"], ["dois", "Dois mercados"]] as const).map(([id, name]) => (
                  <button key={id} type="button" aria-pressed={mode === id} onClick={() => choose({ mode: id })} className={`min-h-11 flex-1 rounded-full px-3 text-sm font-medium ${mode === id ? "bg-accent text-accent-fg" : ""}`}>{name}</button>
                ))}
              </div>
            )}
            {a && (
              <div className={mode === "dois" ? "grid grid-cols-2 gap-3" : ""}>
                {active.map((value, n) => (
                  <div key={n}>
                    <label htmlFor={`mercado-${n}`} className="label">{mode === "um" ? "Supermercado" : `Mercado ${n + 1}`}</label>
                    <select id={`mercado-${n}`} className="input" value={value} onChange={(e) => {
                      const id = e.target.value;
                      // Escolher o que estava no outro campo troca os dois de lugar
                      choose(n ? { b: id } : { a: id, b: id === b ? a : (b ?? undefined) });
                    }}>
                      {stores.filter((s) => mode === "um" || s.id !== active[1 - n]).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            )}
            {mode === "dois" && a && b && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => allAt(a)} className="btn-secondary px-4">Tudo no {storeName(a)}</button>
                <button type="button" onClick={() => allAt(b)} className="btn-secondary px-4">Tudo no {storeName(b)}</button>
                <button type="button" onClick={allBest} className="btn bg-lime px-4" data-testid="best-of-each">Menor preço de cada</button>
              </div>
            )}
            <ul>
              {items.map((i) => {
                const mine = offers.get(i.id);
                const [oa, ob] = [a && mine?.get(a), b && mine?.get(b)];
                const gap = mode === "dois" && oa && ob ? storeGap(oa.product, ob.product) : null;
                return (
                  <li key={i.id} className="space-y-2.5 border-t border-border py-3.5" data-testid="compare-row">
                    <div className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className={`block font-medium break-words ${i.checked ? "text-muted line-through" : ""}`}>{i.name}</span>
                        <span className="block text-sm break-words text-muted">{describe(i)}</span>
                      </span>
                      <ListStepper name={i.name} quantity={i.quantity} unit={i.unit} onStep={(next) => step(i.id, i.name, i.unit, next)} />
                    </div>
                    {mode === "um" && a && (oa ? (
                      <button type="button" onClick={() => setDetail({ itemId: i.id, storeId: a })} aria-label={`Ver ${i.name} no ${storeName(a)}`} className={`flex min-h-15 w-full items-center gap-3 rounded-2xl border-2 bg-field px-3 py-2 text-left ${STATUS_BORDER[statusOf(oa)]}`}>
                        <span className="min-w-0 flex-1 text-sm break-words">
                          {oa.product.name}
                          {statusOf(oa) === "similar" && <span className="block text-[13px] text-muted">Similar, confira marca e peso</span>}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">{formatBRL(oa.pay)}</span>
                        <Info className="size-5 shrink-0" aria-hidden />
                      </button>
                    ) : (
                      <button type="button" onClick={() => setPicking({ itemId: i.id, storeId: a })} className={`flex min-h-15 w-full flex-wrap items-center justify-between gap-x-3 rounded-2xl border-2 px-3 py-2 text-left ${STATUS_BORDER.out}`}>
                        <span className="text-muted">Não tem no {storeName(a)}</span> <span className="text-sm font-medium underline">Ver opções</span>
                      </button>
                    ))}
                    {mode === "dois" && a && b && (
                      <div role="group" aria-label={`Onde comprar ${i.name}`} className="grid grid-cols-2 gap-2">
                        {([[a, oa], [b, ob]] as const).map(([id, o]) => {
                          const status = statusOf(o || null);
                          const on = storeOf(i.id) === id;
                          return (
                            <div key={id} className={`flex min-h-16 min-w-0 rounded-2xl border-2 ${STATUS_BORDER[status]} ${on ? "bg-accent text-accent-fg" : "bg-field"} ${o ? "" : "text-muted"}`}>
                              <button type="button" aria-pressed={o ? on : undefined} onClick={() => (o ? chooseStores(new Map([[i.id, id]])) : setPicking({ itemId: i.id, storeId: id }))} className="flex min-w-0 flex-1 flex-col justify-center py-1.5 pl-3 text-left">
                                <span className="font-medium tabular-nums">{o ? formatBRL(o.pay) : "Não tem"}</span>
                                {!o && <span className="text-[13px] font-medium text-foreground underline">Ver opções</span>}
                                <span className="text-[13px] break-words">{storeName(id)}{status === "similar" && ", similar"}</span>
                              </button>
                              {o && <button type="button" onClick={() => setDetail({ itemId: i.id, storeId: id })} className="flex w-11 shrink-0 items-center justify-center" aria-label={`Ver ${i.name} no ${storeName(id)}`}><Info className="size-5" aria-hidden /></button>}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {gap && (
                      <p className="text-sm" data-testid="gap">
                        <span className="font-medium">{gap.cheaper && ((oa && oa.packs > 1) || (ob && ob.packs > 1)) ? "Cada: " : ""}{gapText(gap)}</span>
                        {gap.unit && <span className="block text-muted">Pesos diferentes. Por {gap.unit.per}: {gapText(gap.unit)}</span>}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="space-y-4 lg:col-start-2">
            {carts.map((c) => (
              <section key={c.store.id} className="card space-y-3 p-5" aria-label={`Carrinho do ${c.store.name}`} data-testid="store-cart">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="card-title">{c.store.name}</h2>
                  <span className="text-xl font-medium tabular-nums">{formatBRL(c.total)}</span>
                </div>
                <p className="text-sm break-words text-muted">{names(c.items)}</p>
                {missingAt(c.store.id).length > 0 && <p className="text-sm break-words">Fora do total, não tem no {c.store.name}: {names(missingAt(c.store.id))}.</p>}
                {c.done ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p role="status" className="flex items-center gap-2 font-medium"><Check className="size-4" aria-hidden /> Compra feita</p>
                    <button type="button" onClick={() => setBought(c.items.map((i) => i.id), false)} className="btn-ghost px-3 text-sm">Desfazer</button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setClosing(c.store.id)} className="btn-primary flex-[1_1_9rem]">Fechar compra</button>
                    <button type="button" onClick={() => onShop(list!.id, c.store.id, target)} className="btn-secondary flex-[1_1_9rem]" data-testid="go-shopping"><ShoppingBasket className="size-4" aria-hidden /> Ir ao mercado</button>
                  </div>
                )}
              </section>
            ))}
            {active.filter((id) => !carts.some((c) => c.store.id === id) && missingAt(id).length > 0).map((id) => (
              <p key={id} className="text-sm break-words text-muted">Fora do total, não tem no {storeName(id)}: {names(missingAt(id))}.</p>
            ))}
            {!carts.length && (
              <button type="button" onClick={() => onShop(list!.id, null, target)} className="btn-primary w-full" data-testid="go-shopping"><ShoppingBasket className="size-4" aria-hidden /> Ir ao mercado</button>
            )}
            {toBuy.length > 0 && <button type="button" onClick={() => setIfood(true)} className="btn-secondary w-full" data-testid="open-ifood"><ExternalLink className="size-4" aria-hidden /> Comprar no iFood</button>}
          </div>
        </div>
      )}
      <ProductDetail
        shown={detailItem && detailOffer ? { item: detailItem, product: detailOffer.product } : null}
        storeName={storeName}
        action={detail && mode === "dois" && storeOf(detail.itemId) !== detail.storeId ? { label: `Escolher no ${storeName(detail.storeId)}`, run: () => { chooseStores(new Map([[detail.itemId, detail.storeId]])); setDetail(null); } } : null}
        onChange={() => { setPicking(detail); setDetail(null); }}
        onClose={() => setDetail(null)}
      />
      <Sheet open={!!pickItem} title="Escolher produto" onClose={() => setPicking(null)}>
        {pickItem && picking && (
          <ProductPicker key={pickItem.id} item={pickItem} stores={stores} storeId={picking.storeId} products={market.byItem.get(pickItem.id)?.products ?? []} onDone={(row, _, search) => onPicked(row, search)} />
        )}
      </Sheet>
      <Sheet open={!!cart} title={cart ? `Fechar compra no ${cart.store.name}` : "Fechar compra"} onClose={() => setClosing(null)}>
        {cart && allStores.get(cart.store.id) && <CloseCart key={cart.store.id} store={allStores.get(cart.store.id)!} entries={entries} onBought={() => bought(entries.map((e) => e.item.id))} />}
      </Sheet>
      <Sheet open={ifood} title="Comprar no iFood" onClose={() => setIfood(false)}>
        {ifood && list && <IfoodCart key={list.id} householdId={household.id} listId={list.id} items={toBuy} error={error} onBought={setBought} />}
      </Sheet>
    </div>
  );
}
