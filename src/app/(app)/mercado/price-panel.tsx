"use client";

import { Sheet, useSheetDirty } from "@/components/sheet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Link2, Minus, RefreshCw, Search, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { MatchTag } from "@/components/match-tag";
import { formatBRL, formatDate } from "@/lib/format";
import {
  brandMatch,
  checkedText,
  compareWithPaid,
  paidPack,
  type Comparison,
  formatUnitPrice,
  paidText,
  productLabel,
  sparkline,
  unitPrice,
  type BrandMatch,
} from "@/lib/prices";
import { LineChart, SERIES } from "@/components/charts";
import type { GroceryItem, PriceCandidate, PriceSnapshot, Store, StoreProduct } from "@/lib/types";

type HouseholdStore = { store_id: string; location: string | null; store: Store };
export type LastPurchase = { price_paid: number; store_name: string | null; purchased_at: string; quantity: number | null; unit: string | null; pack_qty?: number | null; pack_unit?: string | null };

export async function callPrices(body: Record<string, unknown>) {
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

/** Liga um produto do site ao item da casa e guarda o preço de hoje. Devolve o erro, se houver. */
export async function linkProduct(item: GroceryItem, storeId: string, location: string | null, c: PriceCandidate, similar: boolean) {
  const supabase = createClient();
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("store_products")
    .insert({
      household_id: item.household_id,
      item_id: item.id,
      store_id: storeId,
      location,
      external_id: c.externalId,
      name: c.name,
      brand: c.brand,
      url: c.url,
      image_url: c.imageUrl,
      pack_qty: c.pack?.qty ?? null,
      pack_unit: c.pack?.unit ?? null,
      is_similar: similar,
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
  return error;
}

/** O produto escolhido passa a ser o do item neste mercado: vira escolha da casa (a busca automática não troca) e tira os anteriores. */
export async function chooseProduct(item: GroceryItem, storeId: string, location: string | null, c: PriceCandidate, similar: boolean) {
  const table = () => createClient().from("store_products");
  const { data, error } = await table()
    .update({ auto: false, is_similar: similar, last_price: c.price, last_list_price: c.listPrice, last_available: c.available, last_checked_at: new Date().toISOString() })
    .eq("item_id", item.id).eq("store_id", storeId).eq("external_id", c.externalId).select("id");
  if (error) return error;
  if (!data?.length) {
    const failed = await linkProduct(item, storeId, location, c, similar);
    if (failed) return failed;
  }
  return (await table().delete().eq("item_id", item.id).eq("store_id", storeId).neq("external_id", c.externalId)).error;
}

export function PricePanel({ item, last }: { item: GroceryItem; last: LastPurchase | null }) {
  const [stores, setStores] = useState<HouseholdStore[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [snaps, setSnaps] = useState<PriceSnapshot[]>([]);
  const [monitored, setMonitored] = useState(!!item.monitored);
  // A marca vem do formulário do item (campo Marca)
  const preferred = item.preferred_brand ?? "";
  const [accepted, setAccepted] = useState((item.accepted_brands ?? []).join(", "));
  const [autoPrice, setAutoPrice] = useState(item.auto_price !== false);
  const [query, setQuery] = useState(item.price_query ?? "");
  const [linking, setLinking] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  // Acompanha mudanças que chegam de fora (outro aparelho, vínculo automático) sem remontar o painel,
  // para não fechar uma busca aberta.
  const [seen, setSeen] = useState({ monitored: item.monitored, auto: item.auto_price });
  if (seen.monitored !== item.monitored || seen.auto !== item.auto_price) {
    setSeen({ monitored: item.monitored, auto: item.auto_price });
    setMonitored(!!item.monitored);
    setAutoPrice(item.auto_price !== false);
  }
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
    load().then(async (prods) => {
      if (refreshedOnce.current || !navigator.onLine) return;
      if (autoRef.current) {
        refreshedOnce.current = true;
        await runAuto(false);
        refresh();
      } else if (prods.length) {
        refreshedOnce.current = true;
        refresh();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir
  }, [load, refresh]);

  async function saveMonitoring(patch: Partial<GroceryItem>) {
    const { error } = await createClient().from("grocery_items").update(patch).eq("id", item.id);
    if (error) setMsg(ptError(error));
    return !error;
  }

  const autoRef = useRef(autoPrice);
  /** Procura em cada loja e fica com o mesmo produto ou o mais parecido (só quando a pessoa pede ou abre o item). */
  async function runAuto(force: boolean) {
    setRefreshing(true);
    setMsg("");
    try {
      const r = await callPrices({ action: "auto", householdId: item.household_id, itemId: item.id, force });
      const none = (r?.results ?? []).filter((x: { status: string }) => x.status === "none").map((x: { storeId: string }) => x.storeId);
      const failed = (r?.results ?? []).filter((x: { status: string }) => x.status === "error").length;
      const names = none.map((id: string) => stores.find((s) => s.store_id === id)?.store.name ?? id);
      const parts = [];
      if (names.length) parts.push(`Nenhum produto que bata com “${query.trim() || item.name}” ${names.length === 1 ? "no" : "em"} ${names.join(" e ")}.`);
      if (failed) parts.push(`${failed} ${failed === 1 ? "loja não respondeu" : "lojas não responderam"}.`);
      if (parts.length) setMsg(parts.join(" "));
    } catch (e) {
      setMsg((e as Error).message);
    }
    await load();
    setRefreshing(false);
  }

  async function toggleAuto() {
    const next = !autoPrice;
    setAutoPrice(next);
    autoRef.current = next;
    const patch: Partial<GroceryItem> = next ? { auto_price: true, monitored: true } : { auto_price: false };
    if (!(await saveMonitoring(patch))) return setAutoPrice(!next);
    if (next) {
      setMonitored(true);
      await runAuto(true);
    } else {
      // Desligado: os produtos escolhidos pelo app ficam vinculados, mas passam a ser escolha da pessoa
      await createClient().from("store_products").update({ auto: false }).eq("item_id", item.id).eq("auto", true);
      await load();
    }
  }

  async function toggleMonitored() {
    const next = !monitored;
    setMonitored(next);
    await saveMonitoring({ monitored: next });
  }

  // Produto tocado na lixeira, esperando o Sim ou o Não
  const [removing, setRemoving] = useState<StoreProduct | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeErr, setRemoveErr] = useState("");
  async function unlink(p: StoreProduct) {
    setRemoveBusy(true);
    setRemoveErr("");
    const { error } = await createClient().from("store_products").delete().eq("id", p.id);
    setRemoveBusy(false);
    if (error) return setRemoveErr(ptError(error));
    setRemoving(null);
    load();
  }

  const acceptedList = accepted.split(",").map((s) => s.trim()).filter(Boolean);

  // O que está gravado (muda depois de salvar, sem esperar o item voltar do servidor)
  const [saved, setSaved] = useState({ accepted: (item.accepted_brands ?? []).join(","), query: item.price_query ?? null });
  const [savedMsg, setSavedMsg] = useState("");
  const draft = {
    accepted: acceptedList.join(","),
    query: query.trim().length >= 2 ? query.trim() : null,
  };
  const dirty = draft.accepted !== saved.accepted || (autoPrice && draft.query !== saved.query);

  /** Grava marcas e o termo de busca de uma vez; com o vínculo automático ligado, procura de novo nas lojas. */
  async function saveFields() {
    if (!dirty || refreshing) return;
    setSavedMsg("");
    const patch: Partial<GroceryItem> = { accepted_brands: acceptedList };
    if (autoPrice) patch.price_query = draft.query;
    if (!(await saveMonitoring(patch))) return;
    setSaved({ accepted: draft.accepted, query: autoPrice ? draft.query : saved.query });
    setSavedMsg("Salvo.");
    if (autoRef.current) await runAuto(true);
  }
  // Fechar o painel com marcas ou busca não salvas pede confirmação
  useSheetDirty(`precos:${item.id}`, monitored && dirty);
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveFields();
    }
  };

  return (
    <section className="space-y-3 rounded-[22px] bg-surface-2 p-3" aria-label="Preços nas lojas" data-sheet-own>
      <div className="flex items-center gap-3 px-1">
        <p className="flex-1 font-medium tracking-[-0.02em]">Preços nas lojas</p>
        {products.length > 0 && (
          <button type="button" onClick={async () => { if (autoPrice) await runAuto(true); refresh(true); }} disabled={refreshing} className="btn-ghost gap-1.5 px-3 text-sm">
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden /> {refreshing ? "Atualizando…" : "Atualizar"}
          </button>
        )}
      </div>

      <label className="flex min-h-11 items-center gap-3 px-1">
        <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={monitored} onChange={toggleMonitored} />
        <span className="flex-1">
          Monitorar preço
          <span className="block text-xs text-muted">Entra no histórico e nos alertas de preço.</span>
        </span>
      </label>

      {monitored && (
        <div className="px-1">
          <label htmlFor="pacc" className="label">Outras marcas aceitas</label>
          <input
            id="pacc"
            className="input"
            value={accepted}
            onChange={(e) => setAccepted(e.target.value)}
            onKeyDown={onEnter}
          />
          <p className="mt-1 text-xs text-muted">Deixe vazio para ver similares de qualquer marca. Se preencher, só entram estas e a marca do item.</p>
        </div>
      )}

      {monitored && (
        <div className="space-y-2 rounded-2xl bg-surface p-3">
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={autoPrice} onChange={toggleAuto} disabled={refreshing} />
            <span className="flex-1">
              Procurar nas lojas sozinho
              <span className="block text-xs text-muted">Procura o mesmo produto em todos os supermercados da casa. Onde não houver, usa o mais parecido e avisa que é similar. Respeita as marcas acima e o tamanho da lista. Lojas onde você escolheu o produto à mão ficam como estão.</span>
            </span>
          </label>
          {autoPrice && (
            <div>
              <label htmlFor="pquery" className="label">Procurar nas lojas como</label>
              <input
                id="pquery"
                className="input"
                value={query}
                maxLength={80}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onEnter}
              />
               <span className="help">Em branco, procura por {item.name}.</span>
            </div>
          )}
        </div>
      )}

      {monitored && (dirty || savedMsg) && (
        <div className="flex items-center gap-3 px-1" aria-live="polite">
          {dirty ? (
            <button type="button" onClick={saveFields} disabled={refreshing} className="btn-primary min-h-11 flex-1">
              {refreshing ? "Salvando…" : autoPrice ? "Salvar e buscar de novo" : "Salvar"}
            </button>
          ) : (
            <p className="text-sm text-muted">{refreshing ? "Buscando nas lojas…" : savedMsg}</p>
          )}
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
          // Loja sem nenhum produto vinculado: já mostra o que ela tem, para escolher no primeiro cadastro
          const searching = linking === s.store_id || (!list.length && !dismissed.has(s.store_id));
          return (
            <div key={s.store_id} className="space-y-2 rounded-2xl bg-surface p-3" data-testid={`store-${s.store_id}`}>
              <p className="flex items-center gap-2 text-sm">
                <span className="font-medium">{s.store.name}</span>
                {locLabel && <span className="text-muted">{locLabel}</span>}
                {s.store.status === "broken" && <span className="rounded-full bg-peach px-2 py-0.5 text-xs text-foreground">site com falha</span>}
              </p>
              {list.map((p) => (
                <LinkedRow key={p.id} p={p} last={last} onUnlink={() => { setRemoveErr(""); setRemoving(p); }} />
              ))}
              {!s.location ? (
                <p className="text-xs text-muted">Escolha a unidade do {s.store.name} em Ajustes.</p>
              ) : searching ? (
                <ProductSearch
                  item={item}
                  store={s}
                  preferred={preferred.trim() || null}
                  accepted={acceptedList}
                  onCancel={() => {
                    setLinking(null);
                    setDismissed((d) => new Set(d).add(s.store_id));
                  }}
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
                  <Link2 className="size-3.5" aria-hidden /> {list.length ? "Ver outros produtos" : "Buscar produto"}
                </button>
              )}
            </div>
          );
        })
      )}
      <History products={products} snaps={snaps} stores={stores} last={last} />
      {msg && <p role="status" className="px-1 text-sm text-muted">{msg}</p>}
      <Sheet open={!!removing} title="Desvincular produto?" onClose={() => !removeBusy && setRemoving(null)}>
        {removing && (
          <div className="space-y-4" data-testid="confirm-unlink">
            <p>
              <strong className="font-medium">{removing.name}</strong> deixa de ser o produto de {item.name} no{" "}
              {stores.find((s) => s.store_id === removing.store_id)?.store.name ?? "mercado"}.
            </p>
            <p className="text-sm text-muted">O histórico de preços dele nesse mercado também é apagado.</p>
            {removeErr && <p role="alert" className="alert-error">{removeErr}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setRemoving(null)} disabled={removeBusy} className="btn-secondary min-h-12">Não</button>
              <button type="button" onClick={() => unlink(removing)} disabled={removeBusy} className="btn-primary min-h-12">{removeBusy ? "Desvinculando…" : "Sim, desvincular"}</button>
            </div>
          </div>
        )}
      </Sheet>
    </section>
  );
}

function LinkedRow({ p, last, onUnlink }: { p: StoreProduct; last: LastPurchase | null; onUnlink: () => void }) {
  const price = p.last_price == null ? null : Number(p.last_price);
  const list = p.last_list_price == null ? null : Number(p.last_list_price);
  const cmp = compareWithPaid(p, last ? { price: Number(last.price_paid), pack: paidPack(last) } : null);
  const unit = formatUnitPrice(p);
  const failing = p.last_error && (!p.last_checked_at || Date.parse(p.last_error_at ?? "") > Date.parse(p.last_checked_at));
  return (
    <div className="flex gap-3" data-testid="linked-product">
      {p.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagem da loja, tamanho pequeno
        <img src={p.image_url} alt="" className="size-14 shrink-0 rounded-xl bg-white object-contain" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
      ) : (
        <span className="size-14 shrink-0 rounded-xl bg-surface-2" aria-hidden />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        {(p.auto || productLabel(p)) && (
          <p className="flex flex-wrap items-center gap-1.5">
            {productLabel(p) && <span className="font-medium" data-testid="product-label">{productLabel(p)}</span>}
            {p.auto && <span className="rounded-full bg-lime px-2 py-0.5 text-xs text-foreground">escolhido pelo app</span>}
          </p>
        )}
        <p className="text-sm leading-snug text-muted">
          {p.name}
          {p.is_similar && <> <MatchTag similar /></>}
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

export function ChangeText({ cmp, paidAt, compact = false }: { cmp: Comparison; paidAt: string | null; compact?: boolean }) {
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

function History({ products, snaps, stores, last }: { products: StoreProduct[]; snaps: PriceSnapshot[]; stores: HouseholdStore[]; last: LastPurchase | null }) {
  const series = useMemo(() => {
    const many = new Set(products.map((p) => p.store_id)).size < products.length;
    return products
      .map((p) => {
        const store = stores.find((s) => s.store_id === p.store_id)?.store.name ?? p.store_id;
        return { id: p.id, name: many ? `${store}: ${p.name}` : store, points: sparkline(snaps.filter((x) => x.store_product_id === p.id)).map((x) => ({ t: x.t, v: x.price })) };
      })
      .filter((s) => s.points.length > 0)
      .slice(0, SERIES.length);
  }, [products, snaps, stores]);
  if (!series.some((s) => s.points.length >= 2)) return null;
  const paid = last ? Number(last.price_paid) : null;
  return (
    <div className="space-y-2 rounded-2xl bg-surface p-3" data-testid="price-history">
      <p className="text-sm font-medium">Histórico de 90 dias</p>
      <LineChart
        series={series}
        reference={paid ? { value: paid, label: "Pago" } : null}
        format={formatBRL}
        label={`Preço nos últimos 90 dias${paid ? `, comparado com os ${formatBRL(paid)} pagos` : ""}`}
      />
    </div>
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
  const [q, setQ] = useState([item.price_query?.trim() || item.name, item.variety, preferred].filter(Boolean).join(" "));
  const [results, setResults] = useState<PriceCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  // Produto tocado em "Vincular", esperando o Sim ou o Não
  const [asking, setAsking] = useState<{ c: PriceCandidate; match: BrandMatch } | null>(null);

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
    setErr("");
    const error = await linkProduct(item, store.store_id, store.location, c, !!preferred && match !== "preferred");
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
      {err && <p role="alert" className="alert-error">{err}</p>}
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
              <button type="button" onClick={() => { setErr(""); setAsking({ c, match }); }} disabled={saving !== null} className="btn-secondary shrink-0 px-3 text-sm">
                {saving === c.externalId ? "…" : "Vincular"}
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={onCancel} className="text-sm text-muted underline">Cancelar</button>
      <Sheet open={!!asking} title="Salvar alterações?" onClose={() => saving === null && setAsking(null)}>
        {asking && (
          <div className="space-y-4" data-testid="confirm-link">
            <p>
              Vincular <strong className="font-medium">{asking.c.name}</strong>
              {asking.c.price != null && ` (${formatBRL(asking.c.price)})`} a {item.name} no {store.store.name}.
            </p>
            {err && <p role="alert" className="alert-error">{err}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setAsking(null)} disabled={saving !== null} className="btn-secondary min-h-12">Não</button>
              <button type="button" onClick={() => link(asking.c, asking.match)} disabled={saving !== null} className="btn-primary min-h-12">{saving !== null ? "Salvando…" : "Sim, salvar"}</button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
