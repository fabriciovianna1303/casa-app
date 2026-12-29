"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, ChevronLeft, CloudOff, FileUp, Globe, Share2, ShoppingBasket, LineChart, ListChecks, ListPlus, MoreHorizontal, Pin, Plus, QrCode, Receipt, RefreshCw, Rows3, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty } from "@/lib/format";
import { formatPct, productLabel } from "@/lib/prices";
import { planSplit, projectByStore, projectList } from "@/lib/projection";
import { groupBySection, guessSection, parseQuickAdd, sectionTone } from "@/lib/grocery";
import type { GroceryItem, GroceryList, GroceryListItem, GrocerySection } from "@/lib/types";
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
import { Sheet } from "@/components/sheet";
import { Masonry } from "@/components/masonry";
import { ItemEditor } from "./item-editor";
import { StaplesPicker } from "./staples-picker";
import { ProductPicker } from "./product-picker";
import { SectionsEditor } from "./sections-editor";

import { useAutoLink, usePrices } from "./use-prices";
const OnlineOrder = dynamic(() => import("./online-order").then((m) => m.OnlineOrder), { ssr: false });
const ShoppingMode = dynamic(() => import("./shopping-mode").then((m) => m.ShoppingMode), { ssr: false });
const ImportPanel = dynamic(() => import("./import-panel").then((m) => m.ImportPanel), { ssr: false });
const PurchasesView = dynamic(() => import("./purchases-view").then((m) => m.PurchasesView), { ssr: false });
const PurchaseRecorder = dynamic(() => import("./purchase-recorder").then((m) => m.PurchaseRecorder), { ssr: false });



import { VoiceButton } from "@/components/voice-button";
import { spokenItems } from "@/lib/spoken";
import { shareText, whatsappUrl } from "@/lib/share-list";
import { ListsBar } from "./lists-bar";
import { ListsOverview, ProductsView } from "./products-view";
import { useLists } from "./use-lists";
import type { ImportLine } from "@/lib/import-list";

type Panel = null | "pick" | "staples" | "sections" | "purchase" | "nfce" | "import" | "online" | { edit: GroceryItem };

export function GroceryListView() {
  const { household } = useHousehold();
  return <GroceryListShell key={household.id} />;
}

/** Escolhe a lista aberta e mostra as abas; cada lista tem sua própria cópia local e fila sem internet. */
function GroceryListShell() {
  const { household } = useHousehold();
  const L = useLists(household.id);
  // "?lista=<id>" (ex.: vindo da receita) abre direto naquela lista
  const { lists, setActive } = L;
  // Sempre abre em Produtos; a lista só abre quando escolhida
  const [view, setView] = useState<"produtos" | "listas" | "compras" | "lista">("produtos");
  useEffect(() => {
    // "?aba=compras" (ex.: voltando de uma compra) abre a aba Compras
    // eslint-disable-next-line react-hooks/set-state-in-effect -- aba pedida no endereço
    if (new URLSearchParams(window.location.search).get("aba") === "compras") setView("compras");
  }, []);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("lista");
    if (id && lists.some((l) => l.id === id)) {
      setActive(id);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- link vindo da receita abre a lista
      setView("lista");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando as listas chegam
  }, [lists]);
  const openList = useCallback(
    (id: string) => {
      setActive(id);
      setView("lista");
      window.scrollTo(0, 0);
    },
    [setActive],
  );
  const back = useCallback(() => {
    // Tira o "?lista=" do endereço para não reabrir a lista ao recarregar
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
    setView("listas");
    window.scrollTo(0, 0);
  }, []);

  if (view === "lista" && L.active) {
    const active = L.active;
    return (
      <GroceryListInner
        key={`${household.id}:${active.id}`}
        list={active}
        bar={
          <>
            <button onClick={back} className="btn-ghost -ml-2 min-h-10 gap-1 px-2 text-sm" data-testid="back-to-lists">
              <ChevronLeft className="size-4" aria-hidden /> Mercado
            </button>
            <ListsBar api={{ ...L, active }} />
          </>
        }
      />
    );
  }
  return (
    <>
      <PageHeader title="Mercado">
        <Link href="/mercado/precos" className="btn-ghost size-11 px-0" aria-label="Preços">
          <LineChart className="size-5" aria-hidden />
        </Link>
        <Link href="/mercado/gastos" className="btn-ghost size-11 px-0" aria-label="Gastos">
          <Wallet className="size-5" aria-hidden />
        </Link>
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-3 px-4 md:px-6">
        <div role="tablist" aria-label="Mercado" className="grid grid-cols-3 gap-1 rounded-full bg-surface p-1">
          {(["produtos", "listas", "compras"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={view === t}
              onClick={() => setView(t)}
              className={`min-h-11 rounded-full text-sm font-medium ${view === t ? "bg-foreground text-background" : "text-muted"}`}
              data-testid={`tab-${t}`}
            >
              {t === "produtos" ? "Produtos" : t === "compras" ? "Compras" : `Listas${lists.length ? ` (${lists.length})` : ""}`}
            </button>
          ))}
        </div>
        {L.error && <p role="alert" className="rounded-2xl bg-peach px-4 py-3 text-sm">{L.error}</p>}
        {view === "produtos" ? (
          <ProductsView api={L} onOpenList={openList} />
        ) : view === "compras" ? (
          <PurchasesView />
        ) : (
          <ListsOverview api={L} onOpenList={openList} />
        )}
      </div>
    </>
  );
}

function GroceryListInner({ list, bar }: { list: GroceryList; bar: React.ReactNode }) {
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
  const [shopping, setShopping] = useState(false);
  const [undo, setUndo] = useState<{ label: string; run: () => void } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const flushing = useRef(false);
  // Mudança presa por falha de rede com o celular conectado: motivo e novas tentativas
  const [blocked, setBlocked] = useState("");
  const attempts = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { byItem: prices, stores: storeMap, reload: reloadPrices } = usePrices(household.id);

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
                  : prev.map((x, i) => (i === idx ? { ...row, on_list: x.on_list, checked: x.checked, checked_at: x.checked_at, quantity: x.on_list ? x.quantity : row.quantity, unit: x.on_list ? x.unit : row.unit } : x));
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
                    return { ...x, on_list: m.on_list, checked: m.checked, checked_at: m.checked_at, quantity: m.quantity ?? x.quantity, unit: m.unit ?? x.unit };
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

  const groups = useMemo(() => groupBySection(items, sections), [items, sections]);
  const onList = items.filter((i) => i.on_list);
  const checkedCount = onList.filter((i) => i.checked).length;
  const toBuy = onList.filter((i) => !i.checked);
  const projection = useMemo(
    () => projectList(toBuy, (i) => { const p = prices.get(i.id); return p ? { best: p.best, paid: p.paid } : undefined; }),
    [toBuy, prices],
  );

  const byStore = useMemo(() => projectByStore(toBuy, (i) => prices.get(i.id)?.products ?? []), [toBuy, prices]);
  const plan = useMemo(() => planSplit(toBuy, (i) => prices.get(i.id)?.products ?? []), [toBuy, prices]);
  const cheapestStore = byStore.length > 1 && byStore[0].missing === byStore[1].missing ? byStore[0].storeId : null;

  // Autocomplete com o que a casa já comprou
  const [brand, setBrand] = useState("");
  const [voiceMsg, setVoiceMsg] = useState("");
  const parsed = parseQuickAdd(input);
  const suggestions = useMemo(() => {
    const q = parsed.name.toLowerCase();
    if (q.length < 2) return [];
    return items
      .filter((i) => !i.on_list && i.name.toLowerCase().includes(q))
      .sort((a, b) => b.times_added - a.times_added)
      .slice(0, 5);
  }, [items, parsed.name]);
  const remembered = items.find((i) => i.name.toLowerCase() === parsed.name.toLowerCase());
  const guessed = remembered?.section_id ?? guessSection(parsed.name, sections);
  const effectiveSection = sectionChoice || guessed || "";

  function update(id: string, patch: ItemPatch) {
    mutate({ kind: "update", ids: [id], patch });
  }

  function add(name: string, quantity: number | null, unit: string | null, sectionId: string | null): string | null {
    if (!name.trim()) return null;
    const existing = items.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    const targetId = existing?.id ?? newTempId();
    mutate({ kind: "add", targetId, name: name.trim(), quantity, unit, sectionId });
    return targetId;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed.name) return;
    // Limpa o campo na hora para quem digita vários itens seguidos
    const { name, quantity, unit } = parsed;
    const section = effectiveSection || null;
    const marca = brand.trim();
    setInput("");
    setBrand("");
    setSectionChoice("");
    inputRef.current?.focus();
    const id = add(name, quantity, unit, section);
    // A marca vira a "marca preferida": a busca nas lojas já procura por ela
    if (id && marca) update(id, { preferred_brand: marca.slice(0, 60) });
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
    const text = shareText(list.name, groups);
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
    setUndo(null);
  }

  function toggle(item: GroceryItem) {
    const checked = !item.checked;
    update(item.id, { checked, checked_at: checked ? new Date().toISOString() : null });
  }

  function clearChecked() {
    const ids = onList.filter((i) => i.checked).map((i) => i.id);
    if (!ids.length) return;
    mutate({ kind: "update", ids, patch: { on_list: false, checked: false, checked_at: null } });
    setUndo({
      label: `${ids.length} ${ids.length === 1 ? "item removido" : "itens removidos"} da lista`,
      run: () => mutate({ kind: "update", ids, patch: { on_list: true, checked: true } }),
    });
  }

  function removeFromList(item: GroceryItem) {
    update(item.id, { on_list: false, checked: false, checked_at: null });
    setUndo({ label: `“${item.name}” saiu da lista`, run: () => update(item.id, { on_list: true }) });
  }

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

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

  return (
    <>
      <PageHeader title="Mercado">
        <details className="relative">
          <summary className="btn-ghost size-11 list-none px-0" aria-label="Mais opções">
            <MoreHorizontal className="size-5" aria-hidden />
          </summary>
          <div className="absolute right-0 z-30 mt-1 w-60 overflow-hidden rounded-3xl bg-surface p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.12)]" onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")}>
            <button onClick={() => setPanel("pick")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><ListPlus className="size-4" aria-hidden /> Escolher produtos</button>
            <button onClick={() => setPanel("staples")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Pin className="size-4" aria-hidden /> Itens fixos</button>
            <button onClick={shareList} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Share2 className="size-4" aria-hidden /> Compartilhar lista</button>
            <button onClick={() => setPanel("import")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><FileUp className="size-4" aria-hidden /> Importar lista</button>
            <button onClick={() => setPanel("sections")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Rows3 className="size-4" aria-hidden /> Organizar setores</button>
            <button onClick={() => setPanel("purchase")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Receipt className="size-4" aria-hidden /> Registrar compra</button>
            <button onClick={() => setPanel("nfce")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><QrCode className="size-4" aria-hidden /> Ler QR Code do cupom</button>
            <Link href="/mercado/precos" className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><LineChart className="size-4" aria-hidden /> Preços</Link>
            <Link href="/mercado/gastos" className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Wallet className="size-4" aria-hidden /> Gastos</Link>
          </div>
        </details>
      </PageHeader>

      <div className="mx-auto max-w-5xl space-y-3 px-4 md:px-6">
        {bar}
        {/* Resumo + adicionar, em grade tipo bento */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          {onList.length > 0 && (
            <section className="card flex flex-col justify-between gap-5 bg-slate p-5 lg:col-span-3 md:p-6" aria-label="Resumo da lista">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm">
                  <span className="size-1.5 rounded-full bg-foreground" aria-hidden /> {list.name}
                </p>
                {checkedCount > 0 && <span className="chip">{checkedCount} no carrinho</span>}
              </div>
              <p className="headline text-5xl md:text-6xl">
                {onList.length - checkedCount} <span className="text-foreground/55">{onList.length - checkedCount === 1 ? "item" : "itens"} a comprar</span>
              </p>
              <div className="flex flex-wrap items-end justify-between gap-3 border-t border-foreground/10 pt-4">
                <div>
                  <p className="text-sm text-foreground/70">Total previsto</p>
                  <p className="headline text-3xl md:text-4xl" data-testid="list-total">
                    {projection.priced ? formatBRL(projection.total) : "—"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setPanel("pick")} className="btn min-h-10 bg-foreground px-4 text-sm text-background">
                    <ListPlus className="size-4" aria-hidden /> Escolher produtos
                  </button>
                  <button type="button" onClick={() => setShopping(true)} className="btn-primary min-h-10 px-4 text-sm" data-testid="open-shopping">
                    <ShoppingBasket className="size-4" aria-hidden /> Ir ao mercado
                  </button>
                  <button type="button" onClick={() => setPanel("online")} className="btn min-h-10 bg-surface px-4 text-sm" data-testid="open-online">
                    <Globe className="size-4" aria-hidden /> Comprar online
                  </button>
                </div>
              </div>
              <p className="text-xs text-foreground/70">
                {projection.priced === 0
                  ? "Ainda sem preços: vincule produtos às lojas ou registre o que pagou para ver a soma."
                  : `${projection.priced} de ${toBuy.length} ${toBuy.length === 1 ? "item" : "itens"} com preço: menor preço atual nas suas lojas${projection.fromStores < projection.priced ? " ou, sem ele, o último que vocês pagaram" : ""}, vezes as embalagens da lista.`}
                {projection.missing.length > 0 && projection.priced > 0 && ` Sem preço: ${projection.missing.slice(0, 3).map((i) => i.name).join(", ")}${projection.missing.length > 3 ? ` e mais ${projection.missing.length - 3}` : ""}.`}
              </p>
              {byStore.length > 0 && (
                <div className="space-y-2 border-t border-foreground/10 pt-4" data-testid="store-compare">
                  <p className="text-sm text-foreground/70">Comprando tudo em uma loja só</p>
                  <ul className="space-y-1.5">
                    {byStore.map((r) => (
                      <li key={r.storeId} className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0">
                          <span className="font-medium">{storeMap.get(r.storeId)?.name ?? "Loja"}</span>
                          {r.storeId === cheapestStore && <span className="ml-2 rounded-full bg-foreground px-2 py-0.5 text-xs text-background">menor total</span>}
                          <span className="block text-xs text-foreground/70">
                            {r.covered} de {toBuy.length} {toBuy.length === 1 ? "item" : "itens"}
                            {r.missing > 0 ? ` · faltam ${r.missing} nesta loja` : ""}
                          </span>
                        </span>
                        <span className="text-lg font-medium tabular-nums">{formatBRL(r.total)}</span>
                      </li>
                    ))}
                  </ul>
                  {byStore.some((r) => r.missing > 0) && <p className="text-xs text-foreground/70">Lojas com menos itens somam menos: compare só as que cobrem a mesma quantidade.</p>}
                </div>
              )}
              {plan && byStore.length > 1 && (
                <div className="space-y-2 border-t border-foreground/10 pt-4" data-testid="where-to-buy">
                  <p className="text-sm text-foreground/70">Onde comprar</p>
                  <p className="text-lg font-medium tracking-[-0.02em]">
                    {plan.stops.length === 1
                      ? `Tudo no ${storeMap.get(plan.stops[0].storeId)?.name ?? "mesmo lugar"}: ${formatBRL(plan.total)}`
                      : `Dividir em ${plan.stops.length} lojas: ${formatBRL(plan.total)}`}
                  </p>
                  {plan.stops.length > 1 && plan.savings > 0 && plan.single && (
                    <p className="text-sm">
                      Economiza <strong>{formatBRL(plan.savings)}</strong> em relação a comprar tudo no {storeMap.get(plan.single.storeId)?.name ?? "melhor mercado"} ({formatBRL(plan.single.total)}).
                    </p>
                  )}
                  {plan.stops.length === 1 && byStore.length > 1 && <p className="text-xs text-foreground/70">Dividir entre lojas não compensa: a economia seria pequena para o trajeto a mais.</p>}
                  <ul className="space-y-1">
                    {plan.stops.map((st) => (
                      <li key={st.storeId}>
                        <details className="group">
                          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 text-sm">
                            <span className="font-medium">{storeMap.get(st.storeId)?.name ?? "Loja"} <span className="font-normal text-foreground/70">· {st.items.length} {st.items.length === 1 ? "item" : "itens"}</span></span>
                            <span className="tabular-nums">{formatBRL(st.total)}</span>
                          </summary>
                          <ul className="mb-2 space-y-0.5 pl-1 text-xs text-foreground/80">
                            {st.items.map((x) => (
                              <li key={x.id} className="flex justify-between gap-3"><span className="truncate">{x.name}</span><span className="tabular-nums">{formatBRL(x.total)}</span></li>
                            ))}
                          </ul>
                        </details>
                      </li>
                    ))}
                  </ul>
                  {plan.unpriced > 0 && <p className="text-xs text-foreground/70">{plan.unpriced} {plan.unpriced === 1 ? "item sem preço nas lojas ficou" : "itens sem preço nas lojas ficaram"} de fora da conta.</p>}
                  <p className="text-xs text-foreground/70">Preço de prateleira; o preço de clube não entra.</p>
                </div>
              )}
            </section>
          )}

          <form onSubmit={submit} className={`card space-y-3 p-4 md:p-5 ${onList.length > 0 ? "lg:col-span-2" : "lg:col-span-5"}`}>
            <p className="text-lg font-medium tracking-[-0.02em]">Adicionar</p>
            <div className="flex gap-2">
              <input
                ref={inputRef}
                className="input"
                placeholder="Ex.: 2 kg arroz"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setSectionChoice("");
                }}
                aria-label="Adicionar item à lista"
                enterKeyHint="done"
                autoComplete="off"
              />
              <VoiceButton onText={addSpoken} onError={setVoiceMsg} />
              <button type="submit" className="btn-primary size-12 shrink-0 px-0" aria-label="Adicionar" disabled={!parsed.name}>
                <Plus className="size-5" />
              </button>
            </div>
            {voiceMsg && <p role="status" className="text-sm text-muted">{voiceMsg}</p>}
            {parsed.name && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <select
                  className="chip bg-transparent pr-2"
                  value={effectiveSection}
                  onChange={(e) => setSectionChoice(e.target.value)}
                  aria-label="Setor do item"
                >
                  <option value="">Sem setor</option>
                  {sections.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name}</option>)}
                </select>
                {!remembered && guessed && !sectionChoice && <span className="text-xs text-muted">sugerido</span>}
                {(parsed.quantity != null || parsed.unit) && (
                  <span className="chip border-transparent bg-[#141414] text-white">{formatQty(parsed.quantity, parsed.unit)}</span>
                )}
                <input
                  className="input min-h-10 max-w-44 flex-1 py-1 text-sm"
                  placeholder="Marca (opcional)"
                  value={brand}
                  maxLength={60}
                  onChange={(e) => setBrand(e.target.value)}
                  aria-label="Marca preferida do item"
                  autoComplete="off"
                />
              </div>
            )}
            {suggestions.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Itens que vocês já compraram">
                {suggestions.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setInput("");
                        inputRef.current?.focus();
                        add(s.name, parsed.quantity ?? s.quantity, parsed.unit ?? s.unit, s.section_id);
                      }}
                      className="chip"
                    >
                      <span className="size-1.5 rounded-full bg-foreground/60" aria-hidden /> {s.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>
        </div>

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
                <button type="button" onClick={() => { attempts.current = 0; flush(); }} className="btn-ghost min-h-9 px-3 text-xs">Tentar agora</button>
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
                  className="btn-ghost min-h-9 px-3 text-xs text-danger"
                >
                  Descartar
                </button>
              </span>
            )}
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-2xl bg-peach p-3 text-sm" onClick={() => setError("")}>{error}</p>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-[28px] bg-surface" />)}
          </div>
        ) : onList.length === 0 ? (
          <div className="card flex min-h-64 flex-col justify-between gap-6 bg-sage p-6 md:p-8">
            <p className="flex items-center gap-2 text-sm">
              <ListChecks className="size-4" aria-hidden /> {list.name}
            </p>
            <div className="space-y-4">
              <p className="headline text-4xl md:text-5xl">
                A lista está vazia<span className="text-foreground/55">. Cada item lembra o setor e segue a ordem dos corredores.</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {items.length > 0 && <button onClick={() => setPanel("pick")} className="btn-primary">Escolher produtos</button>}
                <button onClick={() => setPanel("staples")} className={items.length > 0 ? "btn border border-[#141414]/20" : "btn-primary"}>Adicionar itens fixos</button>
                <button onClick={() => setPanel("import")} className="btn border border-[#141414]/20">Importar lista</button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {checkedCount > 0 && (
              <div className="card flex flex-wrap items-center gap-3 bg-lime p-4 text-foreground md:px-6">
                <p className="flex-1 text-sm font-medium">{checkedCount} {checkedCount === 1 ? "item" : "itens"} no carrinho</p>
                <button onClick={() => setPanel("purchase")} className="btn min-h-10 bg-[#141414] text-white">Registrar preços</button>
                <button onClick={clearChecked} className="btn min-h-10 border border-[#141414]/20">Limpar comprados</button>
              </div>
            )}
            <Masonry
              items={groups}
              getKey={(g) => g.section?.id ?? "none"}
              weight={(g) => g.items.length + 1.5}
              render={({ section, items: list }) => (
                <section key={section?.id ?? "none"} className="card p-2" aria-label={section?.name ?? "Sem setor"}>
                  <h2 className="flex items-center gap-2 px-3 pt-3 pb-2">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ background: sectionTone(section?.position).dot }}
                      aria-hidden
                    />
                    <span className="flex-1 text-lg font-medium tracking-[-0.02em]">{section?.name ?? "Sem setor"}</span>
                    <span className="text-sm text-muted">{list.filter((i) => !i.checked).length}</span>
                  </h2>
                  <ul>
                    {list.map((item) => (
                      <li key={item.id} className="flex items-center rounded-2xl hover:bg-surface-2">
                        {/* Só o círculo marca o item; o resto da linha abre os detalhes */}
                        <button
                          onClick={() => toggle(item)}
                          className="flex size-12 shrink-0 items-center justify-center rounded-full"
                          aria-pressed={item.checked}
                          aria-label={item.checked ? `Desmarcar ${item.name}` : `Marcar ${item.name}`}
                        >
                          <span
                            className={`flex size-6 items-center justify-center rounded-full border-[1.5px] transition ${
                              item.checked ? "border-accent bg-accent text-accent-fg" : "border-foreground/25"
                            }`}
                          >
                            {item.checked && <Check className="size-3.5" strokeWidth={3} />}
                          </span>
                        </button>
                        <button
                          onClick={() => setPanel({ edit: item })}
                          className="flex min-h-13 min-w-0 flex-1 items-center gap-3 py-2 pr-3 text-left"
                          aria-label={`Editar ${item.name}`}
                        >
                          {(() => {
                            const img = prices.get(item.id)?.best?.image_url;
                            // Foto do produto escolhido na loja (some se a imagem não carregar)
                            return img ? (
                              // eslint-disable-next-line @next/next/no-img-element -- imagem da loja
                              <img src={img} alt="" className={`size-10 shrink-0 rounded-lg bg-white object-contain ${item.checked ? "opacity-40" : ""}`} loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
                            ) : null;
                          })()}
                          <span className={`min-w-0 flex-1 ${item.checked ? "text-muted line-through" : ""}`}>
                            {item.name}
                            {(() => {
                              const b = prices.get(item.id)?.best;
                              const label = b ? productLabel(b) : "";
                              return label ? <span className="block truncate text-xs text-muted">{label}</span> : null;
                            })()}
                            {item.note && <span className="block text-xs text-muted">{item.note}</span>}
                          </span>
                          {(item.quantity != null || item.unit) && (
                            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-sm text-muted">{formatQty(item.quantity, item.unit)}</span>
                          )}
                          {(() => {
                            const pr = prices.get(item.id);
                            if (!pr?.best || pr.best.last_price == null || item.checked) return null;
                            const c = pr.comparison;
                            return (
                              <span className="flex flex-col items-end text-xs leading-tight" data-testid="item-price">
                                <span className="font-medium">{formatBRL(Number(pr.best.last_price))}</span>
                                <span className="flex items-center gap-0.5 text-muted">
                                  {c && c.direction !== "same" && (
                                    <span className={`flex items-center ${c.direction === "down" ? "text-down" : "text-up"}`}>
                                      {c.direction === "down" ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden />}
                                      {formatPct(c.pct)}
                                      <span className="sr-only">{c.direction === "down" ? " abaixo" : " acima"} do preço pago</span>
                                    </span>
                                  )}
                                  {c && c.direction !== "same" && <span aria-hidden> · </span>}
                                  {storeMap.get(pr.best.store_id)?.name}
                                </span>
                              </span>
                            );
                          })()}
                          {item.is_staple && <Pin className="size-3.5 text-muted" aria-label="item fixo" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            />
          </>
        )}
      </div>

      {shopping && (
        <ShoppingMode
          listName={list.name}
          items={items}
          sections={sections}
          prices={prices}
          stores={storeMap}
          online={online}
          pending={pending}
          onToggle={(item) => toggle(item)}
          onNotFound={(item) => update(item.id, { on_list: false, checked: false, checked_at: null })}
          onRestore={(item) => update(item.id, { on_list: true, checked: item.checked, checked_at: item.checked_at })}
          onClose={() => setShopping(false)}
        />
      )}

      {undo && (
        <div role="status" className="fixed inset-x-4 bottom-28 z-40 mx-auto flex max-w-md items-center gap-3 rounded-full bg-foreground px-5 py-3 text-sm text-background shadow-lg md:bottom-6">
          <span className="flex-1">{undo.label}</span>
          <button onClick={() => { undo.run(); setUndo(null); }} className="rounded-full bg-lime px-3 py-1 font-medium text-foreground">Desfazer</button>
        </div>
      )}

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
      <Sheet open={panel === "online"} title="Comprar online" onClose={() => setPanel(null)}>
        <OnlineOrder items={items} prices={prices} stores={storeMap} onMarkBought={(item) => !item.checked && toggle(item)} />
      </Sheet>
      <Sheet open={panel === "pick"} title="Escolher produtos" onClose={() => setPanel(null)}>
        <ProductPicker
          items={items}
          sections={sections}
          prices={prices}
          listTotal={projection.total}
          onAdd={(ids) => {
            mutate({ kind: "update", ids, patch: { on_list: true, checked: false, checked_at: null } });
            setPanel(null);
          }}
        />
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
      <Sheet open={panel === "purchase" || panel === "nfce"} title="Registrar compra" onClose={() => setPanel(null)}>
        <PurchaseRecorder
          key={String(panel)}
          startWithNfce={panel === "nfce"}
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
              setUndo({
                label: `${onListIds.length} ${onListIds.length === 1 ? "item do cupom saiu" : "itens do cupom saíram"} da lista`,
                run: () => mutate({ kind: "update", ids: onListIds, patch: { on_list: true } }),
              });
            }
          }}
        />
      </Sheet>
    </>
  );
}
