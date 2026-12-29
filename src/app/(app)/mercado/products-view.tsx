"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Minus, Plus, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty } from "@/lib/format";
import { guessSection, parseQuickAdd, sectionTone } from "@/lib/grocery";
import { filterCatalog, listTotal, startQty, stepQty } from "@/lib/catalog";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import type { GroceryItem, GroceryList, GrocerySection } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { Sheet } from "@/components/sheet";
import { NewList } from "./lists-bar";
import type { ListCounts } from "./use-lists";
import { usePrices } from "./use-prices";

type Line = { quantity: number | null; unit: string | null };
type ListsApi = {
  lists: GroceryList[];
  counts: ListCounts;
  active: GroceryList | null;
  setActive: (id: string) => void;
  create: (name: string) => Promise<string | null>;
};

const tag = () => Math.random().toString(36).slice(2, 8);

/**
 * Tela inicial do Mercado: todos os produtos da casa, com − / + para pôr na lista escolhida.
 * Cada toque aparece na hora; a gravação vai por trás (a última quantidade de cada produto, depois de uma pausa curta).
 */
export function ProductsView({ api, onOpenList }: { api: ListsApi; onOpenList: (id: string) => void }) {
  const { household } = useHousehold();
  const target = api.active;
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [lines, setLines] = useState<Map<string, Line>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [newList, setNewList] = useState(false);
  const [adding, setAdding] = useState(false);
  const { byItem: prices, stores } = usePrices(household.id);

  // O que já está gravado na lista (para saber se é inclusão ou só troca de quantidade)
  const onServer = useRef<Set<string>>(new Set());
  // Quantidades tocadas e ainda não gravadas: valem por cima do que chega do servidor
  const pending = useRef<Map<string, Line | null>>(new Map());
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
    if (!target) return;
    const { data, error: e } = await createClient()
      .from("grocery_list_items")
      .select("item_id, quantity, unit")
      .eq("list_id", target.id)
      .eq("on_list", true);
    if (e) return;
    const next = new Map<string, Line>();
    onServer.current = new Set();
    for (const r of (data ?? []) as ({ item_id: string } & Line)[]) {
      next.set(r.item_id, { quantity: r.quantity, unit: r.unit });
      onServer.current.add(r.item_id);
    }
    for (const [id, want] of pending.current) {
      if (want) next.set(id, want);
      else next.delete(id);
    }
    setLines(next);
    writeScreen(`linhas:${target.id}`, [...next]);
  }, [target]);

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
    if (!target) return;
    const snap = readScreen<[string, Line][]>(`linhas:${target.id}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
    setLines(new Map(snap ?? []));
    pending.current = new Map();
    loadLines();
  }, [target, loadLines]);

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
      if (!target || !pending.current.has(itemId)) return;
      const want = pending.current.get(itemId) ?? null;
      const supabase = createClient();
      let err;
      if (!want) {
        ({ error: err } = await supabase
          .from("grocery_list_items")
          .update({ on_list: false, checked: false, checked_at: null })
          .eq("list_id", target.id)
          .eq("item_id", itemId));
        if (!err) onServer.current.delete(itemId);
      } else if (onServer.current.has(itemId)) {
        // Já está na lista: muda só a quantidade (não tira do carrinho quem já pegou)
        ({ error: err } = await supabase.from("grocery_list_items").update({ quantity: want.quantity, unit: want.unit }).eq("list_id", target.id).eq("item_id", itemId));
      } else {
        ({ error: err } = await supabase
          .from("grocery_list_items")
          .upsert(
            { list_id: target.id, item_id: itemId, household_id: household.id, on_list: true, checked: false, checked_at: null, quantity: want.quantity, unit: want.unit },
            { onConflict: "list_id,item_id" },
          ));
        if (!err) onServer.current.add(itemId);
      }
      // Só limpa se ninguém tocou de novo enquanto gravava
      if (pending.current.get(itemId) === want) pending.current.delete(itemId);
      if (err) {
        pending.current.delete(itemId);
        setError(ptError(err));
        loadLines();
      }
    },
    [target, household.id, loadLines],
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
      next = q > 0 ? { quantity: q, unit: cur.unit } : null;
    }
    setLines((prev) => {
      const m = new Map(prev);
      if (next) m.set(item.id, next);
      else m.delete(item.id);
      return m;
    });
    pending.current.set(item.id, next);
    const old = timers.current.get(item.id);
    if (old) clearTimeout(old);
    timers.current.set(item.id, setTimeout(() => commit(item.id), 450));
  }

  /** Produto que a casa ainda não tem: entra no catálogo e na lista de uma vez. */
  async function addNew() {
    if (!target) return;
    const p = parseQuickAdd(query);
    if (!p.name) return;
    setAdding(true);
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

  const visible = useMemo(() => filterCatalog(items, query, sectionId), [items, query, sectionId]);
  const groups = useMemo(() => {
    const bySection = new Map<string | null, GroceryItem[]>();
    for (const i of visible) {
      const key = sections.some((s) => s.id === i.section_id) ? i.section_id : null;
      bySection.set(key, [...(bySection.get(key) ?? []), i]);
    }
    const out = sections.filter((s) => bySection.has(s.id)).map((s) => ({ section: s as GrocerySection | null, items: bySection.get(s.id)! }));
    if (bySection.has(null)) out.push({ section: null, items: bySection.get(null)! });
    return out;
  }, [visible, sections]);

  const total = useMemo(
    () =>
      listTotal(
        [...lines].map(([item_id, l]) => ({ item_id, ...l })),
        (id) => {
          const p = prices.get(id);
          return p ? { best: p.best, paid: p.paid } : undefined;
        },
      ),
    [lines, prices],
  );
  const parsed = parseQuickAdd(query);
  const exact = parsed.name && items.some((i) => i.name.toLowerCase() === parsed.name.toLowerCase());

  return (
    <div className="space-y-4 pb-24 md:pb-0">
      {/* Para qual lista vão os produtos */}
      <div className="card flex flex-wrap items-center gap-2 bg-surface p-3">
        <label htmlFor="alvo" className="text-sm text-muted">
          Adicionar em
        </label>
        <select
          id="alvo"
          value={target?.id ?? ""}
          onChange={(e) => (e.target.value === "__nova" ? setNewList(true) : api.setActive(e.target.value))}
          className="input min-h-11 min-w-0 flex-1 font-medium"
          data-testid="target-list"
        >
          {api.lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          <option value="__nova">+ Nova lista…</option>
        </select>
      </div>

      {/* Busca */}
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

      {/* Setores */}
      {sections.length > 0 && (
        <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0" aria-label="Filtrar por setor">
          <button onClick={() => setSectionId(null)} aria-pressed={!sectionId} className={`chip min-h-10 shrink-0 ${!sectionId ? "border-transparent bg-foreground text-background" : "bg-surface"}`}>
            Todos
          </button>
          {sections.map((s) => (
            <button
              key={s.id}
              onClick={() => setSectionId(sectionId === s.id ? null : s.id)}
              aria-pressed={sectionId === s.id}
              className={`chip min-h-10 shrink-0 gap-2 ${sectionId === s.id ? "border-transparent bg-foreground text-background" : "bg-surface"}`}
            >
              <span className="size-2 rounded-full" style={{ background: sectionTone(s.position).dot }} aria-hidden />
              {s.name}
            </button>
          ))}
        </nav>
      )}

      {error && (
        <p role="alert" className="rounded-2xl bg-peach px-4 py-3 text-sm">
          {error}{" "}
          <button onClick={() => setError("")} className="underline">
            Fechar
          </button>
        </p>
      )}

      {parsed.name && !exact && (
        <button onClick={addNew} disabled={adding || !target} className="card flex min-h-14 w-full items-center gap-3 bg-surface px-4 text-left" data-testid="add-new-product">
          <Plus className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            {adding ? "Adicionando…" : <>Adicionar “{parsed.name}”{parsed.quantity ? ` (${formatQty(parsed.quantity, parsed.unit)})` : ""} em {target?.name}</>}
          </span>
        </button>
      )}

      {loading ? (
        <div className="h-60 animate-pulse rounded-[28px] bg-surface" />
      ) : items.length === 0 ? (
        <p className="card bg-surface p-6 text-sm text-muted">Ainda não há produtos. Escreva o nome de um produto na busca para adicionar o primeiro.</p>
      ) : visible.length === 0 && !parsed.name ? (
        <p className="p-4 text-sm text-muted">Nenhum produto neste setor.</p>
      ) : (
        groups.map(({ section, items: rows }) => (
          <section key={section?.id ?? "sem"} className="card overflow-hidden bg-surface" aria-label={section?.name ?? "Sem setor"}>
            <h2 className="flex items-center gap-2 px-4 pt-3 pb-1 text-sm font-medium">
              <span className="size-2 rounded-full" style={{ background: sectionTone(section?.position).dot }} aria-hidden />
              {section?.name ?? "Sem setor"}
            </h2>
            <ul className="divide-y divide-foreground/5">
              {rows.map((item) => {
                const line = lines.get(item.id);
                const best = prices.get(item.id)?.best;
                const detail = [item.preferred_brand, item.variety].filter(Boolean).join(" · ");
                return (
                  <li key={item.id} className="flex min-h-16 items-center gap-3 px-4 py-2" data-testid="product-row">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium break-words">{item.name}</p>
                      <p className="text-xs break-words text-muted">
                        {detail}
                        {detail && best?.last_price != null ? " · " : ""}
                        {best?.last_price != null ? `${formatBRL(Number(best.last_price))} · ${stores.get(best.store_id)?.name ?? "loja"}` : ""}
                      </p>
                    </div>
                    {line ? (
                      <div className="flex shrink-0 items-center rounded-full bg-foreground text-background">
                        <button onClick={() => setQty(item, -1)} className="flex size-11 items-center justify-center" aria-label={`Diminuir ${item.name}`}>
                          <Minus className="size-4" aria-hidden />
                        </button>
                        <span className="min-w-12 text-center text-sm font-medium tabular-nums" aria-live="polite">
                          {formatQty(line.quantity ?? 1, line.unit)}
                        </span>
                        <button onClick={() => setQty(item, 1)} className="flex size-11 items-center justify-center" aria-label={`Aumentar ${item.name}`}>
                          <Plus className="size-4" aria-hidden />
                        </button>
                      </div>
                    ) : (
                      <button onClick={() => setQty(item, 1)} disabled={!target} className="btn-ghost size-11 shrink-0 rounded-full bg-surface-2 px-0" aria-label={`Pôr ${item.name} na lista`}>
                        <Plus className="size-5" aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {/* Resumo da lista escolhida */}
      {target && lines.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 bg-background px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+5.75rem)] md:sticky md:px-0 md:pb-4">
          <button
            onClick={() => onOpenList(target.id)}
            className="flex min-h-14 w-full items-center gap-3 rounded-full bg-accent px-5 text-left text-accent-fg shadow-[0_8px_30px_rgba(0,0,0,0.18)]"
            data-testid="open-target-list"
          >
            <span className="min-w-0 flex-1 truncate text-sm">
              <span className="font-medium">{target.name}</span> · {lines.size} {lines.size === 1 ? "item" : "itens"}
              {total.priced > 0 ? ` · ~${formatBRL(total.total)}` : ""}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-sm font-medium">
              Ver lista <ChevronRight className="size-4" aria-hidden />
            </span>
          </button>
        </div>
      )}

      <Sheet open={newList} title="Nova lista" onClose={() => setNewList(false)}>
        <NewList onCreate={api.create} onDone={() => setNewList(false)} />
      </Sheet>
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
