"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, FileSearch, ListPlus, RefreshCw, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL } from "@/lib/format";
import { compareReceipt, type ComparePurchase, type ItemComparison, type Quote } from "@/lib/receipt-compare";
import { alignReceipt, describeLine, householdBrands, purchaseFields, refreshAutoPrices, updateListItems, type ItemDetails, type ReceiptLine } from "@/lib/receipt-save";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import type { GroceryItem, GroceryList } from "@/lib/types";
import { ListPicker, ReceiptItem } from "./receipt-items";

type Receipt = { id: string; store_id: string | null; store_name: string | null; issued_at: string; total: number | null; quoted_at: string | null; url: string | null };
type Purchase = ComparePurchase & { item_id: string | null };

const date = (d: string) => d.split("-").reverse().join("/");
const when = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const num = (v: unknown) => (v == null ? null : Number(v));

/** Mensagem de erro da função "precos" (vem no corpo da resposta). */
async function fnError(error: unknown, fallback: string) {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const j = await ctx.json();
      if (j?.error) return String(j.error);
    } catch {}
  }
  return fallback;
}

/** Uma compra: o que foi pago (cupom) e quanto os mesmos produtos custam hoje nas lojas da casa. */
export function ReceiptDetail() {
  const { id } = useParams<{ id: string }>();
  const { household } = useHousehold();
  const router = useRouter();
  const [receipt, setReceipt] = useState<Receipt | null | undefined>(undefined);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [storeNames, setStoreNames] = useState<Map<string, string>>(new Map());
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [lists, setLists] = useState<GroceryList[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [working, setWorking] = useState("");
  const [picker, setPicker] = useState<{ what: string; targets: ItemComparison[] } | null>(null);
  const [msg, setMsg] = useState("");
  const [notice, setNotice] = useState("");
  const started = useRef(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [r, p, s, g, l] = await Promise.all([
      supabase.from("receipts").select("id, store_id, store_name, issued_at, total, quoted_at, url").eq("id", id).eq("household_id", household.id).maybeSingle(),
      supabase
        .from("purchases")
        .select("id, item_id, item_name, receipt_name, brand, variety, pack_qty, pack_unit, price_paid, quantity, unit, quotes:purchase_quotes(purchase_id, store_id, name, brand, price, list_price, on_sale, url, basis, note, checked_at)")
        .eq("receipt_id", id)
        .eq("household_id", household.id)
        .order("created_at")
        .limit(300),
      supabase.from("household_stores").select("store:stores(id, name)").eq("household_id", household.id),
      supabase.from("grocery_items").select("*").eq("household_id", household.id),
      supabase.from("grocery_lists").select("*").eq("household_id", household.id).order("position").order("created_at"),
    ]);
    if (r.error || p.error) setMsg(ptError((r.error ?? p.error)!));
    setReceipt((r.data as Receipt | null) ?? null);
    const rows = (p.data ?? []) as (Purchase & { quotes: Quote[] })[];
    setPurchases(rows.map(({ quotes, ...x }) => (void quotes, { ...x, price_paid: Number(x.price_paid), quantity: num(x.quantity), pack_qty: num(x.pack_qty) })));
    setQuotes(rows.flatMap((x) => x.quotes.map((q) => ({ ...q, price: num(q.price) }))));
    const names = new Map<string, string>();
    for (const row of (s.data ?? []) as unknown as { store: { id: string; name: string } | null }[]) if (row.store) names.set(row.store.id, row.store.name);
    setStoreNames(names);
    setItems((g.data ?? []) as GroceryItem[]);
    setLists((l.data ?? []) as GroceryList[]);
  }, [id, household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  /** Busca o preço de hoje em partes (a função faz poucos itens por vez) até acabar. */
  const runCompare = useCallback(
    async (force: boolean, purchaseId?: string) => {
      setMsg("");
      const supabase = createClient();
      let last = Infinity;
      for (let round = 0; round < 80; round++) {
        const { data, error } = await supabase.functions.invoke("precos", {
          body: { action: "compare", householdId: household.id, receiptId: id, purchaseId, force: force && round === 0 },
        });
        if (error) {
          setMsg(await fnError(error, "Não deu para buscar os preços de hoje agora."));
          break;
        }
        const d = data as { checked: number; remaining: number; total: number };
        if (!purchaseId) setProgress({ done: d.total - d.remaining, total: d.total });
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
  // Compra lida antes de existir marca e tamanho (ou por uma versão antiga do app)
  const needsReread = !!receipt?.url && purchases.some((p) => !p.receipt_name);

  /** Lê a nota de novo na Sefaz e completa marca, tipo e tamanho de cada item já registrado. */
  async function reread() {
    if (!receipt?.url) return;
    setWorking("reread");
    setMsg("");
    setNotice("");
    try {
      const res = await fetch("/api/nfce", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: receipt.url }) });
      const data = (await res.json()) as { items?: ReceiptLine[]; message?: string };
      if (!res.ok || !data.items) throw new Error(data.message ?? "Não deu para ler a nota.");
      const lines = data.items;
      const supabase = createClient();
      const brands = householdBrands(items);
      const pairs = alignReceipt(purchases, lines);
      const changes: { item: GroceryItem; details: ItemDetails }[] = [];
      for (const [p, idx] of pairs) {
        const line = lines[idx];
        const item = items.find((i) => i.id === p.item_id) ?? null;
        const d = describeLine(line, item?.name ?? null, brands);
        await supabase
          .from("purchases")
          .update({ receipt_name: line.name.slice(0, 200), ean: d.ean, ...purchaseFields(d), ...(item ? {} : { item_name: d.product.slice(0, 120) }) })
          .eq("id", p.id);
        if (item && !d.fee) changes.push({ item, details: d });
      }
      const updated = await updateListItems(supabase, changes);
      if (updated.length) refreshAutoPrices(supabase, household.id);
      setNotice(`${pairs.size} de ${purchases.length} itens completados pela nota${updated.length ? `; ${updated.length} produtos da lista geral atualizados` : ""}.`);
      await load();
      setWorking("");
      await runCompare(true);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setWorking("");
    }
  }

  /** A pessoa corrige marca, tipo e tamanho de um item: grava, atualiza a lista geral e compara de novo. */
  async function saveDetails(p: Purchase, d: ItemDetails) {
    setWorking(p.id);
    setMsg("");
    const supabase = createClient();
    const { error } = await supabase.from("purchases").update(purchaseFields(d)).eq("id", p.id);
    if (error) {
      setWorking("");
      return setMsg(ptError(error));
    }
    const item = items.find((i) => i.id === p.item_id);
    if (item && (await updateListItems(supabase, [{ item, details: d }])).length) refreshAutoPrices(supabase, household.id);
    await load();
    await runCompare(true, p.id);
    setWorking("");
  }

  /** Põe um item (ou todos) numa lista de compras, com a quantidade comprada. */
  async function addToList(listId: string, targets: ItemComparison[]) {
    setWorking("list");
    setMsg("");
    const supabase = createClient();
    let ok = 0;
    for (const c of targets) {
      const { error } = await supabase.rpc("add_grocery_item_to_list", {
        p_list: listId,
        p_name: c.purchase.item_name,
        p_quantity: c.byWeight ? c.qty : c.qty > 1 ? c.qty : null,
        p_unit: c.byWeight ? "kg" : null,
      });
      if (!error) ok++;
    }
    const list = lists.find((l) => l.id === listId);
    setWorking("");
    setPicker(null);
    setNotice(ok ? `${ok} ${ok === 1 ? "item posto" : "itens postos"} na lista ${list?.name ?? ""}.` : "Não deu para pôr na lista.");
  }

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

  if (receipt === undefined || receipt === null)
    return (
      <>
        <PageHeader title="Compra">{back}</PageHeader>
        <p role="status" className="mx-auto max-w-5xl px-4 text-sm text-muted md:px-6">
          {receipt === undefined ? "Carregando…" : "Compra não encontrada."}
        </p>
      </>
    );

  const diff = cmp.found ? cmp.cheapestToday - cmp.paidFound : null;
  const same = cmp.sameStore && cmp.sameStore.found ? cmp.sameStore : null;
  const busy = progress !== null || !!working;
  const products = cmp.items.filter((c) => !c.fee);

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
            <p className="text-lg font-medium">{products.length}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Os mesmos itens hoje</p>
            <p className="text-lg font-medium" data-testid="today-total">{cmp.found ? formatBRL(cmp.cheapestToday) : progress ? "…" : "—"}</p>
            {cmp.found > 0 && (
              <p className="text-xs text-muted">
                {cmp.found === products.length ? "todos os itens" : `${cmp.found} de ${products.length} itens`} · pagou {formatBRL(cmp.paidFound)}
              </p>
            )}
          </div>
        </section>

        {needsReread && (
          <section className="card flex flex-wrap items-center gap-3 bg-sky p-4 text-foreground" aria-label="Completar pela nota">
            <FileSearch className="size-5 shrink-0" aria-hidden />
            <p className="min-w-[12rem] flex-1 text-sm">Esta compra foi registrada sem a marca e o tamanho de cada item. Leia a nota de novo para completar e comparar certo.</p>
            <button onClick={reread} disabled={busy} className="btn-primary min-h-11 shrink-0 text-sm" data-testid="reread">
              {working === "reread" ? "Lendo a nota…" : "Ler de novo da nota"}
            </button>
          </section>
        )}

        <section className="card space-y-3 p-5 md:p-6" aria-labelledby="comparativo">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-[14rem] flex-1">
              <h2 id="comparativo" className="text-lg font-medium tracking-[-0.02em]">Comparativo com hoje</h2>
              <p className="text-sm text-muted">
                Mesmo produto e mesma marca nas lojas que você usa. A granel, pelo preço do kg; embalado, no mesmo tamanho.
                {receipt.quoted_at && !progress && ` Preços conferidos em ${when(receipt.quoted_at)}.`}
              </p>
            </div>
            <button onClick={() => runCompare(true)} disabled={busy} className="btn-secondary min-h-11 shrink-0 gap-1.5 px-3 text-sm" data-testid="compare-refresh">
              <RefreshCw className={`size-4 ${progress ? "animate-spin" : ""}`} aria-hidden /> {progress ? "Buscando" : "Atualizar"}
            </button>
          </div>
          {progress && (
            <p role="status" className="text-sm">
              Buscando os preços de hoje… {progress.done} de {progress.total} itens
            </p>
          )}
          {msg && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{msg}</p>}
          {notice && <p role="status" className="rounded-2xl bg-sage p-3 text-sm">{notice}</p>}
          {cmp.found > 0 && diff != null && (
            <div className="space-y-1 rounded-2xl bg-surface-2 p-4 text-sm" data-testid="compare-summary">
              <p>
                <span className="font-medium">{cmp.found} de {products.length} itens</span> achados hoje.
              </p>
              <p>
                Por eles você pagou <span className="font-medium">{formatBRL(cmp.paidFound)}</span>; hoje, no mercado mais barato de cada item, sairiam por{" "}
                <span className="font-medium">{formatBRL(cmp.cheapestToday)}</span> (
                {Math.abs(diff) < 0.01 ? "o mesmo valor" : `${formatBRL(Math.abs(diff))} ${diff > 0 ? "a mais" : "a menos"}`}).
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
                    {s.found} {s.found === 1 ? "item" : "itens"} · {formatBRL(s.today)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5 md:p-6" aria-labelledby="itens-compra">
          <div className="mb-1 flex items-center gap-2">
            <h2 id="itens-compra" className="flex-1 text-lg font-medium tracking-[-0.02em]">Itens</h2>
            <button className="btn-ghost min-h-10 gap-1.5 px-2 text-sm" disabled={busy || !products.length} onClick={() => setPicker({ what: "todos os itens", targets: products })}>
              <ListPlus className="size-4" aria-hidden /> Pôr todos numa lista
            </button>
          </div>
          <ul className="divide-y divide-border">
            {cmp.items.map((c) => (
              <ReceiptItem
                key={c.purchase.id}
                c={c}
                storeName={storeName}
                busy={working === c.purchase.id}
                onSave={(d) => saveDetails(c.purchase as Purchase, d)}
                onAddToList={() => setPicker({ what: c.purchase.item_name, targets: [c] })}
              />
            ))}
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
      {picker && (
        <ListPicker lists={lists} what={picker.what} busy={working === "list"} onPick={(listId) => addToList(listId, picker.targets)} onClose={() => setPicker(null)} />
      )}
    </>
  );
}
