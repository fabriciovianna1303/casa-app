"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, LineChart, RefreshCw, TriangleAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, formatDate } from "@/lib/format";
import { checkedText, comparePaid, formatUnitPrice, lowest, productLabel, sortByChange } from "@/lib/prices";
import type { GroceryItem, GrocerySection } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/sheet";
import { ChangeText, PricePanel } from "../price-panel";
import { usePrices } from "../use-prices";

type Sort = "queda" | "alta" | "nome";

export function PricesBoard() {
  const { household } = useHousehold();
  const { byItem, stores, reload } = usePrices(household.id);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [sort, setSort] = useState<Sort>("queda");
  const [section, setSection] = useState("");
  const [store, setStore] = useState("");
  const [open, setOpen] = useState<GroceryItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [i, s] = await Promise.all([
      supabase.from("grocery_items").select("*").eq("household_id", household.id).eq("monitored", true),
      supabase.from("grocery_sections").select("*").eq("household_id", household.id).order("position"),
    ]);
    setItems((i.data ?? []) as GroceryItem[]);
    setSections((s.data ?? []) as GrocerySection[]);
    setLoading(false);
  }, [household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  async function refreshAll() {
    setRefreshing(true);
    setMsg("");
    // Itens no automático: procura de novo o mais barato (no máximo a cada 6 horas); depois atualiza os preços
    if (items.some((i) => i.auto_price !== false)) {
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

  const usedStores = useMemo(() => {
    const ids = new Set<string>();
    for (const v of byItem.values()) for (const p of v.products) ids.add(p.store_id);
    return [...ids].map((id) => stores.get(id)).filter((s) => !!s);
  }, [byItem, stores]);

  const rows = useMemo(() => {
    const list = items
      .filter((i) => !section || i.section_id === section)
      .map((item) => {
        const pr = byItem.get(item.id);
        const products = (pr?.products ?? []).filter((p) => !store || p.store_id === store);
        const best = lowest(products);
        const comparison = comparePaid(best?.last_price == null ? null : Number(best.last_price), pr?.paid?.price);
        return { itemId: item.id, item, products, best, paid: pr?.paid ?? null, comparison };
      })
      .filter((r) => !store || r.products.length > 0);
    return sortByChange(list, sort, (r) => r.item.name);
  }, [items, byItem, section, store, sort]);

  const down = rows.filter((r) => r.comparison?.direction === "down").length;
  const up = rows.filter((r) => r.comparison?.direction === "up").length;
  const broken = usedStores.filter((s) => s.status === "broken");

  return (
    <>
      <PageHeader title="Preços">
        <Link href="/mercado" className="btn-ghost min-h-11 gap-1.5 px-3 text-sm"><ArrowLeft className="size-4" aria-hidden /> Lista</Link>
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-3 px-4 pb-8 md:px-6">
        <section className="card flex flex-col gap-5 bg-lilac p-5 md:p-6" aria-label="Resumo dos preços">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm"><LineChart className="size-4" aria-hidden /> Itens monitorados</p>
            <button onClick={refreshAll} disabled={refreshing} className="btn min-h-10 gap-1.5 bg-[#141414] px-4 text-sm text-white">
              <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden /> {refreshing ? "Atualizando…" : "Atualizar tudo"}
            </button>
          </div>
          <p className="headline text-4xl md:text-5xl">
            {items.length} {items.length === 1 ? "item" : "itens"}
            <span className="text-foreground/55">
              {" "}· {down} abaixo e {up} acima do preço pago
            </span>
          </p>
        </section>

        {broken.map((s) => (
          <p key={s.id} role="status" className="flex items-center gap-2 rounded-2xl bg-peach p-3 text-sm">
            <TriangleAlert className="size-4 shrink-0" aria-hidden /> O site do {s.name} não respondeu na última coleta. Mostrando o último preço conhecido.
          </p>
        ))}
        {msg && <p role="status" className="rounded-2xl bg-sky p-3 text-sm">{msg}</p>}

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Ordenar e filtrar">
          {(["queda", "alta", "nome"] as Sort[]).map((s) => (
            <button key={s} onClick={() => setSort(s)} aria-pressed={sort === s} className={`chip ${sort === s ? "border-transparent bg-[#141414] text-white" : ""}`}>
              {s === "queda" ? "Maior queda" : s === "alta" ? "Maior alta" : "Nome"}
            </button>
          ))}
          <select className="chip max-w-full bg-transparent" value={section} onChange={(e) => setSection(e.target.value)} aria-label="Filtrar por setor">
            <option value="">Todos os setores</option>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name}</option>)}
          </select>
          {usedStores.length > 1 && (
            <select className="chip max-w-full bg-transparent" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Filtrar por loja">
              <option value="">Todas as lojas</option>
              {usedStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-36 animate-pulse rounded-[28px] bg-surface" />)}</div>
        ) : items.length === 0 ? (
          <div className="card space-y-3 bg-sage p-6">
            <p className="headline text-3xl">Nenhum item monitorado<span className="text-foreground/55">. Abra um item da lista e vincule o produto de cada loja.</span></p>
            <Link href="/mercado" className="btn-primary">Ir para a lista</Link>
          </div>
        ) : (
          <ul className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {rows.map((r) => (
              <li key={r.itemId} className="min-w-0">
                <button onClick={() => setOpen(r.item)} className="card w-full space-y-3 p-4 text-left md:p-5" data-testid="price-row">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
                    <p className="min-w-0 text-lg font-medium tracking-[-0.02em]">{r.item.name}</p>
                    {r.paid && <span className="chip shrink-0 text-xs">pago {formatBRL(r.paid.price)} em {formatDate(r.paid.at + "T12:00:00").slice(0, 5)}</span>}
                  </div>
                  {r.products.length === 0 ? (
                    <p className="text-sm text-muted">Sem produto vinculado. Toque para vincular.</p>
                  ) : (
                    <ul className="space-y-2">
                      {r.products.map((p) => (
                        <li key={p.id} className="flex items-baseline gap-3 text-sm">
                          <span className="w-28 shrink-0 text-muted">{stores.get(p.store_id)?.name}</span>
                          <span className="min-w-0 flex-1 break-words">{productLabel(p).replace(/ (?=(?:kg|g|L|ml|un)$)/, "\u00a0") || p.name}</span>
                          <span className={`shrink-0 font-medium ${r.best?.id === p.id && r.products.length > 1 ? "rounded-full bg-sage px-2" : ""}`}>
                            {p.last_price == null || p.last_available === false ? "—" : formatBRL(Number(p.last_price))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.comparison && r.best && (
                    <div className="space-y-0.5">
                      <ChangeText cmp={r.comparison} paidAt={r.paid?.at ?? null} />
                      <p className="text-xs text-muted">
                        Menor preço atual: {stores.get(r.best.store_id)?.name}
                        {formatUnitPrice(r.best) ? ` · ${formatUnitPrice(r.best)}` : ""} · consultado {checkedText(r.best.last_checked_at)}
                      </p>
                    </div>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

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
