"use client";

import { useMemo, useState } from "react";
import { Check, ListChecks, Plus, ShoppingBasket } from "lucide-react";
import { formatBRL, formatQty } from "@/lib/format";
import { cheapestStore, comparePair, statusOf } from "@/lib/market-pages";
import { splitCart } from "@/lib/store-cart";
import { useHousehold } from "@/components/household-provider";
import { Sheet } from "@/components/sheet";
import { useToast } from "@/components/toast";
import { CloseCart, type CartEntry } from "./close-cart";
import { count, describe, STATUS_BORDER } from "./market-ui";
import { useListLines, type Market } from "./use-market";
import type { useLists } from "./use-lists";

const dayMonth = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Página 2: compara dois mercados item por item e separa a lista em um carrinho por mercado. */
export function ListsPage({ market, lists, onNew, onEdit, onShop }: { market: Market; lists: ReturnType<typeof useLists>; onNew: () => void; onEdit: (id: string) => void; onShop: (listId: string, storeId: string | null) => void }) {
  const { household } = useHousehold();
  const { show: toast } = useToast();
  const { items: catalog, stores, allStores, linesOf, storeName } = market;
  const list = lists.active;
  const { rows, error, chooseStores, setBought } = useListLines(household.id, list?.id ?? null);
  const [pair, setPair] = useState<{ a?: string; b?: string }>({});
  const [closing, setClosing] = useState<string | null>(null);
  const [dateError, setDateError] = useState("");

  const items = useMemo(() => {
    const by = new Map((rows ?? []).map((r) => [r.item_id, r]));
    return catalog.filter((i) => by.has(i.id)).map((i) => {
      const r = by.get(i.id)!;
      return { ...i, quantity: r.quantity ?? i.quantity, unit: r.unit ?? i.unit, checked: r.checked, store_id: r.store_id };
    });
  }, [catalog, rows]);
  const lines = useMemo(() => linesOf(items), [items, linesOf]);
  const offers = useMemo(() => new Map(lines.map((l) => [l.id, l.offers])), [lines]);
  const split = useMemo(() => splitCart(lines, { base: list?.base_store_id, choices: new Map(items.flatMap((i) => (i.store_id ? [[i.id, i.store_id] as const] : []))) }), [lines, items, list?.base_store_id]);

  /** O mercado do item, só quando ele tem preço lá. */
  const storeOf = (id: string) => {
    const s = split.storeOf.get(id);
    return s && offers.get(id)?.has(s) ? s : null;
  };
  const covered = (id: string) => lines.filter((l) => l.offers.has(id)).length;
  const byCoverage = [...stores].sort((x, y) => covered(y.id) - covered(x.id));
  const known = (id: string | undefined | null) => (id && stores.some((s) => s.id === id) ? id : null);
  const a = known(pair.a) ?? known(split.base) ?? byCoverage[0]?.id ?? null;
  const b = [known(pair.b), ...byCoverage.map((s) => s.id)].find((id) => id && id !== a) ?? null;
  const both = a && b ? comparePair(lines, a, b) : null;

  const carts = stores.flatMap((s) => {
    const mine = items.filter((i) => storeOf(i.id) === s.id);
    return mine.length ? [{ store: s, items: mine, total: mine.reduce((t, i) => t + offers.get(i.id)!.get(s.id)!.pay, 0), done: mine.every((i) => i.checked) }] : [];
  });
  const loose = items.filter((i) => !storeOf(i.id));
  const unchosen = loose.filter((i) => offers.get(i.id)?.size);
  const nowhere = loose.filter((i) => !offers.get(i.id)?.size);
  const total = carts.reduce((t, c) => t + c.total, 0);
  const names = (list: typeof items) => list.map((i) => i.name).join(", ");

  const allAt = (id: string) => chooseStores(new Map(lines.filter((l) => l.offers.has(id)).map((l) => [l.id, id])));
  const allBest = () => chooseStores(new Map(lines.flatMap((l) => {
    const to = cheapestStore(l, [a!, b!]);
    return to ? [[l.id, to] as const] : [];
  })));

  const cart = carts.find((c) => c.store.id === closing);
  const entries: CartEntry[] = cart ? cart.items.filter((i) => !i.checked).map((item) => ({ item, offer: offers.get(item.id)!.get(cart.store.id)! })) : [];
  function bought(ids: string[]) {
    setClosing(null);
    setBought(ids, true);
    toast({ text: "Compra marcada como feita.", action: { label: "Desfazer", run: () => setBought(ids, false) } });
  }

  const loading = market.loading || !market.pricesReady || (!!list && rows === null);
  return (
    <div className="space-y-4 pb-8">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Listas">
        {lists.lists.map((l) => (
          <button key={l.id} type="button" aria-pressed={l.id === list?.id} onClick={() => { lists.setActive(l.id); setPair({}); }} className={`pill ${l.id === list?.id ? "pill-on" : ""}`} data-testid="list-pill">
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
            <p className="text-sm">Total da lista, {count(carts.length, "carrinho", "carrinhos")}</p>
            <p className="headline text-4xl tabular-nums" data-testid="list-total">{formatBRL(total)}</p>
            {both && both.count > 0 && (
              <p className="text-sm" data-testid="pair-summary">
                {both.count === 1 ? "No item que os dois têm" : `Nos ${both.count} itens que os dois têm`}: {storeName(a!)} {formatBRL(both.a)}, {storeName(b!)} {formatBRL(both.b)}. Dividindo pelo menor preço, com a sua marca primeiro, {formatBRL(both.best)}.
              </p>
            )}
          </section>

          <section className="card space-y-4 p-4 md:p-5 lg:col-start-1 lg:row-span-3 lg:row-start-1" aria-label="Comparar dois mercados">
            <div>
              <h2 className="card-title">{b ? "Comparar dois mercados" : "Itens da lista"}</h2>
              {b && <p className="mt-1 text-sm text-muted">Toque no preço que fica na lista.</p>}
            </div>
            {a && b && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {([["a", a, b], ["b", b, a]] as const).map(([k, value, other], n) => (
                    <div key={k}>
                      <label htmlFor={`mercado-${k}`} className="label">Mercado {n + 1}</label>
                      <select id={`mercado-${k}`} className="input" value={value} onChange={(e) => setPair({ a, b, [k]: e.target.value })}>
                        {stores.filter((s) => s.id !== other).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => allAt(a)} className="btn-secondary px-4">Tudo no {storeName(a)}</button>
                  <button type="button" onClick={() => allAt(b)} className="btn-secondary px-4">Tudo no {storeName(b)}</button>
                  <button type="button" onClick={allBest} className="btn bg-lime px-4" data-testid="best-of-each">Menor preço de cada</button>
                </div>
              </>
            )}
            <ul>
              {items.map((i) => {
                const at = storeOf(i.id);
                return (
                  <li key={i.id} className="flex flex-wrap items-center gap-2.5 border-t border-border py-3" data-testid="compare-row">
                    <span className="min-w-0 flex-[1_1_10rem]">
                      <span className={`block font-medium break-words ${i.checked ? "text-muted line-through" : ""}`}>{i.name}</span>
                      <span className="block text-sm break-words text-muted">{[formatQty(i.quantity ?? 1, i.unit), describe(i)].filter(Boolean).join(", ")}</span>
                      {at && at !== a && at !== b && <span className="block text-sm">Está no {storeName(at)}</span>}
                    </span>
                    {a && b && (
                      <span role="group" aria-label={`Onde comprar ${i.name}`} className="grid flex-[2_1_17rem] grid-cols-2 gap-2">
                        {[a, b].map((id) => {
                          const o = offers.get(i.id)?.get(id);
                          const status = statusOf(o);
                          const on = at === id;
                          return (
                            <button key={id} type="button" disabled={!o} aria-pressed={on} onClick={() => chooseStores(new Map([[i.id, id]]))} className={`flex min-h-15 min-w-0 flex-col justify-center rounded-2xl border-2 px-3 py-1.5 text-left ${STATUS_BORDER[status]} ${on ? "bg-accent text-accent-fg" : "bg-field"} ${o ? "" : "text-muted"}`}>
                              <span className="font-medium tabular-nums">{o ? formatBRL(o.pay) : "Não tem"}</span>
                              <span className="text-[13px] break-words">{storeName(id)}{status === "similar" && ", similar"}</span>
                              {status === "similar" && <span className="text-[13px] break-words opacity-80">{o!.product.name}</span>}
                            </button>
                          );
                        })}
                      </span>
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
                {c.done ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p role="status" className="flex items-center gap-2 font-medium"><Check className="size-4" aria-hidden /> Compra feita</p>
                    <button type="button" onClick={() => setBought(c.items.map((i) => i.id), false)} className="btn-ghost px-3 text-sm">Desfazer</button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setClosing(c.store.id)} className="btn-primary flex-[1_1_9rem]">Fechar compra</button>
                    <button type="button" onClick={() => onShop(list!.id, c.store.id)} className="btn-secondary flex-[1_1_9rem]" data-testid="go-shopping"><ShoppingBasket className="size-4" aria-hidden /> Ir ao mercado</button>
                  </div>
                )}
              </section>
            ))}
            {unchosen.length > 0 && <p className="text-sm text-muted">Falta escolher onde comprar: {names(unchosen)}.</p>}
            {nowhere.length > 0 && <p className="text-sm text-muted">Sem preço em nenhum mercado: {names(nowhere)}.</p>}
            {!carts.length && (
              <button type="button" onClick={() => onShop(list!.id, null)} className="btn-primary w-full" data-testid="go-shopping"><ShoppingBasket className="size-4" aria-hidden /> Ir ao mercado</button>
            )}
          </div>
        </div>
      )}
      <Sheet open={!!cart} title={cart ? `Fechar compra no ${cart.store.name}` : "Fechar compra"} onClose={() => setClosing(null)}>
        {cart && allStores.get(cart.store.id) && <CloseCart key={cart.store.id} store={allStores.get(cart.store.id)!} entries={entries} onBought={() => bought(entries.map((e) => e.item.id))} />}
      </Sheet>
    </div>
  );
}
