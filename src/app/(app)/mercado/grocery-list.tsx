"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, CloudOff, FileUp, MoreHorizontal, Pencil, Pin, Plus, Receipt, RefreshCw, Rows3, Share2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatQty } from "@/lib/format";
import { groupBySection, guessSection, parseQuickAdd } from "@/lib/grocery";
import type { GroceryItem, GroceryList, GroceryListItem, GrocerySection } from "@/lib/types";
import { filterCatalog } from "@/lib/catalog";
import { projectItems, splitPatch } from "@/lib/lists";
import {
  applyOp,
  applyOps,
  enqueue,
  flushQueue,
  isNetworkError,
  retryDelay,
  isTempId,
  loadQueue,
  loadSnapshot,
  newTempId,
  saveQueue,
  saveSnapshot,
  type ItemPatch,
  type ListOp,
} from "@/lib/offline-list";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { useToast } from "@/components/toast";
import { Sheet } from "@/components/sheet";
import { Masonry } from "@/components/masonry";
import { ItemEditor } from "./item-editor";
import { StaplesPicker } from "./staples-picker";
import { SectionsEditor } from "./sections-editor";

import { useAutoLink, usePrices } from "./use-prices";
const ShoppingMode = dynamic(() => import("./shopping-mode").then((m) => m.ShoppingMode), { ssr: false });
const ImportPanel = dynamic(() => import("./import-panel").then((m) => m.ImportPanel), { ssr: false });
const PurchaseRecorder = dynamic(() => import("./purchase-recorder").then((m) => m.PurchaseRecorder), { ssr: false });



import { VoiceButton } from "@/components/voice-button";
import { spokenItems } from "@/lib/spoken";
import { shareText, whatsappUrl } from "@/lib/share-list";
import { ListOptions } from "./list-options";
import { AddButton } from "@/components/stepper";
import { describe, ListStepper } from "./market-ui";
import { RecipeSends } from "./recipe-sends";
import { ComparePage } from "./compare-page";
import { ListsPage } from "./lists-page";
import { NoteButtons, NotesPage, type Reading } from "./notes-page";
import { ProductsPage, type FormState } from "./products-page";
import { useMarket } from "./use-market";
import { useLists } from "./use-lists";
import type { ImportLine } from "@/lib/import-list";

type Panel = null | "staples" | "sections" | "purchase" | "import" | "options" | { edit: GroceryItem };

export function GroceryListView() {
  const { household } = useHousehold();
  return <GroceryListShell key={household.id} />;
}

const TABS = [
  { id: "produtos", name: "Produtos" },
  { id: "listas", name: "Listas" },
  { id: "comparativos", name: "Comparativos" },
  { id: "notas", name: "Notas" },
] as const;
type Tab = (typeof TABS)[number]["id"];
/** Endereços antigos continuam valendo: "?aba=compras" abre Notas. */
const tabOf = (v: string | null): Tab | null => (v === "compras" ? "notas" : (TABS.find((t) => t.id === v)?.id ?? null));

/** As quatro páginas do Mercado. "Editar itens" e "Ir ao mercado" abrem a lista com cópia local e fila sem internet. */
function GroceryListShell() {
  const { household } = useHousehold();
  const L = useLists(household.id);
  const market = useMarket(household.id);
  const { lists, setActive } = L;
  const [tab, setTab] = useState<Tab>("produtos");
  // Lista aberta para editar; shop: no modo mercado, com o mercado de cada item como está em Listas (store nulo = a lista toda)
  const [open, setOpen] = useState<{ shop?: { store: string | null; storeOf: ReadonlyMap<string, string> } } | null>(null);
  const [form, setForm] = useState<FormState>(null);
  const [reading, setReading] = useState<Reading>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get("lista") ? "listas" : tabOf(params.get("aba"));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- página pedida no endereço
    if (wanted) setTab(wanted);
  }, []);
  useEffect(() => {
    // "?lista=<id>" (ex.: vindo da receita) escolhe a lista
    const id = new URLSearchParams(window.location.search).get("lista");
    if (id && lists.some((l) => l.id === id)) setActive(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando as listas chegam
  }, [lists]);

  const go = useCallback((next: Tab) => {
    setTab(next);
    setOpen(null);
    setReading(null);
    // O endereço acompanha a página: recarregar volta para ela
    window.history.replaceState(null, "", next === "produtos" ? window.location.pathname : `${window.location.pathname}?aba=${next}`);
    window.scrollTo(0, 0);
  }, []);
  const back = useCallback(() => {
    go("listas");
    L.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload é estável por casa
  }, [go]);
  const openList = (id: string, how: NonNullable<typeof open>) => {
    setActive(id);
    setOpen(how);
    window.scrollTo(0, 0);
  };

  const nav = (
    <nav aria-label="Páginas do Mercado" className="flex max-w-xl gap-1 rounded-full bg-surface p-1">
      {TABS.map((t) => (
        <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)} className={`min-h-11 flex-auto rounded-full px-1.5 text-[13px] font-medium min-[375px]:text-sm md:px-4 ${tab === t.id ? "bg-accent text-accent-fg" : ""}`} data-testid={`tab-${t.id}`}>
          {t.name}
        </button>
      ))}
    </nav>
  );
  if (open && L.active)
    return <GroceryListInner key={`${household.id}:${L.active.id}`} list={L.active} lists={L} nav={nav} shop={open.shop} onExit={back} />;
  return (
    <>
      <PageHeader title="Mercado">
        {tab === "produtos" && <button type="button" onClick={() => setForm({ item: null })} className="btn min-h-12 bg-lime max-md:hidden" data-testid="add-product"><Plus className="size-5" aria-hidden /> Adicionar produto</button>}
        {tab === "notas" && !reading && <NoteButtons onRead={setReading} className="max-md:hidden" />}
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-4 px-4 md:px-6">
        {nav}
        {tab === "produtos" ? (
          <ProductsPage market={market} lists={L} form={form} setForm={setForm} onOpenLists={() => go("listas")} />
        ) : tab === "listas" ? (
          <ListsPage market={market} lists={L} onNew={() => go("produtos")} onEdit={(id) => openList(id, {})} onShop={(id, store, storeOf) => openList(id, { shop: { store, storeOf } })} />
        ) : tab === "comparativos" ? (
          <ComparePage market={market} lists={L} />
        ) : (
          <NotesPage items={market.items} reading={reading} onRead={setReading} />
        )}
      </div>
    </>
  );
}

/** "Editar itens": só o que está na lista, por departamento, com um campo que busca e acrescenta. Preços e carrinhos ficam em Listas. */
function GroceryListInner({ list, lists, nav, shop, onExit }: { list: GroceryList; lists: ReturnType<typeof useLists>; nav: React.ReactNode; /** Definido: abre no modo mercado e, ao sair, volta para Listas. */ shop?: { store: string | null; storeOf: ReadonlyMap<string, string> }; onExit: () => void }) {
  const { household } = useHousehold();
  // Cópia local e fila de envio são separadas por lista
  const scope = `${household.id}:${list.id}`;
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [input, setInput] = useState("");
  const [sectionChoice, setSectionChoice] = useState<string | "">("");
  const [panel, setPanel] = useState<Panel>(null);
  const { show: toast } = useToast();
  // Um aviso por vez, no mesmo lugar dos outros do app
  const offerUndo = (text: string, run: () => void) => toast({ text, action: { label: "Desfazer", run } });
  const inputRef = useRef<HTMLInputElement>(null);

  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const flushing = useRef(false);
  // Mudança presa por falha de rede com o celular conectado: motivo e novas tentativas
  const [blocked, setBlocked] = useState("");
  const attempts = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { byItem: prices, stores: storeMap, ready: pricesReady, reload: reloadPrices } = usePrices(household.id);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [s, i, m] = await Promise.all([
      supabase.from("grocery_sections").select("*").eq("household_id", household.id).order("position"),
      supabase.from("grocery_items").select("*").eq("household_id", household.id),
      supabase.from("grocery_list_items").select("*").eq("list_id", list.id),
    ]);
    const err = s.error ?? i.error ?? m.error;
    if (err) {
      // Falha de rede: continua com a cópia guardada no aparelho ("sem internet" só se o celular estiver sem conexão)
      if (isNetworkError(err)) setOnline(navigator.onLine);
      else setError(ptError(err));
      setLoading(false);
      return;
    }
    setSections((s.data ?? []) as GrocerySection[]);
    // Mudanças ainda não enviadas continuam valendo por cima do que veio do servidor
    setItems(applyOps(projectItems((i.data ?? []) as GroceryItem[], (m.data ?? []) as GroceryListItem[], list.id), loadQueue(scope), household.id));
    setLoading(false);
  }, [household.id, list.id, scope]);

  // Vínculo automático com o menor preço por kg/L em cada supermercado da casa
  // Os itens do catálogo já chegam pelo tempo real: recarrega só os preços
  const afterAutoLink = useCallback(() => {
    reloadPrices();
  }, [reloadPrices]);
  useAutoLink(household.id, items, online && !loading && pending === 0, afterAutoLink);

  /** Envia a fila de mudanças feitas sem internet. */
  const flush = useCallback(async () => {
    if (flushing.current) return;
    const queue = loadQueue(scope);
    setPending(queue.length);
    if (!queue.length) return;
    flushing.current = true;
    setSyncing(true);
    const supabase = createClient();
    let again = false;
    try {
      const result = await flushQueue(queue, {
        add: async (op) => {
          const { data, error } = await supabase.rpc("add_grocery_item_to_list", {
            p_list: list.id,
            p_name: op.name,
            p_section: op.sectionId,
            p_quantity: op.quantity,
            p_unit: op.unit,
          });
          // O servidor devolve o item do catálogo; na tela ele já está nesta lista, desmarcado
          const row = data
            ? ({ ...(data as GroceryItem), on_list: true, checked: false, checked_at: null, quantity: op.quantity ?? (data as GroceryItem).quantity, unit: op.unit ?? (data as GroceryItem).unit } as GroceryItem)
            : undefined;
          return { row, error: error ?? undefined };
        },
        update: async (ids, patch) => {
          // Parte da mudança é da lista (no carrinho, quantidade); o resto é do catálogo da casa
          const { list: onThisList, catalog } = splitPatch(patch);
          if (Object.keys(catalog).length) {
            const r = await supabase.from("grocery_items").update(catalog).in("id", ids);
            if (r.error) return { error: r.error };
          }
          if (Object.keys(onThisList).length) {
            const r =
              onThisList.on_list === true
                ? await supabase.from("grocery_list_items").upsert(ids.map((id) => ({ list_id: list.id, item_id: id, household_id: household.id, ...onThisList })), { onConflict: "list_id,item_id" })
                : await supabase.from("grocery_list_items").update(onThisList).eq("list_id", list.id).in("item_id", ids);
            if (r.error) return { error: r.error };
          }
          return {};
        },
      });
      // A fila pode ter crescido enquanto enviava: guarda o que sobrou + o que chegou depois
      const latest = loadQueue(scope);
      const rest = [...result.remaining, ...latest.slice(queue.length)];
      saveQueue(scope, rest);
      setPending(rest.length);
      // Mudanças feitas durante o envio (ex.: importação de vários itens) vão na próxima rodada
      again = result.remaining.length === 0 && result.errors.length === 0 && rest.length > 0;
      setOnline(navigator.onLine);
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = null;
      if (result.remaining.length) {
        // Parou numa falha de rede: tenta de novo sozinho (mais espaçado a cada vez)
        setBlocked(result.blocked ?? "");
        const wait = retryDelay(attempts.current++);
        retryTimer.current = setTimeout(() => flushRef.current?.(), wait);
      } else {
        setBlocked("");
        attempts.current = 0;
      }
      if (result.created.length || result.errors.length) {
        const map = new Map(result.created.map((c) => [c.tempId, c.row]));
        setItems((prev) => {
          const seen = new Set<string>();
          return prev
            .map((x) => map.get(x.id) ?? x)
            .filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
            .filter((x) => !(result.errors.length && isTempId(x.id) && !rest.some((op) => op.kind === "add" && op.targetId === x.id)));
        });
      }
      if (result.errors.length) {
        setError(ptError(result.errors[0]));
        load();
      }
    } finally {
      flushing.current = false;
      setSyncing(false);
    }
    if (again) await flushRef.current?.();
  }, [household.id, list.id, scope, load]);
  const flushRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  /** Toda mudança na lista passa por aqui: aparece na hora e vai para a fila de envio. */
  const mutate = useCallback(
    (op: ListOp) => {
      setItems((prev) => applyOp(prev, op, household.id));
      const queue = enqueue(loadQueue(scope), op);
      saveQueue(scope, queue);
      setPending(queue.length);
      flush();
    },
    [household.id, scope, flush],
  );

  // Abre na hora com a cópia guardada no aparelho
  useEffect(() => {
    const snap = loadSnapshot(scope);
    if (!snap) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
    setSections(snap.sections);
    setItems(applyOps(snap.items, loadQueue(scope), household.id));
    setLoading(false);
  }, [household.id, scope]);

  // Guarda a lista no aparelho a cada mudança
  useEffect(() => {
    if (loading) return;
    saveSnapshot(scope, { sections, items, savedAt: new Date().toISOString() });
  }, [household.id, scope, loading, sections, items]);

  // Volta da internet: envia a fila e recarrega
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      flush().then(load);
    };
    const goOffline = () => setOnline(false);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- estado inicial da conexão
    setOnline(navigator.onLine);
    flush();
    // Voltou para o app (o iPhone pausa o app em segundo plano e corta envios no meio): tenta de novo
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        attempts.current = 0;
        flush();
      }
    };
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      document.removeEventListener("visibilitychange", onVisible);
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [flush, load]);

  // Carga inicial + tempo real entre os membros da casa
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    const channel = supabase
      .channel(`grocery:${household.id}:${Math.random().toString(36).slice(2, 8)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "grocery_items", filter: `household_id=eq.${household.id}` },
        (payload) => {
          setItems((prev) => {
            let next: GroceryItem[];
            if (payload.eventType === "DELETE") next = prev.filter((x) => x.id !== (payload.old as GroceryItem).id);
            else {
              const row = payload.new as GroceryItem;
              const idx = prev.findIndex((x) => x.id === row.id);
              // O catálogo não diz quem está nesta lista: mantém o que a tela já sabe da lista aberta
              next =
                idx === -1
                  ? [...prev, { ...row, on_list: false, checked: false, checked_at: null }]
                  : prev.map((x, i) => (i === idx ? { ...row, on_list: x.on_list, checked: x.checked, checked_at: x.checked_at, store_id: x.store_id, quantity: x.on_list ? x.quantity : row.quantity, unit: x.on_list ? x.unit : row.unit } : x));
            }
            return applyOps(next, loadQueue(scope), household.id);
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "grocery_list_items", filter: `household_id=eq.${household.id}` },
        (payload) => {
          // Só interessa a lista aberta: o outro celular marcou, tirou ou adicionou um item
          const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as Partial<GroceryListItem>;
          if (row.list_id !== list.id) return;
          setItems((prev) => {
            const next =
              payload.eventType === "DELETE"
                ? prev.map((x) => (x.id === row.item_id ? { ...x, on_list: false, checked: false, checked_at: null } : x))
                : prev.map((x) => {
                    if (x.id !== row.item_id) return x;
                    const m = row as GroceryListItem;
                    return { ...x, on_list: m.on_list, checked: m.checked, checked_at: m.checked_at, quantity: m.quantity ?? x.quantity, unit: m.unit ?? x.unit, store_id: m.store_id ?? null };
                  });
            return applyOps(next, loadQueue(scope), household.id);
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "grocery_sections", filter: `household_id=eq.${household.id}` },
        () => load(),
      )
      .subscribe();
    const onFocus = () => document.visibilityState === "visible" && flush().then(load);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [household.id, list.id, scope, load, flush]);

  const onList = items.filter((i) => i.on_list);
  const checkedCount = onList.filter((i) => i.checked).length;
  const [voiceMsg, setVoiceMsg] = useState("");
  const parsed = parseQuickAdd(input);
  const suggestions = useMemo(
    () => (parsed.name.length < 2 ? [] : filterCatalog(items.filter((i) => !i.on_list), parsed.name, null).sort((a, b) => b.times_added - a.times_added).slice(0, 5)),
    [items, parsed.name],
  );
  const groups = useMemo(() => groupBySection(filterCatalog(items.filter((i) => i.on_list), parsed.name, null), sections), [items, sections, parsed.name]);
  const remembered = items.find((i) => i.name.toLowerCase() === parsed.name.toLowerCase());
  const guessed = remembered?.section_id ?? guessSection(parsed.name, sections);
  const effectiveSection = sectionChoice || guessed || "";

  function update(id: string, patch: ItemPatch) {
    mutate({ kind: "update", ids: [id], patch });
  }

  function add(name: string, quantity: number | null, unit: string | null, sectionId: string | null) {
    if (!name.trim()) return;
    const existing = items.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    mutate({ kind: "add", targetId: existing?.id ?? newTempId(), name: name.trim(), quantity, unit, sectionId });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed.name) return;
    // Limpa o campo na hora para quem digita vários itens seguidos
    const { name, quantity, unit } = parsed;
    const section = effectiveSection || null;
    setInput("");
    setSectionChoice("");
    inputRef.current?.focus();
    add(name, quantity, unit, section);
  }

  /** Itens falados ("dois quilos de arroz, feijão e ovos"): cada um entra na lista com o setor de sempre. */
  function addSpoken(text: string) {
    const names: string[] = [];
    for (const raw of spokenItems(text)) {
      const p = parseQuickAdd(raw);
      if (!p.name) continue;
      const known = items.find((i) => i.name.toLowerCase() === p.name.toLowerCase());
      add(p.name, p.quantity, p.unit, known?.section_id ?? guessSection(p.name, sections));
      names.push(p.name);
    }
    setVoiceMsg(names.length ? `Adicionado: ${names.join(", ")}.` : "Não entendi o item. Tente de novo.");
  }

  /** Manda a lista pelo WhatsApp (ou outro app, quando o celular oferece). */
  async function shareList() {
    const text = shareText(list.name, groupBySection(items, sections));
    const nav = navigator as Navigator & { share?: (d: { text: string; title?: string }) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title: list.name, text });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    window.open(whatsappUrl(text), "_blank", "noopener");
  }

  function importLines(lines: ImportLine[]) {
    for (const l of lines) {
      const existing = items.find((x) => x.name.toLowerCase() === l.name.toLowerCase());
      if (existing?.on_list) {
        const patch: ItemPatch = { section_id: l.sectionId };
        if (l.quantity != null) Object.assign(patch, { quantity: l.quantity, unit: l.unit });
        update(existing.id, patch);
      } else add(l.name, l.quantity ?? existing?.quantity ?? null, l.quantity != null ? l.unit : (existing?.unit ?? l.unit), l.sectionId);
    }
    setPanel(null);
  }

  function toggle(item: GroceryItem) {
    const checked = !item.checked;
    update(item.id, { checked, checked_at: checked ? new Date().toISOString() : null });
  }

  function clearChecked() {
    const ids = onList.filter((i) => i.checked).map((i) => i.id);
    if (!ids.length) return;
    mutate({ kind: "update", ids, patch: { on_list: false, checked: false, checked_at: null } });
    offerUndo(`${ids.length} ${ids.length === 1 ? "item removido" : "itens removidos"} da lista`, () => mutate({ kind: "update", ids, patch: { on_list: true, checked: true } }));
  }

  function removeFromList(item: GroceryItem) {
    update(item.id, { on_list: false, checked: false, checked_at: null });
    offerUndo(`${item.name} saiu da lista.`, () => update(item.id, { on_list: true }));
  }

  // Atalho de teclado no computador: "n" foca o campo de adicionar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === "n" && !e.metaKey && !e.ctrlKey && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (shop)
    return loading || (!pricesReady && online) ? (
      <div className="mx-auto max-w-5xl px-4 pt-6 md:px-6"><div className="h-60 animate-pulse rounded-[28px] bg-surface" /></div>
    ) : (
      <ShoppingMode
        startStore={shop.store}
        listName={list.name}
        items={items.map((i) => ({ ...i, store_id: shop.storeOf.get(i.id) ?? i.store_id }))}
        sections={sections}
        prices={prices}
        stores={storeMap}
        storeOf={shop.storeOf}
        online={online}
        pending={pending}
        onToggle={toggle}
        onNotFound={(item) => update(item.id, { on_list: false, checked: false, checked_at: null })}
        onRestore={(item) => update(item.id, { on_list: true, checked: item.checked, checked_at: item.checked_at })}
        onClose={onExit}
      />
    );

  const known = items.some((i) => i.name.toLowerCase() === parsed.name.toLowerCase());
  return (
    <>
      <PageHeader title="Mercado" />
      <div className="mx-auto max-w-5xl space-y-4 px-4 pb-8 md:px-6">
        {nav}
        <button onClick={onExit} className="btn-ghost -ml-2 gap-1 px-2" data-testid="back-to-lists">
          <ChevronLeft className="size-4" aria-hidden /> Listas
        </button>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-[1_1_14rem]">
            <div className="flex items-center gap-1">
              <h2 className="min-w-0 text-[28px] leading-tight font-medium tracking-[-0.03em] break-words">{list.name}</h2>
              <button type="button" onClick={() => setPanel("options")} className="btn-icon shrink-0" aria-label="Renomear ou copiar lista"><Pencil className="size-4" aria-hidden /></button>
              <details className="relative shrink-0">
                <summary className="btn-ghost size-11 list-none px-0" aria-label="Mais opções"><MoreHorizontal className="size-5" aria-hidden /></summary>
                <div className="absolute right-0 z-30 mt-1 w-60 overflow-hidden rounded-3xl bg-surface p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.12)]" onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")}>
                  <button onClick={() => setPanel("staples")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Pin className="size-4" aria-hidden /> Itens fixos</button>
                  <button onClick={shareList} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Share2 className="size-4" aria-hidden /> Compartilhar lista</button>
                  <button onClick={() => setPanel("import")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><FileUp className="size-4" aria-hidden /> Importar lista</button>
                  <button onClick={() => setPanel("sections")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Rows3 className="size-4" aria-hidden /> Organizar setores</button>
                  <button onClick={() => setPanel("purchase")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Receipt className="size-4" aria-hidden /> Registrar compra</button>
                </div>
              </details>
            </div>
            <p className="text-sm text-muted" data-testid="edit-count">{onList.length} {onList.length === 1 ? "item" : "itens"}{checkedCount > 0 && `, ${checkedCount} ${checkedCount === 1 ? "comprado" : "comprados"}`}</p>
          </div>
          <div>
            <label htmlFor="dia-lista" className="label">Data da compra</label>
            <input id="dia-lista" type="date" className="input w-44" value={list.shop_on ?? ""} onChange={async (e) => setError((await lists.setDate(list.id, e.target.value || null)) ?? "")} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 empty:hidden">
          <RecipeSends listId={list.id} version={lists.counts} />
          {checkedCount > 0 && <button type="button" onClick={clearChecked} className="pill">Tirar comprados</button>}
        </div>

        <form onSubmit={submit} className="card space-y-3 p-4">
          <label htmlFor="buscar-item" className="label">Buscar ou acrescentar item</label>
          <div className="flex gap-2">
            <input
              id="buscar-item"
              ref={inputRef}
              className="input"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setSectionChoice("");
              }}
              enterKeyHint="done"
              autoComplete="off"
            />
            <VoiceButton onText={addSpoken} onError={setVoiceMsg} />
          </div>
          {voiceMsg && <p role="status" className="text-sm text-muted">{voiceMsg}</p>}
          {parsed.name && (
            <ul className="space-y-1.5" aria-label="Acrescentar à lista">
              {suggestions.map((s) => (
                <li key={s.id} className="flex min-h-13 items-center gap-3">
                  <span className="min-w-0 flex-1"><span className="block font-medium break-words">{s.name}</span><span className="block text-sm break-words text-muted">{describe(s)}</span></span>
                  <AddButton
                    label={`Pôr ${s.name} na lista`}
                    onClick={() => {
                      setInput("");
                      inputRef.current?.focus();
                      add(s.name, parsed.quantity ?? s.quantity, parsed.unit ?? s.unit, s.section_id);
                    }}
                  />
                </li>
              ))}
              {!known && (
                <li className="flex flex-wrap items-center justify-end gap-3">
                  <span className="min-w-0 flex-[1_1_8rem] font-medium break-words">{parsed.name}<span className="block text-sm font-normal text-muted">{["Item novo", parsed.quantity != null && formatQty(parsed.quantity, parsed.unit)].filter(Boolean).join(", ")}</span></span>
                  <select className="input w-auto max-w-full" value={effectiveSection} onChange={(e) => setSectionChoice(e.target.value)} aria-label="Departamento do item novo">
                    <option value="">Sem departamento</option>
                    {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <AddButton type="submit" label={`Adicionar “${parsed.name}”`} />
                </li>
              )}
            </ul>
          )}
        </form>

        {(!online || pending > 0) && (
          <p role="status" className="flex items-center gap-2 rounded-2xl bg-sky p-3 text-sm" data-testid="offline-status">
            {!online ? <CloudOff className="size-4 shrink-0" aria-hidden /> : <RefreshCw className={`size-4 shrink-0 ${syncing ? "animate-spin" : ""}`} aria-hidden />}
            <span className="flex-1">
              {!online
                ? pending > 0
                  ? `Sem internet. ${pending} ${pending === 1 ? "mudança guardada" : "mudanças guardadas"} no celular; enviamos quando a conexão voltar.`
                  : "Sem internet. Você pode marcar e adicionar itens normalmente."
                : blocked
                  ? `${pending} ${pending === 1 ? "mudança ainda não foi enviada" : "mudanças ainda não foram enviadas"}. Tentando de novo sozinho.`
                  : "Enviando mudanças feitas sem internet…"}
              {online && blocked && <span className="block text-xs text-muted">Motivo: {blocked}</span>}
            </span>
            {online && blocked && (
              <span className="flex shrink-0 gap-1">
                <button type="button" onClick={() => { attempts.current = 0; flush(); }} className="btn-ghost px-3 text-xs">Tentar agora</button>
                <button
                  type="button"
                  onClick={() => {
                    if (!confirm(`Descartar ${pending === 1 ? "a mudança que não foi enviada" : `as ${pending} mudanças que não foram enviadas`}? A lista volta a ficar como está no servidor.`)) return;
                    saveQueue(scope, []);
                    setPending(0);
                    setBlocked("");
                    attempts.current = 0;
                    load();
                  }}
                  className="btn-ghost px-3 text-xs text-danger"
                >
                  Descartar
                </button>
              </span>
            )}
          </p>
        )}

        {error && (
          <p role="alert" className="alert-error" onClick={() => setError("")}>{error}</p>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-[28px] bg-surface" />)}
          </div>
        ) : !onList.length ? (
          <p role="status">Esta lista está vazia. Escreva um item no campo acima.</p>
        ) : !groups.length ? (
          <p role="status">Nenhum item desta lista com esse nome.</p>
        ) : (
          <Masonry
            items={groups}
            getKey={(g) => g.section?.id ?? "none"}
            weight={(g) => g.items.length + 1}
            render={({ section, items: mine }) => (
              <section className="card space-y-1 px-5 py-4" aria-label={section?.name ?? "Sem departamento"}>
                <h3 className="card-title">{section?.name ?? "Sem departamento"}</h3>
                <ul>
                  {mine.map((item) => (
                    <li key={item.id} className="flex min-h-16 items-center gap-3 border-t border-border py-2" data-testid="edit-row">
                      <button type="button" onClick={() => setPanel({ edit: item })} className="min-h-11 min-w-0 flex-1 text-left" aria-label={`Editar ${item.name}`}>
                        <span className={`block font-medium break-words ${item.checked ? "text-muted line-through" : ""}`}>{item.name}</span>
                        <span className="block text-sm break-words text-muted">{[describe(item), item.note].filter(Boolean).join(", ")}</span>
                      </button>
                      <ListStepper name={item.name} quantity={item.quantity} unit={item.unit} onStep={(next) => (next > 0 ? update(item.id, { quantity: next }) : removeFromList(item))} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          />
        )}
      </div>

      <Sheet open={typeof panel === "object" && panel !== null} title="Editar item" onClose={() => setPanel(null)}>
        {typeof panel === "object" && panel !== null && (
          <ItemEditor
            item={items.find((i) => i.id === panel.edit.id) ?? panel.edit}
            sections={sections}
            onSave={(patch) => { update(panel.edit.id, patch); setPanel(null); }}
            onRemove={() => { removeFromList(panel.edit); setPanel(null); }}
          />
        )}
      </Sheet>
      <Sheet open={panel === "options"} title={list.name} onClose={() => setPanel(null)}>
        <ListOptions api={{ ...lists, active: list, remove: (id) => { onExit(); return lists.remove(id); } }} onDone={() => setPanel(null)} />
      </Sheet>
      <Sheet open={panel === "staples"} title="Itens fixos" onClose={() => setPanel(null)}>
        <StaplesPicker
          items={items}
          sections={sections}
          onAdd={(ids) => {
            mutate({ kind: "update", ids, patch: { on_list: true, checked: false, checked_at: null } });
            setPanel(null);
          }}
          onToggleStaple={(item) => update(item.id, { is_staple: !item.is_staple })}
        />
      </Sheet>
      <Sheet open={panel === "import"} title="Importar lista" onClose={() => setPanel(null)}>
        <ImportPanel items={items} sections={sections} onImport={importLines} />
      </Sheet>
      <Sheet open={panel === "sections"} title="Organizar setores" onClose={() => setPanel(null)}>
        <SectionsEditor householdId={household.id} sections={sections} onChange={load} />
      </Sheet>
      <Sheet open={panel === "purchase"} title="Registrar compra" onClose={() => setPanel(null)}>
        <PurchaseRecorder
          householdId={household.id}
          items={onList.filter((i) => i.checked)}
          allItems={items}
          prices={prices}
          onDone={async (clear) => {
            setPanel(null);
            if (clear) clearChecked();
          }}
          onReceipt={(ids, removeFromList) => {
            setPanel(null);
            const onListIds = ids.filter((id) => items.some((i) => i.id === id && i.on_list));
            if (removeFromList && onListIds.length) {
              mutate({ kind: "update", ids: onListIds, patch: { on_list: false, checked: false, checked_at: null } });
              offerUndo(`${onListIds.length} ${onListIds.length === 1 ? "item do cupom saiu" : "itens do cupom saíram"} da lista`, () => mutate({ kind: "update", ids: onListIds, patch: { on_list: true } }));
            }
          }}
        />
      </Sheet>
    </>
  );
}
