"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Link2, Minus, RefreshCw, Search, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatDate } from "@/lib/format";
import {
  brandMatch,
  checkedText,
  comparePaid,
  formatUnitPrice,
  paidText,
  sparkline,
  unitPrice,
  type BrandMatch,
} from "@/lib/prices";
import type { GroceryItem, PriceCandidate, PriceSnapshot, Store, StoreProduct } from "@/lib/types";

type HouseholdStore = { store_id: string; location: string | null; store: Store };
export type LastPurchase = { price_paid: number; store_name: string | null; purchased_at: string; quantity: number | null; unit: string | null };

async function callPrices(body: Record<string, unknown>) {
  const { data, error } = await createClient().functions.invoke("precos", { body });
  if (error) {
    let msg = "Não deu para falar com a loja agora.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const j = await ctx.json();
        if (j?.error) msg = j.error;
      } catch {}
    }
    throw new Error(msg);
  }
  return data;
}

export function PricePanel({ item, last }: { item: GroceryItem; last: LastPurchase | null }) {
  const [stores, setStores] = useState<HouseholdStore[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [snaps, setSnaps] = useState<PriceSnapshot[]>([]);
  const [monitored, setMonitored] = useState(!!item.monitored);
  const [preferred, setPreferred] = useState(item.preferred_brand ?? "");
  const [accepted, setAccepted] = useState((item.accepted_brands ?? []).join(", "));
  const [linking, setLinking] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const refreshedOnce = useRef(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [hs, sp] = await Promise.all([
      supabase.from("household_stores").select("store_id, location, store:stores(*)").eq("household_id", item.household_id),
      supabase.from("store_products").select("*").eq("item_id", item.id).order("created_at"),
    ]);
    const prods = (sp.data ?? []) as StoreProduct[];
    setStores(((hs.data ?? []) as unknown as HouseholdStore[]).filter((s) => s.store?.status !== "planned"));
    setProducts(prods);
    if (prods.length) {
      const since = new Date(Date.now() - 90 * 86400000).toISOString();
      const { data } = await supabase
        .from("price_snapshots")
        .select("id, store_product_id, price, list_price, on_sale, unit_price, available, source, collected_at")
        .in("store_product_id", prods.map((p) => p.id))
        .gte("collected_at", since)
        .order("collected_at");
      setSnaps((data ?? []) as PriceSnapshot[]);
    } else setSnaps([]);
    setLoading(false);
    return prods;
  }, [item.household_id, item.id]);

  const refresh = useCallback(
    async (force = false) => {
      setRefreshing(true);
      setMsg("");
      try {
        const r = await callPrices({ action: "refresh", householdId: item.household_id, itemId: item.id, force });
        if (r?.failed) setMsg(`${r.failed} ${r.failed === 1 ? "loja não respondeu" : "lojas não responderam"}. Mostrando o último preço conhecido.`);
      } catch (e) {
        setMsg((e as Error).message);
      }
      await load();
      setRefreshing(false);
    },
    [item.household_id, item.id, load],
  );

  // Ao abrir: carrega e atualiza o preço (é assim que o Tauste é consultado)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load().then((prods) => {
      if (!refreshedOnce.current && prods.length && navigator.onLine) {
        refreshedOnce.current = true;
        refresh();
      }
    });
  }, [load, refresh]);

  async function saveMonitoring(patch: Partial<GroceryItem>) {
    const { error } = await createClient().from("grocery_items").update(patch).eq("id", item.id);
    if (error) setMsg(ptError(error));
  }

  async function toggleMonitored() {
    const next = !monitored;
    setMonitored(next);
    await saveMonitoring({ monitored: next });
  }

  async function unlink(p: StoreProduct) {
    const { error } = await createClient().from("store_products").delete().eq("id", p.id);
    if (error) setMsg(ptError(error));
    else load();
  }

  const acceptedList = accepted.split(",").map((s) => s.trim()).filter(Boolean);

  return (
    <section className="space-y-3 rounded-[22px] bg-surface-2 p-3" aria-label="Preços nas lojas">
      <div className="flex items-center gap-3 px-1">
        <p className="flex-1 font-medium tracking-[-0.02em]">Preços nas lojas</p>
        {products.length > 0 && (
          <button type="button" onClick={() => refresh(true)} disabled={refreshing} className="btn-ghost min-h-10 gap-1.5 px-3 text-sm">
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden /> {refreshing ? "Atualizando…" : "Atualizar"}
          </button>
        )}
      </div>

      <label className="flex min-h-11 items-center gap-3 px-1">
        <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={monitored} onChange={toggleMonitored} />
        <span className="flex-1">
          Monitorar preço
          <span className="block text-xs text-muted">Entra no histórico e, na próxima fase, nos alertas.</span>
        </span>
      </label>

      {monitored && (
        <div className="grid grid-cols-2 gap-2 px-1">
          <div>
            <label htmlFor="pbrand" className="label">Marca preferida</label>
            <input
              id="pbrand"
              className="input"
              placeholder="Ex.: Tio João"
              value={preferred}
              onChange={(e) => setPreferred(e.target.value)}
              onBlur={() => saveMonitoring({ preferred_brand: preferred.trim() || null })}
            />
          </div>
          <div>
            <label htmlFor="pacc" className="label">Similares aceitas</label>
            <input
              id="pacc"
              className="input"
              placeholder="Ex.: Camil, Prato Fino"
              value={accepted}
              onChange={(e) => setAccepted(e.target.value)}
              onBlur={() => saveMonitoring({ accepted_brands: acceptedList })}
            />
          </div>
        </div>
      )}

      {loading ? (
        <div className="h-20 animate-pulse rounded-2xl bg-surface" />
      ) : stores.length === 0 ? (
        <p className="px-1 text-sm text-muted">Escolha os supermercados da casa em Ajustes para ver preços.</p>
      ) : (
        stores.map((s) => {
          const list = products.filter((p) => p.store_id === s.store_id);
          const locLabel = s.store.locations?.find((l) => l.id === s.location)?.label;
          return (
            <div key={s.store_id} className="space-y-2 rounded-2xl bg-surface p-3" data-testid={`store-${s.store_id}`}>
              <p className="flex items-center gap-2 text-sm">
                <span className="font-medium">{s.store.name}</span>
                {locLabel && <span className="text-muted">{locLabel}</span>}
                {s.store.status === "broken" && <span className="rounded-full bg-peach px-2 py-0.5 text-xs text-foreground">site com falha</span>}
              </p>
              {list.map((p) => (
                <LinkedRow key={p.id} p={p} snaps={snaps.filter((x) => x.store_product_id === p.id)} last={last} onUnlink={() => unlink(p)} />
              ))}
              {!s.location ? (
                <p className="text-xs text-muted">Escolha a unidade do {s.store.name} em Ajustes.</p>
              ) : linking === s.store_id ? (
                <ProductSearch
                  item={item}
                  store={s}
                  preferred={preferred.trim() || null}
                  accepted={acceptedList}
                  onCancel={() => setLinking(null)}
                  onLinked={async () => {
                    setLinking(null);
                    if (!monitored) {
                      setMonitored(true);
                      await saveMonitoring({ monitored: true });
                    }
                    load();
                  }}
                />
              ) : (
                <button type="button" onClick={() => setLinking(s.store_id)} className="chip">
                  <Link2 className="size-3.5" aria-hidden /> {list.length ? "Vincular outro produto" : "Vincular produto"}
                </button>
              )}
            </div>
          );
        })
      )}
      {msg && <p role="status" className="px-1 text-sm text-muted">{msg}</p>}
    </section>
  );
}

function LinkedRow({ p, snaps, last, onUnlink }: { p: StoreProduct; snaps: PriceSnapshot[]; last: LastPurchase | null; onUnlink: () => void }) {
  const price = p.last_price == null ? null : Number(p.last_price);
  const list = p.last_list_price == null ? null : Number(p.last_list_price);
  const cmp = comparePaid(price, last ? Number(last.price_paid) : null);
  const unit = formatUnitPrice(p);
  const failing = p.last_error && (!p.last_checked_at || Date.parse(p.last_error_at ?? "") > Date.parse(p.last_checked_at));
  const points = useMemo(() => sparkline(snaps), [snaps]);
  return (
    <div className="flex gap-3" data-testid="linked-product">
      {p.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagem da loja, tamanho pequeno
        <img src={p.image_url} alt="" className="size-14 shrink-0 rounded-xl bg-white object-contain" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
      ) : (
        <span className="size-14 shrink-0 rounded-xl bg-surface-2" aria-hidden />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm leading-snug">
          {p.name}
          {p.is_similar && <span className="ml-1.5 rounded-full bg-lilac px-2 py-0.5 text-xs text-foreground">similar</span>}
        </p>
        {price == null || p.last_available === false ? (
          <p className="text-sm text-muted">
            {failing
              ? `Preço indisponível desde ${formatDate(p.last_error_at!)}`
              : p.last_available === false
                ? "Fora de estoque na loja"
                : "Preço ainda não consultado"}
          </p>
        ) : (
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xl font-medium tracking-[-0.02em]">{formatBRL(price)}</span>
            {list != null && list > price && <span className="text-sm text-muted line-through">{formatBRL(list)}</span>}
            {unit && <span className="text-xs text-muted">{unit}</span>}
          </p>
        )}
        {cmp && price != null && <ChangeText cmp={cmp} paidAt={last?.purchased_at ?? null} />}
        <p className="text-xs text-muted">
          {failing && price != null ? `Último preço de ${checkedText(p.last_checked_at)}; a loja não respondeu depois` : `Consultado ${checkedText(p.last_checked_at)}`}
        </p>
        {points.length >= 2 && <Spark points={points} label={`Preço de ${p.name} nos últimos 90 dias`} />}
      </div>
      <div className="flex flex-col items-end gap-1">
        {p.url && (
          <a href={p.url} target="_blank" rel="noopener noreferrer" className="btn-ghost size-9 px-0 text-muted" aria-label={`Abrir ${p.name} no site`}>
            <ExternalLink className="size-4" />
          </a>
        )}
        <button type="button" onClick={onUnlink} className="btn-ghost size-9 px-0 text-muted" aria-label={`Desvincular ${p.name}`}>
          <Trash2 className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function ChangeText({ cmp, paidAt, compact = false }: { cmp: NonNullable<ReturnType<typeof comparePaid>>; paidAt: string | null; compact?: boolean }) {
  const Icon = cmp.direction === "down" ? ArrowDown : cmp.direction === "up" ? ArrowUp : Minus;
  const tone = cmp.direction === "down" ? "text-down" : cmp.direction === "up" ? "text-up" : "text-muted";
  const text = paidText(cmp, compact ? null : paidAt);
  return (
    <p className={`flex items-center gap-1 text-xs font-medium ${tone}`}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span>
        {text}
        {!compact && cmp.direction !== "same" && ` (${cmp.diff > 0 ? "+" : "−"}${formatBRL(Math.abs(cmp.diff))})`}
      </span>
    </p>
  );
}

function Spark({ points, label }: { points: { t: number; price: number }[]; label: string }) {
  const w = 160;
  const h = 32;
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const lo = Math.min(...points.map((p) => p.price));
  const hi = Math.max(...points.map((p) => p.price));
  const x = (t: number) => (t1 === t0 ? w : ((t - t0) / (t1 - t0)) * (w - 4) + 2);
  const y = (v: number) => (hi === lo ? h / 2 : h - 3 - ((v - lo) / (hi - lo)) * (h - 6));
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.price).toFixed(1)}`).join(" ");
  const lastP = points[points.length - 1];
  return (
    <figure className="flex items-center gap-2">
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={`${label}: de ${formatBRL(points[0].price)} a ${formatBRL(lastP.price)}, mínimo ${formatBRL(lo)}, máximo ${formatBRL(hi)}`}>
        <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(lastP.t)} cy={y(lastP.price)} r={3} fill="currentColor" stroke="var(--surface)" strokeWidth={2} />
      </svg>
      <figcaption className="text-xs text-muted">
        {formatBRL(lo)}–{formatBRL(hi)} em 90 dias
      </figcaption>
    </figure>
  );
}

const MATCH_LABEL: Record<BrandMatch, string> = { preferred: "marca preferida", accepted: "similar aceita", other: "outra marca" };

function ProductSearch({
  item,
  store,
  preferred,
  accepted,
  onCancel,
  onLinked,
}: {
  item: GroceryItem;
  store: HouseholdStore;
  preferred: string | null;
  accepted: string[];
  onCancel: () => void;
  onLinked: () => void;
}) {
  const [q, setQ] = useState([item.name, preferred].filter(Boolean).join(" "));
  const [results, setResults] = useState<PriceCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState<string | null>(null);

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await callPrices({ action: "search", householdId: item.household_id, storeId: store.store_id, query: q });
      setResults(r.results as PriceCandidate[]);
    } catch (e2) {
      setErr((e2 as Error).message);
    }
    setBusy(false);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- primeira busca ao abrir
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function link(c: PriceCandidate, match: BrandMatch) {
    setSaving(c.externalId);
    const supabase = createClient();
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("store_products")
      .insert({
        household_id: item.household_id,
        item_id: item.id,
        store_id: store.store_id,
        location: store.location,
        external_id: c.externalId,
        name: c.name,
        brand: c.brand,
        url: c.url,
        image_url: c.imageUrl,
        pack_qty: c.pack?.qty ?? null,
        pack_unit: c.pack?.unit ?? null,
        is_similar: !!preferred && match !== "preferred",
        last_price: c.price,
        last_list_price: c.listPrice,
        last_available: c.available,
        last_checked_at: now,
      })
      .select("id")
      .single();
    if (!error && data && c.price != null) {
      await supabase.from("price_snapshots").insert({
        household_id: item.household_id,
        store_product_id: data.id,
        price: c.price,
        list_price: c.listPrice,
        on_sale: c.onSale,
        unit_price: unitPrice(c.price, c.pack)?.value ?? null,
        available: c.available,
        source: "manual",
        collected_at: now,
      });
    }
    setSaving(null);
    if (error) setErr(error.code === "23505" ? "Este produto já está vinculado." : ptError(error));
    else onLinked();
  }

  const ordered = useMemo(() => {
    if (!results) return [];
    const rank: Record<BrandMatch, number> = { preferred: 0, accepted: 1, other: 2 };
    return results
      .map((c) => ({ c, match: brandMatch(c, preferred, accepted) }))
      .sort((a, b) => rank[a.match] - rank[b.match]);
  }, [results, preferred, accepted]);

  return (
    <div className="space-y-2">
      <form onSubmit={run} className="flex gap-2">
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Buscar no ${store.store.name}`} />
        <button type="submit" className="btn-primary size-12 shrink-0 px-0" aria-label="Buscar" disabled={busy}>
          <Search className="size-5" />
        </button>
      </form>
      {busy && <div className="h-16 animate-pulse rounded-2xl bg-surface-2" />}
      {err && <p role="alert" className="rounded-xl bg-peach p-2.5 text-sm text-foreground">{err}</p>}
      {results && !busy && ordered.length === 0 && <p className="text-sm text-muted">Nada encontrado. Tente outro nome.</p>}
      <ul className="max-h-80 space-y-1.5 overflow-y-auto" aria-label={`Resultados no ${store.store.name}`}>
        {ordered.map(({ c, match }) => {
          const u = unitPrice(c.price, c.pack);
          return (
            <li key={c.externalId} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-2">
              {c.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- imagem da loja
                <img src={c.imageUrl} alt="" className="size-12 shrink-0 rounded-lg bg-white object-contain" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
              ) : (
                <span className="size-12 shrink-0 rounded-lg bg-surface" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug">{c.name}</p>
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  {c.price != null ? <strong className="font-medium">{formatBRL(c.price)}</strong> : <span className="text-muted">sem preço</span>}
                  {c.onSale && c.listPrice != null && <span className="text-xs text-muted line-through">{formatBRL(c.listPrice)}</span>}
                  {u && <span className="text-xs text-muted">{formatBRL(u.value)}/{u.per}</span>}
                </p>
                {preferred && (
                  <span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs text-foreground ${match === "preferred" ? "bg-sage" : "bg-lilac"}`}>
                    {MATCH_LABEL[match]}
                  </span>
                )}
              </div>
              <button type="button" onClick={() => link(c, match)} disabled={saving !== null} className="btn-secondary min-h-10 shrink-0 px-3 text-sm">
                {saving === c.externalId ? "…" : "Vincular"}
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={onCancel} className="text-sm text-muted underline">Cancelar</button>
    </div>
  );
}
