"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ListChecks, MoreHorizontal, Pin, Plus, Receipt, Rows3 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatQty } from "@/lib/format";
import { groupBySection, guessSection, parseQuickAdd, sectionTone } from "@/lib/grocery";
import type { GroceryItem, GrocerySection } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/sheet";
import { ItemEditor } from "./item-editor";
import { StaplesPicker } from "./staples-picker";
import { SectionsEditor } from "./sections-editor";
import { PurchaseRecorder } from "./purchase-recorder";

type Panel = null | "staples" | "sections" | "purchase" | { edit: GroceryItem };

export function GroceryList() {
  const { household } = useHousehold();
  return <GroceryListInner key={household.id} />;
}

function GroceryListInner() {
  const { household } = useHousehold();
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [input, setInput] = useState("");
  const [sectionChoice, setSectionChoice] = useState<string | "">("");
  const [panel, setPanel] = useState<Panel>(null);
  const [undo, setUndo] = useState<{ label: string; run: () => void } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [s, i] = await Promise.all([
      supabase.from("grocery_sections").select("*").eq("household_id", household.id).order("position"),
      supabase.from("grocery_items").select("*").eq("household_id", household.id),
    ]);
    if (s.error || i.error) setError(ptError(s.error ?? i.error));
    setSections((s.data ?? []) as GrocerySection[]);
    setItems((i.data ?? []) as GroceryItem[]);
    setLoading(false);
  }, [household.id]);

  // Carga inicial + tempo real entre os membros da casa
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    const channel = supabase
      .channel(`grocery:${household.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "grocery_items", filter: `household_id=eq.${household.id}` },
        (payload) => {
          setItems((prev) => {
            if (payload.eventType === "DELETE") return prev.filter((x) => x.id !== (payload.old as GroceryItem).id);
            const row = payload.new as GroceryItem;
            const idx = prev.findIndex((x) => x.id === row.id);
            if (idx === -1) return [...prev, row];
            const copy = prev.slice();
            copy[idx] = row;
            return copy;
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "grocery_sections", filter: `household_id=eq.${household.id}` },
        () => load(),
      )
      .subscribe();
    const onFocus = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [household.id, load]);

  const groups = useMemo(() => groupBySection(items, sections), [items, sections]);
  const onList = items.filter((i) => i.on_list);
  const checkedCount = onList.filter((i) => i.checked).length;

  // Autocomplete com o que a casa já comprou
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

  function patchLocal(id: string, patch: Partial<GroceryItem>) {
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  async function update(id: string, patch: Partial<GroceryItem>) {
    patchLocal(id, patch);
    const { error } = await createClient().from("grocery_items").update(patch).eq("id", id);
    if (error) {
      setError(ptError(error));
      load();
    }
  }

  async function add(name: string, quantity: number | null, unit: string | null, sectionId: string | null) {
    if (!name.trim()) return;
    const { data, error } = await createClient().rpc("add_grocery_item", {
      p_household: household.id,
      p_name: name,
      p_section: sectionId,
      p_quantity: quantity,
      p_unit: unit,
    });
    if (error) return setError(ptError(error));
    const row = data as GroceryItem;
    setItems((prev) => (prev.some((x) => x.id === row.id) ? prev.map((x) => (x.id === row.id ? row : x)) : [...prev, row]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed.name) return;
    // Limpa o campo na hora para quem digita vários itens seguidos
    const { name, quantity, unit } = parsed;
    const section = effectiveSection || null;
    setInput("");
    setSectionChoice("");
    inputRef.current?.focus();
    await add(name, quantity, unit, section);
  }

  function toggle(item: GroceryItem) {
    const checked = !item.checked;
    update(item.id, { checked, checked_at: checked ? new Date().toISOString() : null });
  }

  async function clearChecked() {
    const ids = onList.filter((i) => i.checked).map((i) => i.id);
    if (!ids.length) return;
    setItems((prev) => prev.map((x) => (ids.includes(x.id) ? { ...x, on_list: false, checked: false, checked_at: null } : x)));
    const supabase = createClient();
    const { error } = await supabase
      .from("grocery_items")
      .update({ on_list: false, checked: false, checked_at: null })
      .in("id", ids);
    if (error) return setError(ptError(error));
    setUndo({
      label: `${ids.length} ${ids.length === 1 ? "item removido" : "itens removidos"} da lista`,
      run: async () => {
        await supabase.from("grocery_items").update({ on_list: true, checked: true }).in("id", ids);
        load();
      },
    });
  }

  async function removeFromList(item: GroceryItem) {
    await update(item.id, { on_list: false, checked: false, checked_at: null });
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
            <MoreHorizontal className="size-5" />
          </summary>
          <div className="absolute right-0 z-30 mt-1 w-60 overflow-hidden rounded-3xl bg-surface p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.12)]">
            <button onClick={() => setPanel("staples")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Pin className="size-4" /> Itens fixos</button>
            <button onClick={() => setPanel("sections")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Rows3 className="size-4" /> Organizar setores</button>
            <button onClick={() => setPanel("purchase")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm hover:bg-surface-2"><Receipt className="size-4" /> Registrar compra</button>
          </div>
        </details>
      </PageHeader>

      <div className="mx-auto max-w-5xl space-y-3 px-4 md:px-6">
        {/* Resumo + adicionar, em grade tipo bento */}
        <div className="grid gap-3 md:grid-cols-5">
          {onList.length > 0 && (
            <section className="card flex flex-col justify-between gap-5 bg-slate p-5 md:col-span-3 md:p-6" aria-label="Resumo da lista">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm">
                  <span className="size-1.5 rounded-full bg-foreground" aria-hidden /> Lista da semana
                </p>
                {checkedCount > 0 && <span className="chip">{checkedCount} no carrinho</span>}
              </div>
              <p className="headline text-5xl md:text-6xl">
                {onList.length - checkedCount} <span className="text-foreground/45">{onList.length - checkedCount === 1 ? "item" : "itens"} a comprar</span>
              </p>
              <div className="flex h-9 gap-1" aria-hidden>
                {groups.map(({ section, items: list }) => {
                  const left = list.filter((i) => !i.checked).length;
                  return left > 0 ? (
                    <span
                      key={section?.id ?? "none"}
                      className="flex items-end rounded-xl px-2 pb-1 text-xs text-[#141414]"
                      style={{ flexGrow: left, background: sectionTone(section?.position).fill }}
                    >
                      {left}
                    </span>
                  ) : null;
                })}
                {checkedCount > 0 && (
                  <span className="flex items-end rounded-xl bg-[#141414] px-2 pb-1 text-xs text-white" style={{ flexGrow: checkedCount }}>
                    {checkedCount}
                  </span>
                )}
              </div>
            </section>
          )}

          <form onSubmit={submit} className={`card space-y-3 p-4 md:p-5 ${onList.length > 0 ? "md:col-span-2" : "md:col-span-5"}`}>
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
              <button type="submit" className="btn-primary size-12 shrink-0 px-0" aria-label="Adicionar" disabled={!parsed.name}>
                <Plus className="size-5" />
              </button>
            </div>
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

        {error && (
          <p role="alert" className="rounded-2xl bg-peach p-3 text-sm" onClick={() => setError("")}>{error}</p>
        )}

        {loading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-[28px] bg-surface" />)}
          </div>
        ) : onList.length === 0 ? (
          <div className="card flex min-h-64 flex-col justify-between gap-6 bg-sage p-6 md:p-8">
            <p className="flex items-center gap-2 text-sm">
              <ListChecks className="size-4" aria-hidden /> Lista da semana
            </p>
            <div className="space-y-4">
              <p className="headline text-4xl md:text-5xl">
                A lista está vazia<span className="text-foreground/45">. Cada item lembra o setor e segue a ordem dos corredores.</span>
              </p>
              <button onClick={() => setPanel("staples")} className="btn-primary">Adicionar itens fixos</button>
            </div>
          </div>
        ) : (
          <>
            {checkedCount > 0 && (
              <div className="card flex flex-wrap items-center gap-3 bg-lime p-4 text-[#141414] md:px-6">
                <p className="flex-1 text-sm font-medium">{checkedCount} {checkedCount === 1 ? "item" : "itens"} no carrinho</p>
                <button onClick={() => setPanel("purchase")} className="btn min-h-10 bg-[#141414] text-white">Registrar preços</button>
                <button onClick={clearChecked} className="btn min-h-10 border border-[#141414]/20">Limpar comprados</button>
              </div>
            )}
            <div className="grid items-start gap-3 md:grid-cols-2">
              {groups.map(({ section, items: list }) => (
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
                        <button
                          onClick={() => toggle(item)}
                          className="flex min-h-13 flex-1 items-center gap-3 px-3 py-2 text-left"
                          aria-pressed={item.checked}
                          aria-label={`${item.name}${item.checked ? ", no carrinho" : ""}`}
                        >
                          <span
                            className={`flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] transition ${
                              item.checked ? "border-accent bg-accent text-accent-fg" : "border-foreground/25"
                            }`}
                          >
                            {item.checked && <Check className="size-3.5" strokeWidth={3} />}
                          </span>
                          <span className={`flex-1 ${item.checked ? "text-muted line-through" : ""}`}>
                            {item.name}
                            {item.note && <span className="block text-xs text-muted">{item.note}</span>}
                          </span>
                          {(item.quantity != null || item.unit) && (
                            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-sm text-muted">{formatQty(item.quantity, item.unit)}</span>
                          )}
                          {item.is_staple && <Pin className="size-3.5 text-muted" aria-label="item fixo" />}
                        </button>
                        <button onClick={() => setPanel({ edit: item })} className="btn-ghost size-11 shrink-0 px-0 text-muted" aria-label={`Editar ${item.name}`}>
                          <MoreHorizontal className="size-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}
      </div>

      {undo && (
        <div role="status" className="fixed inset-x-4 bottom-28 z-40 mx-auto flex max-w-md items-center gap-3 rounded-full bg-foreground px-5 py-3 text-sm text-background shadow-lg md:bottom-6">
          <span className="flex-1">{undo.label}</span>
          <button onClick={() => { undo.run(); setUndo(null); }} className="rounded-full bg-lime px-3 py-1 font-medium text-[#141414]">Desfazer</button>
        </div>
      )}

      <Sheet open={typeof panel === "object" && panel !== null} title="Editar item" onClose={() => setPanel(null)}>
        {typeof panel === "object" && panel !== null && (
          <ItemEditor
            item={items.find((i) => i.id === panel.edit.id) ?? panel.edit}
            sections={sections}
            onSave={async (patch) => { await update(panel.edit.id, patch); setPanel(null); }}
            onRemove={() => { removeFromList(panel.edit); setPanel(null); }}
          />
        )}
      </Sheet>
      <Sheet open={panel === "staples"} title="Itens fixos" onClose={() => setPanel(null)}>
        <StaplesPicker
          items={items}
          sections={sections}
          onAdd={async (ids) => {
            const supabase = createClient();
            setItems((prev) => prev.map((x) => (ids.includes(x.id) ? { ...x, on_list: true, checked: false } : x)));
            const { error } = await supabase.from("grocery_items").update({ on_list: true, checked: false, checked_at: null }).in("id", ids);
            if (error) setError(ptError(error));
            setPanel(null);
          }}
          onToggleStaple={(item) => update(item.id, { is_staple: !item.is_staple })}
        />
      </Sheet>
      <Sheet open={panel === "sections"} title="Organizar setores" onClose={() => setPanel(null)}>
        <SectionsEditor householdId={household.id} sections={sections} onChange={load} />
      </Sheet>
      <Sheet open={panel === "purchase"} title="Registrar compra" onClose={() => setPanel(null)}>
        <PurchaseRecorder
          householdId={household.id}
          items={onList.filter((i) => i.checked)}
          onDone={async (clear) => {
            setPanel(null);
            if (clear) await clearChecked();
          }}
        />
      </Sheet>
    </>
  );
}
