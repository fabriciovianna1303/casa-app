"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Check, FileUp, QrCode } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatDate, formatQty } from "@/lib/format";
import { notesByMonth, referenceNote } from "@/lib/market-pages";
import type { GroceryItem } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { count, Pills } from "./market-ui";

const NfceImport = dynamic(() => import("./nfce-import").then((m) => m.NfceImport), { ssr: false });

export type Receipt = { id: string; store_name: string | null; issued_at: string; total: number | null; reference_at?: string | null; items?: { count: number }[] };
type Bought = { id: string; item_name: string; price_paid: number; quantity: number | null; unit: string | null };
export type Reading = "camera" | "choose" | null;

const LONG = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const monthName = (k: string) => LONG[Number(k.slice(5, 7)) - 1];

export function NoteButtons({ onRead, className = "" }: { onRead: (r: Reading) => void; className?: string }) {
  return (
    <div className={`flex gap-2 ${className}`}>
      <button type="button" onClick={() => onRead("camera")} className="btn-primary min-h-12 flex-1" data-testid="read-qr"><QrCode className="size-5" aria-hidden /> Ler QR Code</button>
      <button type="button" onClick={() => onRead("choose")} className="btn min-h-12 flex-1 bg-surface" data-testid="send-file"><FileUp className="size-5" aria-hidden /> Enviar arquivo</button>
    </div>
  );
}

/** Página 4: as notas guardadas, quanto se pagou por mês e por ano e qual delas é a referência de preço. */
export function NotesPage({ items, reading, onRead }: { items: GroceryItem[]; reading: Reading; onRead: (r: Reading) => void }) {
  const { household } = useHousehold();
  const router = useRouter();
  const [notes, setNotes] = useState<Receipt[] | null>(null);
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [open, setOpen] = useState("");
  const [bought, setBought] = useState<Map<string, Bought[]>>(new Map());
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error: e } = await createClient().from("receipts").select("*, items:purchases(count)").eq("household_id", household.id).order("issued_at", { ascending: false }).limit(1000);
    if (e) setError(ptError(e));
    setNotes((data ?? []) as Receipt[]);
  }, [household.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  const years = useMemo(() => notesByMonth(notes ?? []), [notes]);
  const y = years.find((x) => x.year === year) ?? years[0];
  const m = y?.months.find((x) => x.key === month) ?? y?.months[0];
  const max = Math.max(1, ...(y?.months ?? []).map((x) => x.total));
  const ref = referenceNote(notes ?? []);

  async function markReference(id: string) {
    const before = notes;
    const at = new Date().toISOString();
    setError("");
    setNotes((prev) => (prev ?? []).map((n) => (n.id === id ? { ...n, reference_at: at } : n)));
    const { error: e } = await createClient().from("receipts").update({ reference_at: at }).eq("id", id);
    if (e) {
      setNotes(before);
      setError(ptError(e));
    }
  }
  async function toggle(id: string) {
    setOpen(open === id ? "" : id);
    if (open === id || bought.has(id)) return;
    const { data, error: e } = await createClient().from("purchases").select("id, item_name, price_paid, quantity, unit").eq("household_id", household.id).eq("receipt_id", id).order("created_at").limit(500);
    if (e) return setError(ptError(e));
    setBought((prev) => new Map(prev).set(id, (data ?? []) as Bought[]));
  }

  if (reading)
    return (
      <section className="card p-4 md:p-6" aria-label="Ler nota fiscal">
        <NfceImport key={reading} start={reading} householdId={household.id} items={items} allowRemove={false} onCancel={() => onRead(null)} onSaved={(_ids, _remove, id) => router.push(`/mercado/compras/${id}`)} />
      </section>
    );

  return (
    <div className="space-y-4 pb-8" data-testid="notes-page">
      <NoteButtons onRead={onRead} className="md:hidden" />
      {error && <p role="alert" className="alert-error">{error}</p>}
      {notes === null ? (
        <div className="h-60 animate-pulse rounded-[28px] bg-surface" />
      ) : !y || !m ? (
        <p className="card p-5">Nenhuma nota ainda. Leia o QR Code de um cupom ou envie o arquivo para guardar o que foi pago.</p>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <section className="card space-y-4 p-4 md:p-5" aria-label={`Pago em ${y.year}`}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1.5">
                <h2 className="text-sm font-normal text-muted">Pago em {y.year}</h2>
                <p className="headline text-4xl tabular-nums" data-testid="year-total">{formatBRL(y.total)}</p>
              </div>
              {years.length > 1 && <Pills label="Ano" soft options={years.map((x) => ({ id: x.year, name: x.year }))} value={y.year} onChange={(v) => { setYear(v); setMonth(""); }} />}
            </div>
            <ul className="space-y-1">
              {y.months.map((x) => (
                <li key={x.key}>
                  <button type="button" aria-pressed={x.key === m.key} onClick={() => setMonth(x.key)} className={`flex min-h-14 w-full flex-col justify-center gap-1.5 rounded-2xl px-3 py-2 text-left ${x.key === m.key ? "bg-surface-2" : ""}`}>
                    <span className="flex justify-between gap-3 font-medium"><span>{monthName(x.key)}</span><span className="tabular-nums">{formatBRL(x.total)}</span></span>
                    <span className="block h-1.5 rounded-full bg-foreground/15" aria-hidden><span className="block h-1.5 rounded-full bg-foreground" style={{ width: `${Math.round((x.total / max) * 100)}%` }} /></span>
                  </button>
                </li>
              ))}
            </ul>
            <Link href="/mercado/gastos" className="btn-ghost -ml-3 px-3 text-sm">Ver gastos por loja e por item</Link>
          </section>

          <section className="card space-y-4 p-4 md:p-5" aria-label={`Notas de ${monthName(m.key)}`}>
            <div>
              <h2 className="card-title">{monthName(m.key)} de {y.year}</h2>
              <p className="mt-1 text-sm text-muted">A nota de referência é a base do mais caro ou mais barato em Comparativos.</p>
            </div>
            <ul className="space-y-2.5">
              {m.notes.map((n) => {
                const isRef = n.id === ref?.id;
                const expanded = open === n.id;
                return (
                  <li key={n.id} className={`space-y-2.5 rounded-[20px] border-[1.5px] bg-field p-4 ${isRef ? "border-foreground" : "border-border"}`} data-testid="note">
                    <div className="flex justify-between gap-3">
                      <span className="min-w-0"><span className="block font-medium break-words">{n.store_name ?? "Nota fiscal"}</span><span className="block text-sm text-muted">{formatDate(n.issued_at + "T12:00:00")}, {count(n.items?.[0]?.count ?? 0, "item", "itens")}</span></span>
                      <span className="shrink-0 text-lg font-medium tabular-nums">{n.total != null ? formatBRL(Number(n.total)) : "Sem total"}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" aria-pressed={isRef} onClick={() => !isRef && markReference(n.id)} className={`btn px-4 text-sm ${isRef ? "bg-lime" : "bg-surface-2"}`}>{isRef && <Check className="size-4" aria-hidden />} {isRef ? "É a referência" : "Usar como referência"}</button>
                      <button type="button" aria-expanded={expanded} onClick={() => toggle(n.id)} className="btn bg-surface-2 px-4 text-sm">{expanded ? "Fechar itens" : "Ver itens"}</button>
                      <Link href={`/mercado/compras/${n.id}`} className="btn-ghost px-4 text-sm" data-testid="open-note">Abrir nota</Link>
                    </div>
                    {expanded && (
                      <ul>
                        {(bought.get(n.id) ?? []).map((b) => (
                          <li key={b.id} className="flex justify-between gap-3 border-t border-border py-2 text-[15px]"><span className="min-w-0 break-words">{b.item_name}{b.quantity != null && `, ${formatQty(b.quantity, b.unit)}`}</span><span className="shrink-0 tabular-nums">{formatBRL(Number(b.price_paid) * Number(b.quantity ?? 1))}</span></li>
                        ))}
                        {!bought.has(n.id) && <li className="py-2 text-sm text-muted">Carregando…</li>}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
