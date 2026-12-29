"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronRight, Minus, Plus, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty } from "@/lib/format";
import { guessSection, parseQuickAdd, sectionTone } from "@/lib/grocery";
import { filterCatalog, startQty, stepQty } from "@/lib/catalog";
import { compareWithPaid, formatPct, productLabel } from "@/lib/prices";
import { effectivePack, soldByKg, soldByUnit } from "../../../../supabase/functions/_shared/prices/match";
import { hasBrand } from "../../../../supabase/functions/_shared/prices/lineup";
import { cartLines, splitCart, storeReference, storeSpread, storeTotals, type CartSplit, type Spread, type StoreReference, type StoreTotal } from "@/lib/store-cart";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import type { GroceryItem, GroceryList, GrocerySection, StoreProduct } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { Sheet } from "@/components/sheet";
import { NewList } from "./lists-bar";
import type { ListCounts } from "./use-lists";
import { PricePanel } from "./price-panel";
import { RowPrice } from "./row-price";
import { ScrollRow } from "./scroll-row";
import { usePrices, type ItemPrices } from "./use-prices";

type Line = { quantity: number | null; unit: string | null; store_id?: string | null };
type Filter = "todos" | "sempre" | "queda" | "fora" | "melhor" | "outro" | "sem" | "diferenca";
/** Os filtros de preço falam do mercado de referência; sem ele, vale o menor preço da casa. */
const filtersFor = (store: string | null): { id: Filter; label: string }[] => [
  { id: "todos", label: "Todos" },
  ...(store
    ? [
        { id: "melhor" as const, label: `Mais barato no ${store}` },
        { id: "outro" as const, label: "Mais barato em outro" },
      ]
    : []),
  { id: "diferenca", label: "Maior diferença" },
  { id: "queda", label: "Preço caiu" },
  { id: "sempre", label: "Comprados sempre" },
  { id: "fora", label: "Ainda não escolhidos" },
  { id: "sem", label: store ? `Sem preço no ${store}` : "Sem preço" },
];
type ListsApi = {
  lists: GroceryList[];
  counts: ListCounts;
  active: GroceryList | null;
  setActive: (id: string) => void;
  create: (name: string) => Promise<string | null>;
  createList: (name: string) => Promise<{ list: GroceryList | null; error: string | null }>;
  setBaseStore: (id: string, storeId: string) => Promise<string | null>;
};

const tag = () => Math.random().toString(36).slice(2, 8);

/**
 * Tela inicial do Mercado: todos os produtos da casa, abertos sem lista nenhuma. O − / + monta uma seleção
 * (guardada neste aparelho) que vira lista no fim, ou muda direto a lista escolhida no topo.
 * Cada toque aparece na hora; a gravação vai por trás (a última quantidade de cada produto, depois de uma pausa curta).
 */
export function ProductsView({ api, targetId, onTarget, onOpenList }: { api: ListsApi; targetId: string | null; onTarget: (id: string | null) => void; onOpenList: (id: string) => void }) {
  const { household } = useHousehold();
  const target = useMemo(() => api.lists.find((l) => l.id === targetId) ?? null, [api.lists, targetId]);
  const listId = target?.id ?? null;
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [listLines, setLines] = useState<Map<string, Line>>(new Map());
  const [draft, setDraft] = useState<Map<string, Line>>(new Map());
  const lines = listId ? listLines : draft;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("todos");
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState(false);
  const [open, setOpen] = useState<GroceryItem | null>(null);
  const [adding, setAdding] = useState(false);
  const { byItem: prices, stores, reload } = usePrices(household.id);

  // O que já está gravado na lista (para saber se é inclusão ou só troca de quantidade)
  const onServer = useRef<Set<string>>(new Set());
  // Quantidades tocadas e ainda não gravadas: valem por cima do que chega do servidor
  const pending = useRef<Map<string, Line | null>>(new Map());
  // Resposta atrasada de uma lista não pode cair na outra
  const current = useRef<string | null>(null);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const loadLinesRef = useRef<(() => void) | null>(null);
  const commitRef = useRef<((id: string) => void) | null>(null);

  const catalogKey = `produtos:${household.id}`;

  const loadCatalog = useCallback(async () => {
    const supabase = createClient();
    const [s, i] = await Promise.all([
      supabase.from("grocery_sections").select("*").eq("household_id", household.id).order("position"),
      supabase.from("grocery_items").select("*").eq("household_id", household.id).order("name"),
    ]);
    if (s.error || i.error) {
      if (!readScreen(catalogKey)) setError(ptError(s.error ?? i.error));
      setLoading(false);
      return;
    }
    setSections((s.data ?? []) as GrocerySection[]);
    setItems((i.data ?? []) as GroceryItem[]);
    setLoading(false);
    writeScreen(catalogKey, { sections: s.data, items: i.data });
  }, [household.id, catalogKey]);

  const loadLines = useCallback(async () => {
    if (!listId) return;
    const { data, error: e } = await createClient()
      .from("grocery_list_items")
      .select("item_id, quantity, unit, store_id")
      .eq("list_id", listId)
      .eq("on_list", true);
    if (e || current.current !== listId) return;
    const next = new Map<string, Line>();
    onServer.current = new Set();
    for (const r of (data ?? []) as ({ item_id: string } & Line)[]) {
      next.set(r.item_id, { quantity: r.quantity, unit: r.unit, store_id: r.store_id });
      onServer.current.add(r.item_id);
    }
    for (const [id, want] of pending.current) {
      if (want) next.set(id, want);
      else next.delete(id);
    }
    setLines(next);
    writeScreen(`linhas:${listId}`, [...next]);
  }, [listId]);

  // Abre na hora com a cópia do aparelho
  useEffect(() => {
    const snap = readScreen<{ sections: GrocerySection[]; items: GroceryItem[] }>(catalogKey);
    if (!snap) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
    setSections(snap.sections ?? []);
    setItems(snap.items ?? []);
    setLoading(false);
  }, [catalogKey]);

  useEffect(() => {
    current.current = listId;
    if (!listId) return;
    const snap = readScreen<[string, Line][]>(`linhas:${listId}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
    setLines(new Map(snap ?? []));
    pending.current = new Map();
    loadLines();
  }, [listId, loadLines]);

  // Seleção ainda sem lista, guardada neste aparelho
  const draftKey = `selecao:${household.id}`;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage ao abrir
    setDraft(new Map(readScreen<[string, Line][]>(draftKey) ?? []));
  }, [draftKey]);
  function saveDraft(next: Map<string, Line>) {
    setDraft(next);
    writeScreen(draftKey, [...next]);
  }

  // Mercado de referência dos preços, lembrado neste aparelho; nulo = menor preço
  const refKey = `referencia:${household.id}`;
  const [wantedRef, setWantedRef] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage ao abrir
    setWantedRef(readScreen<string>(refKey));
  }, [refKey]);
  function chooseRef(id: string | null) {
    setWantedRef(id);
    writeScreen(refKey, id);
    if (filter === "melhor" || filter === "outro" || filter === "sem") setFilter("todos");
  }
  const allLines = useMemo(() => cartLines(items.map((i) => ({ ...i, ...startQty(i) })), (id) => prices.get(id)?.products ?? []), [items, prices]);
  const refStores = useMemo(() => storeTotals(allLines), [allLines]);
  const ref = refStores.some((s) => s.storeId === wantedRef) ? wantedRef : null;
  const low = useMemo(() => new Map(allLines.map((l) => [l.id, storeReference(l, null)])), [allLines]);
  const [onlySame, setOnlySame] = useState(false);
  const spreads = useMemo(() => new Map(allLines.map((l) => [l.id, storeSpread(l)])), [allLines]);
  // Na mesma marca, o preço mostrado é o menor dela, não o do mercado de referência
  const sameSpreads = useMemo(() => new Map(allLines.map((l) => {
    const spread = storeSpread(l, true);
    return [l.id, spread && { spread, at: storeReference(l, spread.low) }];
  })), [allLines]);
  const refs = useMemo(() => (ref ? new Map(allLines.map((l) => [l.id, storeReference(l, ref)])) : low), [allLines, ref, low]);

  // Carga + tempo real (outro celular mexendo na mesma lista ou no catálogo)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    loadCatalog();
    const supabase = createClient();
    let tc: ReturnType<typeof setTimeout> | null = null;
    let tl: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`produtos:${household.id}:${tag()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_items", filter: `household_id=eq.${household.id}` }, () => {
        if (tc) clearTimeout(tc);
        tc = setTimeout(loadCatalog, 800);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "grocery_list_items", filter: `household_id=eq.${household.id}` }, () => {
        if (tl) clearTimeout(tl);
        tl = setTimeout(() => loadLinesRef.current?.(), 800);
      })
      .subscribe();
    return () => {
      if (tc) clearTimeout(tc);
      if (tl) clearTimeout(tl);
      supabase.removeChannel(channel);
    };
  }, [household.id, loadCatalog]);
  useEffect(() => {
    loadLinesRef.current = loadLines;
  }, [loadLines]);

  // Saindo da tela: grava o que ainda estava esperando
  useEffect(() => {
    const t = timers.current;
    return () => {
      for (const [id, timer] of t) {
        clearTimeout(timer);
        commitRef.current?.(id);
      }
    };
  }, []);

  const commit = useCallback(
    async (itemId: string) => {
      timers.current.delete(itemId);
      if (!listId || !pending.current.has(itemId)) return;
      const want = pending.current.get(itemId) ?? null;
      const waiting = pending.current;
      const saved = onServer.current;
      const supabase = createClient();
      let err;
      if (!want) {
        ({ error: err } = await supabase
          .from("grocery_list_items")
          .update({ on_list: false, checked: false, checked_at: null })
          .eq("list_id", listId)
          .eq("item_id", itemId));
        if (!err) saved.delete(itemId);
      } else if (saved.has(itemId)) {
        // Já está na lista: muda só a quantidade (não tira do carrinho quem já pegou)
        ({ error: err } = await supabase.from("grocery_list_items").update({ quantity: want.quantity, unit: want.unit }).eq("list_id", listId).eq("item_id", itemId));
      } else {
        ({ error: err } = await supabase
          .from("grocery_list_items")
          .upsert(
            { list_id: listId, item_id: itemId, household_id: household.id, on_list: true, checked: false, checked_at: null, quantity: want.quantity, unit: want.unit },
            { onConflict: "list_id,item_id" },
          ));
        if (!err) saved.add(itemId);
      }
      // Só limpa se ninguém tocou de novo enquanto gravava
      if (waiting.get(itemId) === want) waiting.delete(itemId);
      if (err) {
        waiting.delete(itemId);
        setError(ptError(err));
        loadLines();
      }
    },
    [listId, household.id, loadLines],
  );
  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);

  function setQty(item: GroceryItem, dir: 1 | -1) {
    const cur = lines.get(item.id);
    let next: Line | null;
    if (!cur) {
      if (dir < 0) return;
      next = startQty(item);
    } else {
      const q = stepQty(cur.quantity ?? 1, cur.unit, dir);
      next = q > 0 ? { ...cur, quantity: q } : null;
    }
    put(item, next);
  }

  function put(item: GroceryItem, next: Line | null) {
    const m = new Map(lines);
    if (next) m.set(item.id, next);
    else m.delete(item.id);
    if (!listId) return saveDraft(m);
    setLines(m);
    pending.current.set(item.id, next);
    const old = timers.current.get(item.id);
    if (old) clearTimeout(old);
    timers.current.set(item.id, setTimeout(() => commit(item.id), 450));
  }

  /** Grava já o que esperava a pausa entre toques (antes de trocar de lista ou de tela). */
  function flushAll() {
    for (const [id, timer] of [...timers.current]) {
      clearTimeout(timer);
      commit(id);
    }
  }

  function choose(id: string | null) {
    flushAll();
    if (id) api.setActive(id);
    onTarget(id);
  }

  async function addDraftTo(id: string): Promise<string | null> {
    if (draft.size) {
      const rows = [...draft].filter(([id]) => items.some((i) => i.id === id)).map(([item_id, l]) => ({ list_id: id, item_id, household_id: household.id, on_list: true, checked: false, checked_at: null, quantity: l.quantity, unit: l.unit }));
      const { error: e } = await createClient().from("grocery_list_items").upsert(rows, { onConflict: "list_id,item_id" });
      if (e) return ptError(e);
      saveDraft(new Map());
    }
    setSaving(false);
    setSummary(false);
    choose(id);
    return null;
  }

  async function createFromDraft(name: string): Promise<string | null> {
    const { list, error: e } = await api.createList(name);
    if (!list) return e;
    // A lista nova já começa no mercado de referência (dá para trocar em Preços)
    if (ref) await api.setBaseStore(list.id, ref);
    const failed = await addDraftTo(list.id);
    return failed ? `A lista foi criada, mas os produtos não entraram: ${failed} Toque nela abaixo para tentar de novo.` : null;
  }

  /** Produto que a casa ainda não tem: entra no catálogo e na lista de uma vez. */
  async function addNew() {
    const p = parseQuickAdd(query);
    if (!p.name || adding) return;
    setAdding(true);
    if (!target) {
      // Sem lista: entra só no catálogo e na seleção
      const { data, error: e } = await createClient()
        .from("grocery_items")
        .insert({ household_id: household.id, name: p.name, section_id: guessSection(p.name, sections), quantity: p.quantity, unit: p.unit, on_list: false })
        .select()
        .single();
      setAdding(false);
      if (e) return setError(ptError(e));
      const row = data as GroceryItem;
      setItems((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]));
      saveDraft(new Map(draft).set(row.id, { quantity: p.quantity ?? 1, unit: p.unit }));
      setQuery("");
      return;
    }
    const { data, error: e } = await createClient().rpc("add_grocery_item_to_list", {
      p_list: target.id,
      p_name: p.name,
      p_section: guessSection(p.name, sections),
      p_quantity: p.quantity,
      p_unit: p.unit,
    });
    setAdding(false);
    if (e) return setError(ptError(e));
    const row = data as GroceryItem;
    setItems((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]));
    setLines((prev) => new Map(prev).set(row.id, { quantity: p.quantity ?? row.quantity ?? 1, unit: p.unit ?? row.unit }));
    onServer.current.add(row.id);
    setQuery("");
  }

  const storeName = (id: string) => stores.get(id)?.name ?? "Loja";
  const matches = useMemo(() => {
    const often = (i: GroceryItem) => i.is_staple || (prices.get(i.id)?.bought ?? 0) >= 2 || i.times_added >= 3;
    return {
      todos: () => true,
      sempre: often,
      queda: (i: GroceryItem) => comparisonOf(i, prices.get(i.id), refs.get(i.id), !!ref)?.direction === "down",
      melhor: (i: GroceryItem) => !!refs.get(i.id)?.isLowest,
      outro: (i: GroceryItem) => !!refs.get(i.id)?.cheaper,
      sem: (i: GroceryItem) => (ref ? !refs.get(i.id)?.offer : !prices.get(i.id)?.best),
      fora: (i: GroceryItem) => !lines.has(i.id),
      diferenca: (i: GroceryItem) => !!spreads.get(i.id),
    } satisfies Record<Filter, (i: GroceryItem) => boolean>;
  }, [prices, lines, refs, ref, spreads]);
  const ranked = filter === "diferenca";
  const filters = filtersFor(ref ? storeName(ref) : null);
  const found = useMemo(() => filterCatalog(items, query, sectionId), [items, query, sectionId]);
  const counts = useMemo(() => Object.fromEntries((Object.keys(matches) as Filter[]).map((id) => [id, found.filter(matches[id]).length])) as Record<Filter, number>, [found, matches]);
  const sameCount = useMemo(() => found.filter((i) => sameSpreads.get(i.id)).length, [found, sameSpreads]);
  const same = ranked && onlySame && sameCount > 0;
  const visible = useMemo(() => found.filter((i) => (same ? !!sameSpreads.get(i.id) : matches[filter](i))), [found, matches, filter, same, sameSpreads]);
  const spreadOf = useCallback((id: string) => (same ? sameSpreads.get(id)?.spread : spreads.get(id)) ?? null, [same, sameSpreads, spreads]);
  const groups = useMemo(() => {
    // Maior diferença é um ranking: uma lista só, sem separar por setor
    if (filter === "diferenca") return [{ section: null as GrocerySection | null, items: [...visible].sort((a, b) => (spreadOf(b.id)?.diff ?? 0) - (spreadOf(a.id)?.diff ?? 0)) }];
    const bySection = new Map<string | null, GroceryItem[]>();
    for (const i of visible) {
      const key = sections.some((s) => s.id === i.section_id) ? i.section_id : null;
      bySection.set(key, [...(bySection.get(key) ?? []), i]);
    }
    const out = sections.filter((s) => bySection.has(s.id)).map((s) => ({ section: s as GrocerySection | null, items: bySection.get(s.id)! }));
    if (bySection.has(null)) out.push({ section: null, items: bySection.get(null)! });
    return out;
  }, [visible, sections, filter, spreadOf]);

  const chosenItems = useMemo(
    () => items.filter((i) => lines.has(i.id)).map((i) => ({ ...i, quantity: lines.get(i.id)!.quantity ?? 1, unit: lines.get(i.id)!.unit })),
    [items, lines],
  );
  const base = target ? target.base_store_id : ref;
  const selection = useMemo<Selection>(() => {
    const cart = cartLines(chosenItems, (id) => prices.get(id)?.products ?? []);
    const choices = new Map([...lines].flatMap(([id, l]) => (l.store_id ? [[id, l.store_id] as const] : [])));
    return { split: splitCart(cart, { base, choices }), totals: storeTotals(cart) };
  }, [chosenItems, prices, lines, base]);
  const parsed = parseQuickAdd(query);
  const exact = parsed.name && items.some((i) => i.name.toLowerCase() === parsed.name.toLowerCase());

  const shown = (
    <SelectionPanel
      title={target?.name ?? "Seleção sem lista"}
      items={chosenItems}
      lines={lines}
      total={selection}
      storeName={storeName}
      onRemove={(item) => put(item, null)}
    >
      {target ? (
        <>
          <Link href={`/mercado/precos?lista=${target.id}`} onClick={flushAll} className="btn-primary w-full" data-testid="compare-list">Escolher os mercados</Link>
          <button type="button" onClick={() => onOpenList(target.id)} className="btn-secondary w-full" data-testid="open-target-list">Abrir a lista</button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => { setSummary(false); setSaving(true); }} className="btn-primary w-full" data-testid="save-selection">Criar lista com {plural(lines.size)}</button>
          <button type="button" onClick={() => saveDraft(new Map())} className="btn-ghost w-full">Limpar seleção</button>
        </>
      )}
    </SelectionPanel>
  );

  return (
    <div className="grid grid-cols-1 items-start gap-6 pb-40 md:pb-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {/* Em qual lista os produtos entram; "Sem lista" só mostra e guarda a seleção neste aparelho */}
        <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0" aria-label="Lista em montagem" data-testid="target-list">
          {[{ id: null as string | null, name: "Sem lista", n: draft.size }, ...api.lists.map((l) => ({ id: l.id as string | null, name: l.name, n: api.counts.get(l.id)?.total ?? 0 }))].map((t) => {
            const on = (target?.id ?? null) === t.id;
            return (
              <button key={t.id ?? "sem"} type="button" onClick={() => choose(t.id)} aria-pressed={on} className={`chip min-h-11 shrink-0 ${on ? "border-transparent bg-foreground text-background" : "bg-surface"}`}>
                {t.name}
                {t.n > 0 && <span className="text-xs opacity-70 tabular-nums">{on ? lines.size : t.n}</span>}
              </button>
            );
          })}
          <button type="button" onClick={() => setSaving(true)} className="chip min-h-11 shrink-0 bg-surface" data-testid="new-list-from-products">
            <Plus className="size-4" aria-hidden /> Nova lista
          </button>
        </nav>
        <p className="text-sm text-muted">
          {target ? `O que você adicionar ou tirar muda a lista ${target.name}.` : "Escolha os produtos à vontade e crie a lista no fim."}
        </p>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !exact && parsed.name && addNew()}
            placeholder="Buscar ou adicionar produto"
            aria-label="Buscar produto"
            className="input min-h-12 w-full pl-11"
            data-testid="product-search"
          />
          {query && (
            <button onClick={() => setQuery("")} className="btn-ghost absolute top-1/2 right-1 size-10 -translate-y-1/2 px-0" aria-label="Limpar busca">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>

        {refStores.length > 1 && (
          <div className="space-y-2">
            <p className="text-sm text-muted" id="ref-label">Preço de referência</p>
            <ScrollRow aria-labelledby="ref-label" data-testid="price-reference">
              {[{ id: null as string | null, label: "Menor preço", n: null as number | null }, ...refStores.map((s) => ({ id: s.storeId as string | null, label: storeName(s.storeId), n: s.covered as number | null }))].map((o) => (
                <button key={o.id ?? "menor"} type="button" onClick={() => chooseRef(o.id)} aria-pressed={ref === o.id} className={`chip min-h-11 shrink-0 ${ref === o.id ? "border-transparent bg-accent text-accent-fg" : "bg-surface"}`}>
                  {o.label} {o.n != null && <span className="text-xs opacity-70 tabular-nums" aria-label={`${plural(o.n)} com preço`}>{o.n}</span>}
                </button>
              ))}
            </ScrollRow>
          </div>
        )}

        <ScrollRow aria-label="Mostrar">
          {sections.length > 0 && (
            <select className="chip min-h-11 shrink-0 bg-transparent" value={sectionId ?? ""} onChange={(e) => setSectionId(e.target.value || null)} aria-label="Filtrar por setor">
              <option value="">Todos os setores</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          {filters.filter((f) => f.id === "todos" || f.id === filter || counts[f.id] > 0).map((f) => (
            <button key={f.id} type="button" onClick={() => setFilter(f.id)} aria-pressed={filter === f.id} className={`chip min-h-11 shrink-0 ${filter === f.id ? "border-transparent bg-foreground text-background" : ""}`} data-testid={`filter-${f.id}`}>
              {f.label} <span className="text-xs opacity-70 tabular-nums">{counts[f.id]}</span>
            </button>
          ))}
        </ScrollRow>

        {error && (
          <p role="alert" className="rounded-2xl bg-peach px-4 py-3 text-sm">
            {error}{" "}
            <button onClick={() => setError("")} className="underline">
              Fechar
            </button>
          </p>
        )}

        {parsed.name && !exact && (
          <button onClick={addNew} disabled={adding} className="card flex min-h-14 w-full items-center gap-3 bg-surface px-4 text-left" data-testid="add-new-product">
            <Plus className="size-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              {adding ? "Adicionando…" : <>Adicionar “{parsed.name}”{parsed.quantity ? ` (${formatQty(parsed.quantity, parsed.unit)})` : ""} {target ? `em ${target.name}` : "aos produtos"}</>}
            </span>
          </button>
        )}

        {loading ? (
          <div className="h-60 animate-pulse rounded-[28px] bg-surface" />
        ) : items.length === 0 ? (
          <p className="card bg-surface p-6 text-sm text-muted">Ainda não há produtos. Escreva o nome de um produto na busca para adicionar o primeiro.</p>
        ) : visible.length === 0 && !parsed.name ? (
          <p className="p-4 text-sm text-muted">
            Nenhum produto com estes filtros.{" "}
            <button type="button" className="underline" onClick={() => { setFilter("todos"); setSectionId(null); }}>Ver todos</button>
          </p>
        ) : (
          groups.map(({ section, items: rows }) => (
            <section key={section?.id ?? "sem"} className="card overflow-hidden bg-surface" aria-label={ranked ? "Maior diferença entre mercados" : (section?.name ?? "Sem setor")}>
              <h2 className="flex items-center gap-2 px-4 pt-4 pb-1 font-medium">
                {!ranked && <span className="size-2 rounded-full" style={{ background: sectionTone(section?.position).dot }} aria-hidden />}
                {ranked ? "Maior diferença entre mercados" : (section?.name ?? "Sem setor")}
              </h2>
              {ranked && (
                <div className="space-y-3 px-4 pb-3">
                  <p className="text-xs text-muted">
                    Quanto muda entre o mercado mais barato e o mais caro, na mesma quantidade.
                    {same && " O preço à direita é o menor dessa marca."}
                  </p>
                  {sameCount > 0 && (
                    <button type="button" onClick={() => setOnlySame(!onlySame)} aria-pressed={same} className={`chip min-h-11 ${same ? "border-transparent bg-foreground text-background" : ""}`} data-testid="only-same-brand">
                      Só mesma marca <span className="text-xs opacity-70 tabular-nums">{sameCount}</span>
                    </button>
                  )}
                </div>
              )}
              <ul className="divide-y divide-foreground/5">
                {rows.map((item) => (
                  <ProductRow key={item.id} item={item} line={lines.get(item.id)} info={prices.get(item.id)} reference={same ? null : ref} at={same ? sameSpreads.get(item.id)?.at : refs.get(item.id)} low={low.get(item.id)} storeName={storeName} spread={ranked ? spreadOf(item.id) : null} tone={sectionTone(ranked ? sections.find((s) => s.id === item.section_id)?.position : section?.position).fill} onStep={(dir) => setQty(item, dir)} onOpen={() => setOpen(item)} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      <aside className="sticky top-4 hidden lg:block" aria-label="Produtos escolhidos">
        {lines.size > 0 ? shown : (
          <div className="card space-y-2 p-5 text-sm">
            <p className="text-lg font-medium tracking-[-0.02em]">{target ? target.name : "Nada escolhido ainda"}</p>
            <p className="text-muted">Toque no + de um produto. Aqui aparece quanto a compra custa em cada mercado.</p>
          </div>
        )}
      </aside>

      {/* No celular, o resumo fica à mão e abre com um toque */}
      {lines.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 bg-background px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+5.75rem)] md:sticky md:px-0 md:pb-4 lg:hidden">
          <button type="button" onClick={() => setSummary(true)} className="flex min-h-14 w-full items-center gap-3 rounded-full bg-accent px-5 text-left text-accent-fg" data-testid="open-summary">
            <span className="min-w-0 flex-1 truncate text-sm">
              <span className="font-medium">{plural(lines.size)}</span>
              {selection.split.base ? ` · ${formatBRL(selection.split.total)}` : ""}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-sm font-medium">
              {target ? "Ver resumo" : "Criar lista"} <ChevronRight className="size-4" aria-hidden />
            </span>
          </button>
        </div>
      )}

      <Sheet open={summary} title="Produtos escolhidos" onClose={() => setSummary(false)}>
        {shown}
      </Sheet>
      <Sheet open={saving} title="Nova lista" onClose={() => setSaving(false)}>
        <SaveSelection count={draft.size} lists={api.lists} onCreate={createFromDraft} onAddTo={addDraftTo} />
      </Sheet>
      <Sheet open={!!open} title={open?.name ?? "Produto"} onClose={() => { setOpen(null); loadCatalog(); reload(); }}>
        {open && <PricePanel item={open} last={lastPaid(prices.get(open.id))} />}
      </Sheet>
    </div>
  );
}

const plural = (n: number) => `${n} ${n === 1 ? "produto" : "produtos"}`;
const lastPaid = (i: ItemPrices | undefined) => (i?.paid ? { price_paid: i.paid.price, purchased_at: i.paid.at, store_name: i.paid.store, quantity: null, unit: null, pack_qty: i.paid.pack?.qty ?? null, pack_unit: i.paid.pack?.unit ?? null } : null);

/** Última compra contra o preço mostrado; preço do quilo se compara com o que se pagou por quilo. */
function comparisonOf(item: GroceryItem, info: ItemPrices | undefined, at: StoreReference | undefined, chosen: boolean) {
  const p = at?.offer?.product;
  if (!p) return chosen ? null : (info?.comparison ?? null);
  const pack = soldByKg(p.name) ? effectivePack(p, item.name).pack : null;
  return compareWithPaid(pack ? { ...p, pack_qty: pack.qty, pack_unit: pack.unit } : p, info?.paid ?? null);
}
const perOf = (p: StoreProduct) => (soldByKg(p.name) ? "kg" : soldByUnit(p.name) ? "un" : undefined);

/** Um produto: o +, a foto, o que é, como o preço se compara e, em destaque no fim, o preço (menor ou do mercado de referência). */
function ProductRow({ item, line, info, reference, at, low, spread, storeName, tone, onStep, onOpen }: { item: GroceryItem; line: Line | undefined; info: ItemPrices | undefined; reference: string | null; at: StoreReference | undefined; low: StoreReference | undefined; spread?: Spread | null; storeName: (id: string) => string; tone: string; onStep: (dir: 1 | -1) => void; onOpen: () => void }) {
  // Sem preço no mercado de referência, a foto e o nome vêm do menor preço
  const lowest = low?.offer?.product ?? info?.best;
  const shown = at?.offer?.product ?? lowest;
  const cmp = comparisonOf(item, info, at, !!reference);
  const detail = (shown ? productLabel(shown) : "") || [item.preferred_brand, item.variety].filter(Boolean).join(" · ");
  const usual = item.preferred_brand || info?.paid?.brand;
  const differs = !!shown?.brand && !!usual && !hasBrand(shown, { product: item.name, brand: usual });
  return (
    <li className={`flex min-h-18 items-center gap-3 px-4 py-2.5 ${line ? "bg-surface-2" : ""}`} data-testid="product-row">
      {/* O + fica sempre no mesmo lugar; ao escolher, a quantidade e o − aparecem abaixo dele */}
      {line ? (
        <div className="flex w-11 shrink-0 flex-col items-center rounded-full bg-foreground text-background">
          <button type="button" onClick={() => onStep(1)} className="flex size-11 items-center justify-center" aria-label={`Aumentar ${item.name}`}>
            <Plus className="size-5" aria-hidden />
          </button>
          <span className="w-full px-0.5 text-center text-xs leading-tight font-medium tabular-nums" aria-live="polite">
            {formatQty(line.quantity ?? 1, line.unit)}
          </span>
          <button type="button" onClick={() => onStep(-1)} className="flex size-11 items-center justify-center" aria-label={`Diminuir ${item.name}`}>
            <Minus className="size-4" aria-hidden />
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => onStep(1)} className="btn-ghost size-11 shrink-0 rounded-full border border-foreground/15 px-0" aria-label={`Adicionar ${item.name}`}>
          <Plus className="size-5" aria-hidden />
        </button>
      )}
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Ver preços de ${item.name}`}>
        <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl text-lg font-medium text-[#141414]" style={{ background: tone }} aria-hidden>
          {shown?.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagem da loja
            <img src={shown.image_url} alt="" className="size-full bg-white object-contain" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
          ) : (
            item.name.slice(0, 1).toUpperCase()
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium break-words">{item.name}</span>
          {detail && <span className="block text-xs break-words text-muted">{detail}{differs && <span className="text-up"> · outra marca, não {usual}</span>}</span>}
          {!lowest ? (
            <span className="block text-xs text-muted">{info?.paid ? `Último pago: ${formatBRL(info.paid.price)}` : "Sem preço ainda"}</span>
          ) : reference && !at?.offer ? (
            <span className="block text-xs text-muted">Sem preço no {storeName(reference)} · preço do {storeName(lowest.store_id)}</span>
          ) : (
            <span className="block text-xs">
              <span className="text-muted">
                {storeName(shown!.store_id)}
                {!spread && at?.isLowest && `, o menor de ${at.compared} mercados`}
                {!spread && at?.cheaper && ` · ${formatPct(at.cheaper.pct)} mais barato no ${storeName(at.cheaper.storeId)}`}
              </span>
              {!spread && at?.cheaper?.otherBrand && <span className="text-up"> (outra marca: {at.cheaper.otherBrand})</span>}
            </span>
          )}
          {spread && (
            <span className="block text-xs" data-testid="spread">
              <span className="block font-medium tabular-nums">{formatBRL(spread.diff)} de diferença</span>
              <span className="block text-muted">Menor no {storeName(spread.low)}, maior no {storeName(spread.high)}</span>
              {spread.brands && <span className="block text-up">Marcas diferentes: {spread.brands.low} no menor, {spread.brands.high} no maior</span>}
            </span>
          )}
          {!spread && cmp && cmp.direction !== "same" && (
            <span className={`flex items-center gap-1 text-xs ${cmp.direction === "down" ? "text-down" : "text-up"}`}>
              {cmp.direction === "down" ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden />}
              {formatPct(cmp.pct)} {cmp.direction === "down" ? "abaixo" : "acima"} da última compra
            </span>
          )}
        </span>
        {/* Apagado quando o preço não é do mercado de referência */}
        {shown?.last_price != null && <RowPrice value={Number(shown.last_price)} per={perOf(shown)} muted={!!reference && !at?.offer} />}
      </button>
    </li>
  );
}

type Selection = { split: CartSplit; totals: StoreTotal[] };

/** O que já foi escolhido e quanto custaria em cada mercado. */
function SelectionPanel({ title, items, lines, total, storeName, onRemove, children }: { title: string; items: GroceryItem[]; lines: Map<string, Line>; total: Selection; storeName: (id: string) => string; onRemove: (item: GroceryItem) => void; children: React.ReactNode }) {
  const { split, totals } = total;
  return (
    <div className="card space-y-4 lg:p-5" data-testid="selection">
      <div>
        <p className="text-sm text-muted">{title}</p>
        <p className="headline mt-1 text-3xl tabular-nums" data-testid="selection-total">{split.base ? formatBRL(split.total) : plural(items.length)}</p>
        {split.base && (
          <p className="mt-1.5 text-xs text-muted">
            {plural(items.length)}
            {split.carts.length > 1 ? ` em ${split.carts.length} mercados` : ` no ${storeName(split.base)}`}
            {split.unpriced.length > 0 && ` · ${split.unpriced.length} sem preço`}
          </p>
        )}
      </div>
      {totals.length > 1 && (
        <div>
          <p className="mb-1 text-sm font-medium">Comprando tudo no mesmo mercado</p>
          <ul className="text-sm">
            {totals.map((t) => (
              <li key={t.storeId} className="flex items-baseline justify-between gap-3 py-1" data-testid="selection-store">
                <span className="min-w-0">{storeName(t.storeId)} <span className="text-xs text-muted">{t.covered === items.length ? "todos" : `${t.covered} de ${items.length}`}</span></span>
                <span className="font-medium tabular-nums">{formatBRL(t.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-2">{children}</div>
      <ul className="divide-y divide-border text-sm lg:max-h-60 lg:overflow-y-auto" aria-label="Produtos escolhidos">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{i.name}</span>
            <span className="text-xs text-muted">{formatQty(lines.get(i.id)?.quantity ?? 1, lines.get(i.id)?.unit ?? null)}</span>
            <button type="button" onClick={() => onRemove(i)} className="btn-ghost size-11 shrink-0 px-0" aria-label={`Tirar ${i.name}`}><X className="size-4 text-muted" aria-hidden /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Dá nome à seleção ou adiciona os produtos a uma lista que já existe. */
function SaveSelection({ count, lists, onCreate, onAddTo }: { count: number; lists: GroceryList[]; onCreate: (name: string) => Promise<string | null>; onAddTo: (id: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(job: () => Promise<string | null>) {
    if (busy) return;
    setBusy(true);
    setMsg((await job()) ?? "");
    setBusy(false);
  }
  return (
    <div className="space-y-5">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => onCreate(name)); }}>
        <label htmlFor="nova-lista" className="label">Nome da lista</label>
        <input id="nova-lista" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Compra do mês" autoFocus />
        <button type="submit" className="btn-primary w-full" disabled={busy || !name.trim()}>{busy ? "Salvando…" : count ? `Criar lista com ${plural(count)}` : "Criar lista vazia"}</button>
      </form>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      {count > 0 && lists.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted">Ou adicionar a uma lista que já existe</p>
          <div className="flex flex-wrap gap-2">
            {lists.map((l) => <button key={l.id} type="button" disabled={busy} onClick={() => run(() => onAddTo(l.id))} className="chip min-h-11">{l.name}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}

/** Aba Listas: um cartão por lista; tocar abre a lista. */
export function ListsOverview({ api, onOpenList }: { api: ListsApi; onOpenList: (id: string) => void }) {
  const [newList, setNewList] = useState(false);
  return (
    <div className="space-y-3 pb-6">
      <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {api.lists.map((l) => {
          const c = api.counts.get(l.id) ?? { total: 0, checked: 0 };
          const toBuy = c.total - c.checked;
          return (
            <li key={l.id}>
              <button onClick={() => onOpenList(l.id)} className="card flex min-h-24 w-full items-center gap-4 bg-surface p-5 text-left" data-testid="list-card">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-medium">{l.name}</span>
                  <span className="block text-sm text-muted">
                    {c.total === 0 ? "Vazia" : `${toBuy} a comprar${c.checked ? ` · ${c.checked} no carrinho` : ""}`}
                    {l.is_default ? " · padrão" : ""}
                  </span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <button onClick={() => setNewList(true)} className="btn min-h-12 w-full bg-surface" data-testid="new-list">
        <Plus className="size-4" aria-hidden /> Nova lista
      </button>
      <Sheet open={newList} title="Nova lista" onClose={() => setNewList(false)}>
        <NewList onCreate={api.create} onDone={() => setNewList(false)} />
      </Sheet>
    </div>
  );
}
