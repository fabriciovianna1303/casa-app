"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatDate } from "@/lib/format";
import { startQty } from "@/lib/catalog";
import { againstReference, droppedFrom, equalSpread, gapTo, referenceNote, splitSavings, statusOf, yesterdayWindow, type ReferencePaid } from "@/lib/market-pages";
import { packLabel } from "@/lib/nfce-product";
import { formatPct, paidPack, unitPrice } from "@/lib/prices";
import type { StoreOffer } from "@/lib/store-cart";
import type { GroceryItem, PriceCandidate } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { Sheet } from "@/components/sheet";
import { count, describe, packOf, Photo, Pills, STATUS_BORDER } from "./market-ui";
import { callPrices, linkProduct } from "./price-panel";
import { ProductDetail, type Shown } from "./product-detail";
import type { Receipt } from "./notes-page";
import { useListLines, type Market, type MarketStore } from "./use-market";
import type { useLists } from "./use-lists";

type Mode = "todos" | "diferenca" | "caiu";
const MODES: { id: Mode; name: string }[] = [
  { id: "todos", name: "Todos" },
  { id: "diferenca", name: "Maior diferença" },
  { id: "caiu", name: "Caiu desde ontem" },
];
const PAGE = 1000;

/** Preço de ontem de cada produto ligado (o último do dia). */
function useYesterday(householdId: string) {
  const [state] = useState(() => yesterdayWindow());
  const [prices, setPrices] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let live = true;
    (async () => {
      const next = new Map<string, number>();
      for (let page = 0; page < 10; page++) {
        const { data, error } = await createClient()
          .from("price_snapshots")
          .select("store_product_id, price")
          .eq("household_id", householdId)
          .gte("collected_at", state.from)
          .lt("collected_at", state.to)
          .not("price", "is", null)
          .order("collected_at")
          .order("id")
          .range(page * PAGE, (page + 1) * PAGE - 1);
        if (error || !live) return;
        for (const s of data ?? []) next.set(s.store_product_id, Number(s.price));
        if ((data?.length ?? 0) < PAGE) break;
      }
      setPrices(next);
    })();
    return () => { live = false; };
  }, [householdId, state]);
  return { yesterday: prices, todayStart: state.to };
}

/** As notas guardadas e o que se pagou por produto na nota escolhida. */
function useReference(householdId: string) {
  const [notes, setNotes] = useState<Receipt[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [paid, setPaid] = useState<{ id: string; prices: Map<string, ReferencePaid> } | null>(null);
  useEffect(() => {
    createClient().from("receipts").select("*").eq("household_id", householdId).order("issued_at", { ascending: false }).limit(300).then(({ data }) => setNotes((data ?? []) as Receipt[]));
  }, [householdId]);
  const refId = picked ?? referenceNote(notes)?.id ?? "";
  useEffect(() => {
    if (!refId) return;
    let live = true;
    createClient().from("purchases").select("item_id, price_paid, unit, pack_qty, pack_unit").eq("household_id", householdId).eq("receipt_id", refId).then(({ data }) => {
      if (!live) return;
      const prices = new Map<string, ReferencePaid>();
      for (const p of data ?? []) if (p.item_id && !prices.has(p.item_id)) prices.set(p.item_id, { price: Number(p.price_paid), pack: paidPack(p) });
      setPaid({ id: refId, prices });
    });
    return () => { live = false; };
  }, [householdId, refId]);
  const prices = refId && paid?.id === refId ? paid.prices : null;
  return { notes, refId, setPicked, prices };
}

/** Página 3: o preço de cada produto em todos os mercados da casa, a economia de dividir a lista e a nota de referência. */
export function ComparePage({ market, lists }: { market: Market; lists: ReturnType<typeof useLists> }) {
  const { household } = useHousehold();
  const { items, sections, stores, linesOf, storeName, reloadPrices } = market;
  const [mode, setMode] = useState<Mode>("todos");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [sectionId, setSectionId] = useState("");
  const [search, setSearch] = useState<{ item: GroceryItem; store: MarketStore } | null>(null);
  const { yesterday, todayStart } = useYesterday(household.id);
  const ref = useReference(household.id);
  // Base da diferença: o menor preço, um mercado ("loja:<id>") ou a nota escolhida
  const [against, setAgainst] = useState("menor");
  const [detail, setDetail] = useState<Shown | null>(null);

  const shown = useMemo(() => stores.filter((s) => !off.has(s.id)), [stores, off]);
  const ids = useMemo(() => shown.map((s) => s.id), [shown]);
  const lines = useMemo(() => new Map(linesOf(items.map((i) => ({ ...i, ...startQty(i) }))).map((l) => [l.id, l])), [items, linesOf]);
  const wasOf = (o: StoreOffer | undefined) => (o ? droppedFrom(o.product, yesterday, todayStart) : null);

  const rows = (() => {
    const order = new Map(sections.map((s, i) => [s.id, i]));
    const place = (i: GroceryItem) => order.get(i.section_id ?? "") ?? 99;
    let list = items.filter((i) => !sectionId || i.section_id === sectionId).sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name, "pt-BR"));
    if (mode === "diferenca") {
      const spread = new Map(list.map((i) => [i.id, equalSpread(lines.get(i.id), ids)]));
      list = list.filter((i) => spread.get(i.id)! > 0).sort((a, b) => spread.get(b.id)! - spread.get(a.id)!);
    }
    if (mode === "caiu") list = list.filter((i) => ids.some((id) => wasOf(lines.get(i.id)?.offers.get(id)) != null));
    return list;
  })();

  const cellOf = (item: GroceryItem, id: string) => {
    const offers = lines.get(item.id)?.offers;
    const offer = offers?.get(id);
    const status = statusOf(offer);
    const equal = ids.flatMap((s) => {
      const o = offers?.get(s);
      return o && statusOf(o) === "ok" ? [o.pay] : [];
    });
    const all = ids.flatMap((s) => {
      const o = offers?.get(s);
      return o ? [{ store: s, o }] : [];
    });
    const same = all.filter((x) => statusOf(x.o) === "ok");
    const cheapest = [...(same.length ? same : all)].sort((x, y) => x.o.pay - y.o.pay)[0];
    const base = against === "menor" ? cheapest?.o : offers?.get(against.slice(5));
    const signed = (diff: number, pct: number, per: string | null) => [`${diff > 0 ? "+" : "−"}${formatBRL(Math.abs(diff))}${per ? ` por ${per}` : ""}`, `${diff > 0 ? "+" : "−"}${formatPct(pct)}`];
    let diff: string[] = [];
    if (offer && against === "nota") {
      const c = againstReference(offer.product, ref.prices?.get(item.id));
      if (c) diff = c.direction === "same" ? ["Igual à nota"] : signed(c.diff, c.pct, null);
    } else if (offer && base) {
      const g = offer === base ? null : gapTo(offer.product, base.product);
      if (g && Math.abs(g.diff) >= 0.005) diff = signed(g.diff, g.pct, g.per);
      else if (against !== "menor") diff = [offer === base ? "Base" : "Mesmo preço"];
      else diff = [offer !== base ? "Mesmo preço" : all.some((x) => x.o.pay < offer.pay) ? "Menor igual" : "Menor preço"];
    }
    return { offer, status, diff, lowest: !!offer && status === "ok" && equal.length > 1 && offer.pay <= Math.min(...equal), was: wasOf(offer) };
  };
  const cell = (item: GroceryItem, store: MarketStore) => {
    const c = cellOf(item, store.id);
    if (!c.offer)
      return (
        <div className={`flex min-h-14 items-center rounded-[14px] border-2 bg-field px-2.5 ${STATUS_BORDER.out}`}>
          <button type="button" onClick={() => setSearch({ item, store })} className="flex min-h-11 w-full items-center gap-1.5 text-sm font-medium" aria-label={`Buscar ${item.name} no ${store.name}`}><Search className="size-4" aria-hidden /> Buscar</button>
        </div>
      );
    const { product } = c.offer;
    const notes = [c.status === "similar" ? "Similar" : null, c.was != null ? `Era ${formatBRL(c.was)}` : null, ...c.diff].filter((n) => n != null);
    return (
      <button type="button" onClick={() => setDetail({ item, product })} className={`flex min-h-14 w-full flex-col justify-center rounded-[14px] border-2 px-2.5 py-1.5 text-left ${STATUS_BORDER[c.status]} ${c.lowest ? "bg-lime" : "bg-field"}`} data-testid="cell" data-status={c.status} aria-label={`Ver ${item.name} no ${store.name}: ${[formatBRL(Number(product.last_price)), ...notes].join(", ")}`}>
        <span className="font-medium tabular-nums">{formatBRL(Number(product.last_price))}</span>
        {notes.map((n) => <span key={n} className="block text-[13px] tabular-nums">{n}</span>)}
      </button>
    );
  };
  const paidOf = (item: GroceryItem) => {
    const p = ref.prices?.get(item.id);
    return p ? { price: formatBRL(p.price), pack: packLabel(p.pack) } : null;
  };

  return (
    <div className="space-y-4 pb-8">
      <SavingsCard market={market} lists={lists} ids={ids} />

      <section className="card space-y-4 p-4 md:p-5" aria-label="Filtros">
        <Pills label="Mostrar" soft options={MODES} value={mode} onChange={setMode} />
        {stores.length > 0 && (
          <div role="group" aria-label="Supermercados" className="flex flex-wrap gap-2">
            {stores.map((s) => {
              const on = !off.has(s.id);
              return (
                <button key={s.id} type="button" aria-pressed={on} onClick={() => {
                  const next = new Set(off);
                  if (on) next.add(s.id);
                  else next.delete(s.id);
                  // Sempre fica pelo menos um mercado
                  if (next.size < stores.length) setOff(next);
                  if (on && against === `loja:${s.id}` && next.size < stores.length) setAgainst("menor");
                }} className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] px-3.5 text-sm font-medium ${on ? "border-foreground bg-field" : "border-foreground/50"}`}>
                  {on && <Check className="size-4" aria-hidden />} {s.name}
                </button>
              );
            })}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="nota-ref" className="label">Mostrar a diferença para</label>
            <select id="nota-ref" className="input" data-note={ref.refId} value={against === "nota" ? `nota:${ref.refId}` : against} onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith("nota:")) ref.setPicked(v.slice(5));
              setAgainst(v.startsWith("nota:") ? "nota" : v);
            }}>
              <option value="menor">Menor preço entre iguais</option>
              <optgroup label="Mercado">
                {shown.map((s) => <option key={s.id} value={`loja:${s.id}`}>{s.name}</option>)}
              </optgroup>
              {ref.notes.length > 0 && (
                <optgroup label="Preço pago na nota">
                  {ref.notes.map((n) => <option key={n.id} value={`nota:${n.id}`}>{n.store_name ?? "Nota"}, {formatDate(n.issued_at + "T12:00:00")}</option>)}
                </optgroup>
              )}
            </select>
          </div>
          <div>
            <label htmlFor="dep-comparar" className="label">Departamento</label>
            <select id="dep-comparar" className="input" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">Todos</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
      </section>

      <p className="text-sm text-muted">Fundo verde-limão: menor preço entre produtos iguais. Linha verde: produto igual. Linha amarela: similar, confira marca e peso. Linha vermelha: não encontrado. Toque em um preço para ver o produto como o mercado anuncia.</p>

      {market.loading || !market.pricesReady ? (
        <div className="h-60 animate-pulse rounded-[28px] bg-surface" />
      ) : !stores.length ? (
        <p>Escolha os supermercados da casa em Ajustes para comparar preços.</p>
      ) : !rows.length ? (
        <p role="status">{mode === "caiu" ? "Nenhum preço caiu nos mercados escolhidos." : mode === "diferenca" ? "Nenhum produto igual em dois mercados com preços diferentes." : "Nenhum produto neste departamento."}</p>
      ) : (
        <>
          <section className="card relative hidden overflow-x-auto px-3.5 py-3 lg:block" aria-label="Tabela de preços">
            <table className="w-full min-w-[46rem] border-collapse text-left">
              <thead>
                <tr className="text-sm text-muted">
                  <th scope="col" className="p-2 font-medium">Produto</th>
                  {ref.refId && <th scope="col" className="p-2 font-medium">Pago na nota</th>}
                  {shown.map((s) => <th key={s.id} scope="col" className="p-2 font-medium">{s.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => {
                  const paid = paidOf(i);
                  return (
                    <tr key={i.id} className="border-t border-border" data-testid="price-row">
                      <th scope="row" className="min-w-36 p-2 font-medium break-words">{i.name}<span className="block text-sm font-normal text-muted">{describe(i)}</span></th>
                      {ref.refId && <td className="p-2 tabular-nums">{paid ? <>{paid.price}<span className="block text-sm text-muted">{paid.pack}</span></> : <span className="text-sm text-muted">Não tem</span>}</td>}
                      {shown.map((s) => <td key={s.id} className="min-w-28 px-1 py-2">{cell(i, s)}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <ul className="space-y-3 lg:hidden">
            {rows.map((i) => {
              const paid = paidOf(i);
              return (
                <li key={i.id} className="card space-y-2.5 p-4" data-testid="price-card">
                  <div className="flex justify-between gap-3">
                    <span className="min-w-0"><span className="block font-medium break-words">{i.name}</span><span className="block text-sm break-words text-muted">{describe(i)}</span></span>
                    {paid && <span className="shrink-0 text-right text-sm tabular-nums">Pago<br />{paid.price}</span>}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {shown.map((s) => <div key={s.id} className="flex min-w-0 flex-col gap-1 text-sm"><span>{s.name}</span>{cell(i, s)}</div>)}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <ProductDetail shown={detail} storeName={storeName} onClose={() => setDetail(null)} />
      <Sheet open={!!search} title={search ? `Buscar no ${search.store.name}` : "Buscar"} onClose={() => setSearch(null)}>
        {search && <FindProduct item={search.item} store={search.store} onDone={() => { setSearch(null); reloadPrices(); }} />}
      </Sheet>
      <span className="sr-only" aria-live="polite">{count(rows.length, "produto", "produtos")} em {ids.map(storeName).join(", ")}</span>
    </div>
  );
}

/** Quanto a casa economiza ao dividir uma lista em até três mercados. */
function SavingsCard({ market, lists, ids }: { market: Market; lists: ReturnType<typeof useLists>; ids: string[] }) {
  const { household } = useHousehold();
  const [picked, setPicked] = useState<string | null>(null);
  const [similar, setSimilar] = useState(false);
  const list = lists.lists.find((l) => l.id === picked) ?? lists.active;
  const { rows } = useListLines(household.id, list?.id ?? null);
  const { items, linesOf, storeName } = market;
  const lines = useMemo(() => {
    const by = new Map((rows ?? []).map((r) => [r.item_id, r]));
    return linesOf(items.filter((i) => by.has(i.id)).map((i) => ({ ...i, quantity: by.get(i.id)!.quantity ?? i.quantity, unit: by.get(i.id)!.unit ?? i.unit })));
  }, [rows, items, linesOf]);
  const s = useMemo(() => splitSavings(lines, ids, list?.base_store_id ?? null, similar), [lines, ids, list?.base_store_id, similar]);
  if (!list) return null;
  return (
    <section className="card space-y-3 bg-sage p-5" aria-label="Economia ao dividir a lista" data-testid="savings">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          {lists.lists.length > 1 ? (
            <div>
              <label htmlFor="lista-economia" className="label font-normal">Dividindo a lista</label>
              <select id="lista-economia" className="input w-auto max-w-full" value={list.id} onChange={(e) => setPicked(e.target.value)}>
                {lists.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          ) : (
            <h2 className="text-sm font-normal">Dividindo a lista {list.name}</h2>
          )}
          <p className="headline pt-1 text-4xl tabular-nums" data-testid="saved">{!s.counted ? "Sem preços para comparar" : s.saved >= 0.01 ? `Economia de ${formatBRL(s.saved)}` : "Sem economia ao dividir"}</p>
          <p className="text-sm">{!lines.length ? "A lista está vazia." : s.base && `Contando ${s.counted} ${lines.length === 1 ? "do único produto" : `dos ${lines.length} produtos`} da lista, os que têm preço no ${storeName(s.base)}.`}</p>
        </div>
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
          <input type="checkbox" className="size-5.5 accent-[var(--foreground)]" checked={similar} onChange={(e) => setSimilar(e.target.checked)} /> Contar similares
        </label>
      </div>
      {s.counted > 0 && (
        <ul>
          {s.combos.map((c) => (
            <li key={c.stores.join()} className="flex justify-between gap-3 border-t border-foreground/15 py-2.5">
              <span>{c.stores.length === 1 ? `Tudo no ${storeName(c.stores[0])}` : c.stores.map(storeName).join(" + ")}</span>
              <span className="font-medium tabular-nums">{formatBRL(c.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Procura no site do mercado um produto para entrar na comparação como similar. */
function FindProduct({ item, store, onDone }: { item: GroceryItem; store: MarketStore; onDone: () => void }) {
  const [name, setName] = useState([item.name, item.variety].filter(Boolean).join(" "));
  const [brand, setBrand] = useState(item.preferred_brand ?? "");
  const [weight, setWeight] = useState(packLabel(packOf(item)));
  const [results, setResults] = useState<PriceCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(e: React.FormEvent) {
    e.preventDefault();
    const query = [name, brand, weight].map((x) => x.trim()).filter(Boolean).join(" ");
    if (query.length < 2) return setError("Escreva o produto que você procura.");
    setBusy(true);
    setError("");
    try {
      setResults((await callPrices({ action: "search", householdId: item.household_id, storeId: store.id, query })).results as PriceCandidate[]);
    } catch (e2) {
      setError((e2 as Error).message);
    }
    setBusy(false);
  }
  async function use(c: PriceCandidate) {
    setBusy(true);
    const e = await linkProduct(item, store.id, store.location, c, true);
    setBusy(false);
    if (e) setError(e.code === "23505" ? "Este produto já está na comparação." : ptError(e));
    else onDone();
  }
  return (
    <div className="space-y-4" data-sheet-own>
      <p className="text-sm text-muted">Pode ser outra marca, tipo ou peso. O que você escolher entra na comparação como similar.</p>
      <form className="grid grid-cols-2 gap-3" onSubmit={run}>
        <div className="col-span-2"><label htmlFor="fp-nome" className="label">Produto</label><input id="fp-nome" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label htmlFor="fp-marca" className="label">Marca</label><input id="fp-marca" className="input" value={brand} onChange={(e) => setBrand(e.target.value)} /></div>
        <div><label htmlFor="fp-peso" className="label">Peso</label><input id="fp-peso" className="input" value={weight} onChange={(e) => setWeight(e.target.value)} /></div>
        <button type="submit" disabled={busy} className="btn-primary col-span-2 min-h-12"><Search className="size-4" aria-hidden /> {busy ? "Buscando…" : "Buscar no site"}</button>
      </form>
      {error && <p role="alert" className="alert-error">{error}</p>}
      {results?.length === 0 && !busy && <p role="status" className="text-sm">Nada encontrado. Tente sem a marca ou sem o peso.</p>}
      {!!results?.length && (
        <ul className="space-y-2" aria-label={`Produtos no ${store.name}`}>
          {results.map((c) => {
            const u = unitPrice(c.price, c.pack);
            return (
              <li key={c.externalId} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-2.5">
                <Photo url={c.imageUrl} name={c.name} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block break-words">{c.name}</span>
                  <span className="font-medium tabular-nums">{c.price != null && c.available ? formatBRL(c.price) : "Indisponível"}</span>
                  {u && <span className="text-muted"> {formatBRL(u.value)}/{u.per}</span>}
                </span>
                <button type="button" disabled={busy || c.price == null || !c.available} onClick={() => use(c)} className="btn-secondary shrink-0 px-4 text-sm" aria-label={`Usar ${c.name}`}>Usar</button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
