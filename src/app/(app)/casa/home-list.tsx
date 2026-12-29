"use client";

import { readScreen, writeScreen } from "@/lib/screen-cache";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, Check, ExternalLink, Plus, RefreshCw, Rows3, Sofa } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL } from "@/lib/format";
import { groupByRoom, priorityLabel, totalsByPriority } from "@/lib/home";
import { formatDay, todaySP } from "@/lib/dates";
import type { HomeItem, Room } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/sheet";
import { Masonry } from "@/components/masonry";
import { AttachmentPreview } from "@/components/attachment-field";
import { removeAttachment } from "@/lib/attachments";
import { HomeItemEditor, type HomeItemDraft } from "./home-item-editor";
import { RoomsEditor } from "./rooms-editor";

type Panel = null | "rooms" | { edit: HomeItem | null };

const PRIORITY_STYLE = {
  precisa: "bg-peach text-foreground border-transparent",
  quero: "bg-lilac text-foreground border-transparent",
  um_dia: "",
} as const;

export function HomeList() {
  const { household } = useHousehold();
  return <HomeListInner key={household.id} />;
}

function HomeListInner() {
  const { household } = useHousehold();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [items, setItems] = useState<HomeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<string>("todos");
  const [panel, setPanel] = useState<Panel>(null);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState("");

  const load = useCallback(async () => {
    const supabase = createClient();
    const [r, i] = await Promise.all([
      supabase.from("rooms").select("*").eq("household_id", household.id).order("position"),
      supabase.from("home_items").select("*").eq("household_id", household.id).order("created_at"),
    ]);
    if (r.error || i.error) {
      // Sem resposta: fica com a cópia do aparelho, se houver
      if (!readScreen(`casa:${household.id}`)) setError(ptError(r.error ?? i.error));
      setLoading(false);
      return;
    }
    setRooms((r.data ?? []) as Room[]);
    setItems((i.data ?? []) as HomeItem[]);
    setLoading(false);
  }, [household.id]);

  // Abre na hora com a última cópia no aparelho
  useEffect(() => {
    const snap = readScreen<{ rooms: Room[]; items: HomeItem[] }>(`casa:${household.id}`);
    if (!snap) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
    setRooms(snap.rooms);
    setItems(snap.items);
    setLoading(false);
  }, [household.id]);

  // Guarda a tela no aparelho a cada mudança
  useEffect(() => {
    if (!loading) writeScreen(`casa:${household.id}`, { rooms, items });
  }, [household.id, loading, rooms, items]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    const channel = supabase
      .channel(`home:${household.id}:${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "home_items", filter: `household_id=eq.${household.id}` }, (payload) => {
        setItems((prev) => {
          if (payload.eventType === "DELETE") return prev.filter((x) => x.id !== (payload.old as HomeItem).id);
          const row = payload.new as HomeItem;
          return prev.some((x) => x.id === row.id) ? prev.map((x) => (x.id === row.id ? row : x)) : [...prev, row];
        });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [household.id, load]);

  const groups = useMemo(() => groupByRoom(items, rooms), [items, rooms]);
  const visible = filter === "todos" ? groups : groups.filter((g) => (g.room?.id ?? "none") === filter);
  const open = items.filter((i) => i.status === "a_comprar");
  const bought = items.filter((i) => i.status === "comprado").sort((a, b) => (b.bought_at ?? "").localeCompare(a.bought_at ?? ""));
  const total = groups.reduce((s, g) => s + g.total, 0);
  const missing = groups.reduce((s, g) => s + g.missingPrice, 0);
  const byPriority = totalsByPriority(items);

  /**
   * Salva sem esperar o servidor: o painel fecha e a lista muda na hora; a gravação segue por trás.
   * Se falhar, o item volta como estava e o erro aparece no topo da tela.
   */
  function save(item: HomeItem | null, draft: HomeItemDraft): void {
    const supabase = createClient();
    const patch = {
      ...draft,
      bought_at: draft.status === "comprado" ? (item?.bought_at ?? todaySP()) : null,
    };
    setError("");
    setPanel(null);
    if (item) {
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, ...patch } : x)));
      supabase
        .from("home_items")
        .update(patch)
        .eq("id", item.id)
        .then(({ error }) => {
          if (error) {
            setError(`Não salvou “${draft.name}”: ${ptError(error)}`);
            load();
            return;
          }
          if (item.photo_path && item.photo_path !== draft.photo_path) removeAttachment(item.photo_path);
        });
    } else {
      // O id nasce aqui para o item aparecer já, e o retorno do tempo real não duplicá-lo
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const row = { ...patch, id, household_id: household.id } as const;
      setItems((prev) => [...prev, { ...row, created_at: now, updated_at: now } as HomeItem]);
      supabase
        .from("home_items")
        .insert(row)
        .then(({ error }) => {
          if (!error) return;
          setItems((prev) => prev.filter((x) => x.id !== id));
          setError(`Não salvou “${draft.name}”: ${ptError(error)}`);
        });
    }
  }

  /** Confere agora, na página de cada loja, o preço dos itens com link (os conferidos há menos de 30 min ficam). */
  async function checkPrices() {
    setChecking(true);
    setCheckMsg("");
    const { data, error } = await createClient().functions.invoke("precos", { body: { action: "home_check", householdId: household.id } });
    setChecking(false);
    if (error || !data || data.error) return setCheckMsg("Não deu para conferir agora. Tente mais tarde.");
    await load();
    const n = data.checked as number;
    setCheckMsg(
      !n
        ? "Todos os preços já foram conferidos há pouco."
        : `${n} ${n === 1 ? "item conferido" : "itens conferidos"}${data.changed ? `, ${data.changed} com preço novo` : ", sem mudança de preço"}${data.failed ? `; ${data.failed} sem leitura` : ""}.`,
    );
  }

  async function setStatus(item: HomeItem, status: HomeItem["status"]) {
    const patch = { status, bought_at: status === "comprado" ? todaySP() : null };
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, ...patch } : x)));
    const { error } = await createClient().from("home_items").update(patch).eq("id", item.id);
    if (error) {
      setError(ptError(error));
      load();
    }
  }

  async function remove(item: HomeItem) {
    if (!confirm(`Apagar “${item.name}”?`)) return;
    setItems((prev) => prev.filter((x) => x.id !== item.id));
    setPanel(null);
    const { error } = await createClient().from("home_items").delete().eq("id", item.id);
    if (error) return setError(ptError(error));
    if (item.photo_path) removeAttachment(item.photo_path);
  }

  const defaultRoom = filter !== "todos" && filter !== "none" ? filter : null;

  return (
    <>
      <PageHeader title="Casa">
        <button onClick={() => setPanel("rooms")} className="btn-ghost size-11 px-0" aria-label="Organizar cômodos">
          <Rows3 className="size-5" />
        </button>
        <button onClick={checkPrices} disabled={checking} className="btn-ghost size-11 px-0" aria-label="Conferir preços dos links">
          <RefreshCw className={`size-5 ${checking ? "animate-spin" : ""}`} />
        </button>
        <button onClick={() => setPanel({ edit: null })} className="btn-primary size-11 px-0" aria-label="Novo item da casa">
          <Plus className="size-5" />
        </button>
      </PageHeader>

      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm" onClick={() => setError("")}>{error}</p>}
        {(checking || checkMsg) && (
          <p role="status" className="rounded-2xl bg-surface p-3 text-sm text-muted" onClick={() => setCheckMsg("")}>
            {checking ? "Conferindo os preços nas lojas…" : checkMsg}
          </p>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[0, 1, 2].map((i) => <div key={i} className="h-36 animate-pulse rounded-[28px] bg-surface" />)}
          </div>
        ) : open.length === 0 && bought.length === 0 ? (
          <div className="card flex min-h-72 flex-col justify-between gap-6 bg-sage p-6 md:p-8">
            <p className="flex items-center gap-2 text-sm"><Sofa className="size-4" aria-hidden /> Compras da casa</p>
            <div className="space-y-4">
              <p className="headline text-4xl md:text-5xl">
                Nada anotado ainda<span className="text-foreground/55">. Guarde aqui o que falta em cada cômodo, com preço e link.</span>
              </p>
              <button onClick={() => setPanel({ edit: null })} className="btn-primary">Adicionar primeiro item</button>
            </div>
          </div>
        ) : (
          <>
            <section className="card flex flex-col gap-5 bg-sage p-5 md:p-6" aria-label="Resumo das compras da casa">
              <p className="flex items-center gap-2 text-sm"><span className="size-1.5 rounded-full bg-foreground" aria-hidden /> Total estimado</p>
              <p className="headline text-5xl md:text-6xl">
                {formatBRL(total)} <span className="text-foreground/55">em {open.length} {open.length === 1 ? "item" : "itens"}</span>
              </p>
              <div className="flex flex-wrap gap-2 text-sm">
                {byPriority.map((p) =>
                  p.count ? (
                    <span key={p.id} className={`chip ${PRIORITY_STYLE[p.id]}`}>
                      {p.label}: {p.count}{p.total > 0 ? ` · ${formatBRL(p.total)}` : ""}
                    </span>
                  ) : null,
                )}
                {missing > 0 && <span className="chip">{missing} sem preço</span>}
              </div>
            </section>

            <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0" aria-label="Filtrar por cômodo">
              {[{ id: "todos", label: "Todos" }, ...groups.map((g) => ({ id: g.room?.id ?? "none", label: `${g.room?.icon ?? ""} ${g.room?.name ?? "Sem cômodo"}`.trim() }))].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  aria-pressed={filter === f.id}
                  className={`chip min-h-10 shrink-0 ${filter === f.id ? "border-transparent bg-accent text-accent-fg" : "bg-surface"}`}
                >
                  {f.label}
                </button>
              ))}
            </nav>

            {visible.some((g) => g.items.length === 0) && (
              <div className="flex flex-wrap items-center gap-2 px-1 text-sm" aria-label="Cômodos sem itens">
                <span className="text-muted">Sem itens:</span>
                {visible.filter((g) => g.items.length === 0).map((g) => (
                  <button key={g.room?.id ?? "none"} onClick={() => { setFilter(g.room?.id ?? "todos"); setPanel({ edit: null }); }} className="chip min-h-10 bg-surface" aria-label={`Adicionar item em ${g.room?.name ?? "Sem cômodo"}`}>
                    <Plus className="size-3.5" aria-hidden /> {g.room?.icon} {g.room?.name ?? "Sem cômodo"}
                  </button>
                ))}
              </div>
            )}
            <Masonry
              items={visible.filter((g) => g.items.length > 0)}
              getKey={(g) => g.room?.id ?? "none"}
              weight={(g) => g.items.length + 1.5}
              render={(g) => (
                <section key={g.room?.id ?? "none"} className="card p-2" aria-label={g.room?.name ?? "Sem cômodo"}>
                  <h2 className="flex items-center gap-2 px-3 pt-3 pb-2">
                    <span aria-hidden>{g.room?.icon ?? "📦"}</span>
                    <span className="flex-1 text-lg font-medium tracking-[-0.02em]">{g.room?.name ?? "Sem cômodo"}</span>
                    <span className="text-sm text-muted">{g.total > 0 ? formatBRL(g.total) : ""}</span>
                  </h2>
                  {g.items.length === 0 ? (
                    <button onClick={() => { setFilter(g.room?.id ?? "todos"); setPanel({ edit: null }); }} className="mx-3 mb-3 text-sm text-muted underline-offset-4 hover:underline">
                      Adicionar item neste cômodo
                    </button>
                  ) : (
                    <ul>
                      {g.items.map((item) => (
                        <li key={item.id} className="flex items-center rounded-2xl hover:bg-surface-2">
                          <button
                            onClick={() => setStatus(item, "comprado")}
                            className="flex size-11 shrink-0 items-center justify-center"
                            aria-label={`Marcar ${item.name} como comprado`}
                          >
                            <span className="size-6 rounded-full border-[1.5px] border-foreground/25" />
                          </button>
                          <button onClick={() => setPanel({ edit: item })} className="flex min-h-13 min-w-0 flex-1 items-center gap-3 py-3 pr-2 text-left" aria-label={`Editar ${[item.brand, item.name].filter(Boolean).join(" ")}`}>
                            {item.photo_path ? <AttachmentPreview path={item.photo_path} link={false} className="size-10 shrink-0" />
                              : g.items.some((x) => x.photo_path) && <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-2" aria-hidden>{g.room?.icon ?? "📦"}</span>}
                            <span className="min-w-0 flex-1">
                              {item.brand && <span className="block truncate text-xs font-medium tracking-wide text-muted">{item.brand}</span>}
                              <span className="line-clamp-2 break-words">{item.name}</span>
                              <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm">
                                {item.estimated_price != null ? <span className="font-medium tabular-nums">{formatBRL(Number(item.estimated_price))}</span> : <span className="text-muted">Sem preço</span>}
                                {item.previous_price != null && item.estimated_price != null && Number(item.previous_price) > Number(item.estimated_price) && (
                                  <span className="flex items-center gap-0.5 text-xs text-down" title={`Antes: ${formatBRL(Number(item.previous_price))}`}>
                                    <ArrowDown className="size-3" aria-hidden /> {formatBRL(Number(item.previous_price) - Number(item.estimated_price))}
                                    <span className="sr-only"> mais barato que antes</span>
                                  </span>
                                )}
                              </span>
                              <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                                <span className={`rounded-full border border-border px-2 py-0.5 ${PRIORITY_STYLE[item.priority]}`}>{priorityLabel(item.priority)}</span>
                                <span className="shrink-0">desde {new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(new Date(item.created_at))}</span>
                                {item.store_name && <span className="truncate">{item.store_name}</span>}
                                {!item.store_name && item.note && <span className="truncate">{item.note}</span>}
                              </span>
                            </span>
                          </button>
                          {item.store_url ? (
                            <a href={item.store_url} target="_blank" rel="noreferrer" className="btn-ghost size-11 shrink-0 px-0 text-muted" aria-label={`Abrir loja de ${item.name}`}>
                              <ExternalLink className="size-4" />
                            </a>
                          ) : (
                            <span className="size-11 shrink-0" aria-hidden />
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            />

            {bought.length > 0 && (
              <details className="card p-2">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 text-lg font-medium tracking-[-0.02em]">
                  <Check className="size-4" aria-hidden /> <span className="flex-1">Comprados</span>
                  <span className="text-sm font-normal text-muted">{bought.length}</span>
                </summary>
                <ul>
                  {bought.map((item) => (
                    <li key={item.id} className="flex items-center gap-3 rounded-2xl px-3 py-2">
                      <span className="flex-1 text-muted line-through">{item.name}</span>
                      {item.bought_at && <span className="text-xs text-muted">{formatDay(item.bought_at)}</span>}
                      <button onClick={() => setStatus(item, "a_comprar")} className="chip">Voltar para a lista</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>

      <Sheet open={typeof panel === "object" && panel !== null} title={typeof panel === "object" && panel?.edit ? "Editar item" : "Novo item da casa"} onClose={() => setPanel(null)}>
        {typeof panel === "object" && panel !== null && (
          <HomeItemEditor
            householdId={household.id}
            item={panel.edit}
            rooms={rooms}
            defaultRoom={defaultRoom}
            onSave={(d) => save(panel.edit, d)}
            onDelete={panel.edit ? () => remove(panel.edit!) : undefined}
          />
        )}
      </Sheet>
      <Sheet open={panel === "rooms"} title="Organizar cômodos" onClose={() => setPanel(null)}>
        <RoomsEditor householdId={household.id} rooms={rooms} onChange={load} />
      </Sheet>
    </>
  );
}
