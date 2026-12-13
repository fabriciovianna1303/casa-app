"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ChevronRight, QrCode, ReceiptText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL } from "@/lib/format";
import { useHousehold } from "@/components/household-provider";
import type { GroceryItem } from "@/lib/types";

const NfceImport = dynamic(() => import("./nfce-import").then((m) => m.NfceImport), { ssr: false });

type Receipt = { id: string; store_name: string | null; issued_at: string; total: number | null; quoted_at: string | null; items: { count: number }[] };

const LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const monthName = (k: string) => `${LONG[Number(k.slice(5, 7)) - 1]} de ${k.slice(0, 4)}`;
const dayMonth = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);

/** Aba Compras: histórico dos cupons lidos (data, loja, total pago) e a leitura de um novo cupom. */
export function PurchasesView() {
  const { household } = useHousehold();
  const router = useRouter();
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [reading, setReading] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const supabase = createClient();
    const [r, i] = await Promise.all([
      supabase
        .from("receipts")
        .select("id, store_name, issued_at, total, quoted_at, items:purchases(count)")
        .eq("household_id", household.id)
        .order("issued_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(300),
      supabase.from("grocery_items").select("*").eq("household_id", household.id).order("name"),
    ]);
    if (r.error) setMsg(ptError(r.error));
    setReceipts((r.data ?? []) as Receipt[]);
    setItems((i.data ?? []) as GroceryItem[]);
  }, [household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  const months = useMemo(() => {
    const out: { key: string; total: number; list: Receipt[] }[] = [];
    for (const r of receipts ?? []) {
      const key = r.issued_at.slice(0, 7);
      let m = out.find((x) => x.key === key);
      if (!m) out.push((m = { key, total: 0, list: [] }));
      m.list.push(r);
      m.total += Number(r.total ?? 0);
    }
    return out;
  }, [receipts]);

  if (reading)
    return (
      <section className="card p-4 md:p-6" aria-label="Ler cupom fiscal">
        <NfceImport
          householdId={household.id}
          items={items}
          allowRemove={false}
          onCancel={() => setReading(false)}
          onSaved={(_ids, _remove, receiptId) => router.push(`/mercado/compras/${receiptId}`)}
        />
      </section>
    );

  return (
    <div className="space-y-3 pb-8" data-testid="purchases-view">
      <button onClick={() => setReading(true)} className="card flex w-full items-center gap-3 bg-sky p-4 text-left text-foreground" data-testid="read-receipt">
        <QrCode className="size-6 shrink-0" aria-hidden />
        <span className="flex-1">
          <span className="block font-medium">Ler cupom fiscal</span>
          <span className="block text-sm text-foreground/70">QR Code, PDF da nota ou foto do cupom. Marca, tamanho e preço de cada item entram sozinhos.</span>
        </span>
      </button>
      {msg && <p role="alert" className="rounded-2xl bg-peach px-4 py-3 text-sm">{msg}</p>}
      {receipts === null ? (
        <p role="status" className="px-1 text-sm text-muted">Carregando compras…</p>
      ) : receipts.length === 0 ? (
        <div className="card p-5 text-sm text-muted">
          Nenhuma compra ainda. Leia o cupom de uma compra para guardar o que foi pago e comparar com os preços de hoje.
        </div>
      ) : (
        months.map((m) => (
          <section key={m.key} className="card p-4 md:p-5" aria-labelledby={`compras-${m.key}`}>
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <h2 id={`compras-${m.key}`} className="text-base font-medium capitalize tracking-[-0.02em]">{monthName(m.key)}</h2>
              <span className="text-sm text-muted">{formatBRL(m.total)}</span>
            </div>
            <ul className="divide-y divide-border">
              {m.list.map((r) => (
                <li key={r.id}>
                  <Link href={`/mercado/compras/${r.id}`} className="flex min-h-14 items-center gap-3 py-2" data-testid="purchase-row">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky text-foreground">
                      <ReceiptText className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.store_name ?? "Cupom fiscal"}</span>
                      <span className="block text-xs text-muted">
                        {dayMonth(r.issued_at)} · {r.items?.[0]?.count ?? 0} itens
                        {r.quoted_at ? " · comparado" : ""}
                      </span>
                    </span>
                    {r.total != null && <span className="text-sm font-medium">{formatBRL(Number(r.total))}</span>}
                    <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
