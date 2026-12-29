"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ReceiptText, Trash2, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL } from "@/lib/format";
import { lastMonths, summarize, type SpendRow } from "@/lib/spending";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { BarChart } from "@/components/charts";

type Receipt = { id: string; store_name: string | null; issued_at: string; total: number | null; items: { count: number }[] };

const TZ = "America/Sao_Paulo";
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const short = (k: string) => MONTHS[Number(k.slice(5, 7)) - 1];
const long = (k: string) => `${LONG[Number(k.slice(5, 7)) - 1]}${k.slice(0, 4) === new Date().getFullYear().toString() ? "" : ` de ${k.slice(0, 4)}`}`;

export function SpendingBoard() {
  const { household } = useHousehold();
  const [today] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()));
  const months = useMemo(() => lastMonths(12, today), [today]);
  const [rows, setRows] = useState<SpendRow[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [month, setMonth] = useState(months[months.length - 1]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const supabase = createClient();
    const [p, r] = await Promise.all([
      supabase
        .from("purchases")
        .select("price_paid, quantity, unit, purchased_at, store_name, item_name, receipt_id")
        .eq("household_id", household.id)
        .gte("purchased_at", `${months[0]}-01`)
        .limit(5000),
      supabase
        .from("receipts")
        .select("id, store_name, issued_at, total, items:purchases(count)")
        .eq("household_id", household.id)
        .order("issued_at", { ascending: false })
        .limit(20),
    ]);
    if (p.error) setMsg(ptError(p.error));
    setRows((p.data ?? []) as SpendRow[]);
    setReceipts((r.data ?? []) as Receipt[]);
    setLoading(false);
  }, [household.id, months]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  const s = useMemo(() => summarize(rows, months), [rows, months]);
  const current = s.months.find((m) => m.key === month)?.value ?? 0;
  const idx = months.indexOf(month);
  const prev = idx > 0 ? s.months[idx - 1].value : null;
  const diff = prev ? current - prev : null;
  const stores = s.stores(month);
  const items = s.items(month).slice(0, 6);
  const storeMax = stores[0]?.[1] ?? 0;

  async function removeReceipt(r: Receipt) {
    const { error } = await createClient().from("receipts").delete().eq("id", r.id);
    if (error) setMsg(ptError(error));
    else load();
  }

  return (
    <>
      <PageHeader title="Gastos">
        <Link href="/mercado" className="btn-ghost min-h-11 gap-1.5 px-3 text-sm"><ArrowLeft className="size-4" aria-hidden /> Lista</Link>
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-3 px-4 pb-8 md:px-6">
        <section className="card space-y-5 bg-lime p-5 text-foreground md:p-6" aria-label="Resumo do mês">
          <p className="flex items-center gap-2 text-sm"><Wallet className="size-4" aria-hidden /> Mercado em {long(month)}</p>
          <div className="space-y-1">
            <p className="headline text-5xl md:text-6xl">{formatBRL(current)}</p>
            {diff != null && Math.abs(diff) >= 0.01 && (
              <p className="headline text-2xl text-foreground/55 md:text-3xl">
                {formatBRL(Math.abs(diff))} {diff > 0 ? "a mais" : "a menos"} que em {long(months[idx - 1])}
              </p>
            )}
          </div>
          <p className="text-sm text-foreground/80">Soma das compras registradas (preço pago × quantidade). Toque num mês para ver o detalhe.</p>
        </section>

        {msg && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{msg}</p>}

        {loading ? (
          <div className="h-56 animate-pulse rounded-[28px] bg-surface" />
        ) : rows.length === 0 ? (
          <div className="card space-y-3 bg-sky p-6">
            <p className="headline text-3xl">Nenhuma compra registrada<span className="text-foreground/55">. Use “Registrar compra” na lista ou leia o QR Code do cupom.</span></p>
            <Link href="/mercado" className="btn-primary">Ir para a lista</Link>
          </div>
        ) : (
          <>
            <section className="card p-5 md:p-6" aria-labelledby="gastos-mes">
              <h2 id="gastos-mes" className="mb-4 text-lg font-medium tracking-[-0.02em]">Últimos 12 meses</h2>
              <BarChart
                data={s.months.map((m) => ({ key: m.key, label: short(m.key), long: long(m.key), value: m.value }))}
                highlight={month}
                onSelect={setMonth}
                format={formatBRL}
                label={`Gasto no mercado por mês nos últimos 12 meses; ${long(month)}: ${formatBRL(current)}`}
              />
              <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Escolher mês">
                {months.slice(-4).map((k) => (
                  <button key={k} onClick={() => setMonth(k)} aria-pressed={k === month} className={`chip ${k === month ? "border-transparent bg-[#141414] text-white" : ""}`}>
                    {long(k)}
                  </button>
                ))}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="card p-5 md:p-6" aria-labelledby="gastos-loja">
                <h2 id="gastos-loja" className="mb-3 text-lg font-medium tracking-[-0.02em]">Por loja</h2>
                {stores.length === 0 ? (
                  <p className="text-sm text-muted">Sem compras em {long(month)}.</p>
                ) : (
                  <ul className="space-y-3">
                    {stores.map(([name, v]) => (
                      <li key={name} className="space-y-1">
                        <p className="flex justify-between gap-2 text-sm">
                          <span className="min-w-0 break-words">{name}</span>
                          <span className="shrink-0 font-medium">{formatBRL(v)}</span>
                        </p>
                        <div className="h-2 rounded-full bg-surface-2" aria-hidden>
                          <div className="h-2 rounded-full bg-foreground" style={{ width: `${Math.max(2, (v / storeMax) * 100)}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="card p-5 md:p-6" aria-labelledby="gastos-itens">
                <h2 id="gastos-itens" className="mb-3 text-lg font-medium tracking-[-0.02em]">Itens que mais pesaram</h2>
                {items.length === 0 ? (
                  <p className="text-sm text-muted">Sem compras em {long(month)}.</p>
                ) : (
                  <ol className="divide-y divide-border">
                    {items.map(([name, v], i) => (
                      <li key={name} className="flex min-h-11 items-center gap-3 text-sm">
                        <span className="w-4 text-muted">{i + 1}</span>
                        <span className="min-w-0 flex-1 break-words">{name}</span>
                        <span className="font-medium">{formatBRL(v)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          </>
        )}

        {receipts.length > 0 && (
          <section className="card p-5 md:p-6" aria-labelledby="gastos-cupons">
            <h2 id="gastos-cupons" className="mb-2 text-lg font-medium tracking-[-0.02em]">Cupons lidos</h2>
            <ul className="divide-y divide-border">
              {receipts.map((r) => (
                <li key={r.id} className="flex min-h-14 items-center gap-3" data-testid="receipt">
                  <Link href={`/mercado/compras/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3" aria-label={`Abrir compra de ${r.issued_at.split("-").reverse().join("/")}`}>
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky text-foreground"><ReceiptText className="size-4" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium">{r.store_name ?? "Cupom fiscal"}</span>
                      <span className="block text-xs text-muted">
                        {r.issued_at.split("-").reverse().join("/")} · {r.items?.[0]?.count ?? 0} itens
                      </span>
                    </span>
                    {r.total != null && <span className="text-sm font-medium">{formatBRL(Number(r.total))}</span>}
                  </Link>
                  <button onClick={() => removeReceipt(r)} className="btn-ghost size-11 shrink-0 px-0 text-muted" aria-label={`Apagar cupom de ${r.issued_at.split("-").reverse().join("/")} e os preços dele`}>
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
