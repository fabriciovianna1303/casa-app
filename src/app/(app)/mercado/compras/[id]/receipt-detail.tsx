"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty } from "@/lib/format";
import { packLabel } from "@/lib/nfce-product";
import { changeLabel, compareReceipt, type ComparePurchase, type Quote } from "@/lib/receipt-compare";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";

type Receipt = { id: string; store_id: string | null; store_name: string | null; issued_at: string; total: number | null; quoted_at: string | null; url: string | null };
type Purchase = ComparePurchase & { item_id: string | null };

const date = (d: string) => d.split("-").reverse().join("/");
const when = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** Uma compra: o que foi pago (cupom) e quanto os mesmos produtos custam hoje nas lojas da casa. */
export function ReceiptDetail() {
  const { id } = useParams<{ id: string }>();
  const { household } = useHousehold();
  const router = useRouter();
  const [receipt, setReceipt] = useState<Receipt | null | undefined>(undefined);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [storeNames, setStoreNames] = useState<Map<string, string>>(new Map());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState("");
  const started = useRef(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [r, p, s] = await Promise.all([
      supabase.from("receipts").select("id, store_id, store_name, issued_at, total, quoted_at, url").eq("id", id).eq("household_id", household.id).maybeSingle(),
      supabase
        .from("purchases")
        .select("id, item_id, item_name, receipt_name, brand, variety, pack_qty, pack_unit, price_paid, quantity, unit, quotes:purchase_quotes(purchase_id, store_id, name, brand, price, list_price, on_sale, url, checked_at)")
        .eq("receipt_id", id)
        .eq("household_id", household.id)
        .order("created_at")
        .limit(300),
      supabase.from("household_stores").select("store:stores(id, name)").eq("household_id", household.id),
    ]);
    if (r.error || p.error) setMsg(ptError((r.error ?? p.error)!));
    setReceipt((r.data as Receipt | null) ?? null);
    const rows = (p.data ?? []) as (Purchase & { quotes: Quote[] })[];
    setPurchases(rows.map((x) => ({ ...x, quotes: undefined, price_paid: Number(x.price_paid), quantity: x.quantity == null ? null : Number(x.quantity), pack_qty: x.pack_qty == null ? null : Number(x.pack_qty) })));
    setQuotes(rows.flatMap((x) => x.quotes.map((q) => ({ ...q, price: q.price == null ? null : Number(q.price) }))));
    const names = new Map<string, string>();
    for (const row of (s.data ?? []) as unknown as { store: { id: string; name: string } | null }[]) if (row.store) names.set(row.store.id, row.store.name);
    setStoreNames(names);
  }, [id, household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  /** Busca o preço de hoje em partes (a função faz poucos itens por vez) até acabar. */
  const runCompare = useCallback(
    async (force: boolean) => {
      setMsg("");
      const supabase = createClient();
      let first = true;
      let last = Infinity;
      for (let round = 0; round < 80; round++) {
        const { data, error } = await supabase.functions.invoke("precos", { body: { action: "compare", householdId: household.id, receiptId: id, force: force && first } });
        first = false;
        if (error) {
          let m = "Não deu para buscar os preços de hoje agora.";
          const ctx = (error as { context?: Response }).context;
          if (ctx && typeof ctx.json === "function") {
            try {
              const j = await ctx.json();
              if (j?.error) m = j.error;
            } catch {}
          }
          setMsg(m);
          break;
        }
        const d = data as { checked: number; remaining: number; total: number };
        setProgress({ done: d.total - d.remaining, total: d.total });
        await load();
        // Sem avanço (loja fora do ar): para e mostra o que já tem
        if (d.remaining === 0 || d.remaining >= last) break;
        last = d.remaining;
      }
      setProgress(null);
    },
    [household.id, id, load],
  );

  // Primeira visita: busca sozinho
  useEffect(() => {
    if (!receipt || receipt.quoted_at || started.current || !purchases.length) return;
    started.current = true;
    runCompare(false);
  }, [receipt, purchases.length, runCompare]);

  const cmp = useMemo(() => compareReceipt(purchases, quotes, receipt?.store_id ?? null), [purchases, quotes, receipt?.store_id]);
  const storeName = (sid: string) => storeNames.get(sid) ?? sid;

  async function remove() {
    if (!receipt || !confirm("Apagar esta compra e os preços dela?")) return;
    const { error } = await createClient().from("receipts").delete().eq("id", receipt.id);
    if (error) return setMsg(ptError(error));
    router.push("/mercado?aba=compras");
  }

  const back = (
    <Link href="/mercado?aba=compras" className="btn-ghost min-h-11 gap-1.5 px-3 text-sm">
      <ArrowLeft className="size-4" aria-hidden /> Compras
    </Link>
  );

  if (receipt === undefined)
    return (
      <>
        <PageHeader title="Compra">{back}</PageHeader>
        <p role="status" className="mx-auto max-w-5xl px-4 text-sm text-muted md:px-6">Carregando…</p>
      </>
    );
  if (receipt === null)
    return (
      <>
        <PageHeader title="Compra">{back}</PageHeader>
        <p className="mx-auto max-w-5xl px-4 text-sm text-muted md:px-6">Compra não encontrada.</p>
      </>
    );

  const diff = cmp.found ? cmp.cheapestToday - cmp.paidFound : null;
  const same = cmp.sameStore && cmp.sameStore.found ? cmp.sameStore : null;
  const busy = progress !== null;

  return (
    <>
      <PageHeader title={receipt.store_name ?? "Compra"}>{back}</PageHeader>
      <div className="mx-auto max-w-5xl space-y-3 px-4 pb-8 md:px-6" data-testid="receipt-detail">
        <section className="card grid grid-cols-2 gap-4 p-5 md:grid-cols-4 md:p-6" aria-label="Resumo da compra">
          <div>
            <p className="text-xs text-muted">Data</p>
            <p className="text-lg font-medium">{date(receipt.issued_at)}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Total pago</p>
            <p className="text-lg font-medium" data-testid="receipt-total">{receipt.total != null ? formatBRL(Number(receipt.total)) : "—"}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Itens</p>
            <p className="text-lg font-medium">{purchases.length}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Os mesmos itens hoje</p>
            <p className="text-lg font-medium" data-testid="today-total">
              {cmp.found ? formatBRL(cmp.cheapestToday) : busy ? "…" : "—"}
            </p>
            {cmp.found > 0 && (
              <p className="text-xs text-muted">
                {cmp.found === purchases.length ? "todos os itens" : `${cmp.found} de ${purchases.length} itens`} · pagou {formatBRL(cmp.paidFound)}
              </p>
            )}
          </div>
        </section>

        <section className="card space-y-3 p-5 md:p-6" aria-labelledby="comparativo">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-[14rem] flex-1">
              <h2 id="comparativo" className="text-lg font-medium tracking-[-0.02em]">Comparativo com hoje</h2>
              <p className="text-sm text-muted">
                Mesmo produto, mesma marca e mesmo tamanho, nas lojas que você usa.
                {receipt.quoted_at && !busy && ` Preços conferidos em ${when(receipt.quoted_at)}.`}
              </p>
            </div>
            <button onClick={() => runCompare(true)} disabled={busy} className="btn-secondary min-h-11 shrink-0 gap-1.5 px-3 text-sm" data-testid="compare-refresh">
              <RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`} aria-hidden /> {busy ? "Buscando" : "Atualizar"}
            </button>
          </div>
          {busy && (
            <p role="status" className="text-sm">
              Buscando os preços de hoje… {progress.done} de {progress.total} itens
            </p>
          )}
          {msg && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{msg}</p>}
          {cmp.found > 0 && diff != null && (
            <div className="space-y-1 rounded-2xl bg-surface-2 p-4 text-sm" data-testid="compare-summary">
              <p>
                <span className="font-medium">{cmp.found} de {purchases.length} itens</span> achados hoje nas mesmas condições.
              </p>
              <p>
                Por eles você pagou <span className="font-medium">{formatBRL(cmp.paidFound)}</span>; hoje, no mercado mais barato de cada item, sairiam por{" "}
                <span className="font-medium">{formatBRL(cmp.cheapestToday)}</span>{" "}
                ({Math.abs(diff) < 0.01 ? "o mesmo valor" : `${formatBRL(Math.abs(diff))} ${diff > 0 ? "a mais" : "a menos"}`}).
              </p>
              {same && receipt.store_id && (
                <p>
                  No {storeName(receipt.store_id)}, {same.found} {same.found === 1 ? "item custa" : "itens custam"} hoje {formatBRL(same.today)} (você pagou {formatBRL(same.paid)}).
                </p>
              )}
            </div>
          )}
          {cmp.byStore.length > 1 && (
            <ul className="grid gap-2 sm:grid-cols-2" aria-label="Por loja">
              {cmp.byStore.map((s) => (
                <li key={s.store_id} className="chip justify-between gap-2 text-sm">
                  <span className="truncate">{storeName(s.store_id)}</span>
                  <span className="shrink-0 text-muted">
                    {s.found} itens · {formatBRL(s.today)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5 md:p-6" aria-labelledby="itens-compra">
          <h2 id="itens-compra" className="mb-1 text-lg font-medium tracking-[-0.02em]">Itens</h2>
          <ul className="divide-y divide-border">
            {cmp.items.map((c) => {
              const p = c.purchase;
              const byWeight = !p.pack_qty && /^(kg|g)$/i.test(p.unit ?? "");
              const pack = p.pack_qty && p.pack_unit ? { qty: p.pack_qty, unit: p.pack_unit } : null;
              const detail = [p.brand, p.variety, byWeight ? "a granel" : packLabel(pack) || null].filter(Boolean).join(" · ");
              const per = byWeight ? "/kg" : "";
              return (
                <li key={p.id} className="space-y-1.5 py-3" data-testid="receipt-item">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium break-words">{p.item_name}</p>
                      <p className="text-xs text-muted">{detail || p.receipt_name || "Sem marca e tamanho"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-medium">{formatBRL(c.paidTotal)}</p>
                      <p className={`text-xs text-muted ${!byWeight && c.qty === 1 ? "sr-only" : ""}`}>
                        {byWeight ? `${formatQty(c.qty, "kg")} × ` : c.qty !== 1 ? `${formatQty(c.qty, null)} × ` : ""}
                        {formatBRL(p.price_paid)}
                        {per}
                      </p>
                    </div>
                  </div>
                  {c.cheapest ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className={`rounded-full px-2 py-0.5 font-medium ${c.change != null && c.change > 0.005 ? "bg-peach" : c.change != null && c.change < -0.005 ? "bg-sage" : "bg-surface-2"}`}>
                        Hoje {formatBRL(c.cheapest.price!)}
                        {per} · {changeLabel(c.change)}
                      </span>
                      <span className="text-muted">
                        no {storeName(c.cheapest.store_id)}
                        {c.cheapest.on_sale ? " (oferta)" : ""}
                      </span>
                      {c.sameStore && c.sameStore.store_id !== c.cheapest.store_id && (
                        <span className="text-muted">
                          · {storeName(c.sameStore.store_id)}: {formatBRL(c.sameStore.price!)}
                          {per}
                        </span>
                      )}
                      {c.cheapest.url && (
                        <a href={c.cheapest.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted underline" aria-label={`Ver ${p.item_name} no site do ${storeName(c.cheapest.store_id)}`}>
                          <ExternalLink className="size-3" aria-hidden /> site
                        </a>
                      )}
                    </div>
                  ) : c.checked ? (
                    <p className="text-xs text-muted">Não achei hoje com a mesma marca e o mesmo tamanho.</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="flex flex-wrap gap-2">
          {receipt.url && (
            <a href={receipt.url} target="_blank" rel="noopener noreferrer" className="btn-secondary gap-1.5 text-sm">
              <ExternalLink className="size-4" aria-hidden /> Nota na Sefaz
            </a>
          )}
          <button onClick={remove} className="btn-ghost gap-1.5 text-sm text-muted">
            <Trash2 className="size-4" aria-hidden /> Apagar compra
          </button>
        </div>
      </div>
    </>
  );
}
