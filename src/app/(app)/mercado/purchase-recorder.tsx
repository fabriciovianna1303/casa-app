"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty, parseDecimal } from "@/lib/format";
import type { GroceryItem, Store } from "@/lib/types";
import { QrCode } from "lucide-react";
import { NfceImport } from "./nfce-import";
import { packsNeeded } from "@/lib/projection";
import { parsePack, unitPrice, type Pack } from "@/lib/prices";
import type { ItemPrices } from "./use-prices";

const fmtN = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
const packText = (p: Pack) =>
  p.unit === "g" ? (p.qty >= 1000 ? `${fmtN(p.qty / 1000)} kg` : `${fmtN(p.qty)} g`) : p.unit === "ml" ? (p.qty >= 1000 ? `${fmtN(p.qty / 1000)} L` : `${fmtN(p.qty)} ml`) : `${fmtN(p.qty)} un`;

/** Registra o preço pago de cada item comprado. Esse preço é a referência dos alertas. */
export function PurchaseRecorder({
  householdId,
  items,
  allItems,
  onDone,
  onReceipt,
  startWithNfce = false,
  prices,
}: {
  prices?: Map<string, ItemPrices>;
  startWithNfce?: boolean;
  householdId: string;
  items: GroceryItem[];
  allItems: GroceryItem[];
  onDone: (clearList: boolean) => void;
  onReceipt: (itemIds: string[], removeFromList: boolean) => void;
}) {
  const [nfce, setNfce] = useState(startWithNfce);
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState("");
  const [otherStore, setOtherStore] = useState("");
  const [date, setDate] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
  );
  type Row = { price: string; qty: string; size: string; brand: string };
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [extra, setExtra] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const chosen = [...items, ...allItems.filter((i) => extra.includes(i.id) && !items.some((x) => x.id === i.id))];

  useEffect(() => {
    createClient()
      .from("household_stores")
      .select("store:stores(*)")
      .eq("household_id", householdId)
      .order("created_at")
      .order("store_id")
      .then(({ data }) => {
        const list = ((data ?? []) as unknown as { store: Store }[]).map((r) => r.store).filter(Boolean);
        setStores(list);
        if (list[0]) setStoreId(list[0].id);
        else setStoreId("outro");
      });
  }, [householdId]);

  /** Valores sugeridos: o produto escolhido na loja (marca e tamanho) e quantas embalagens a lista pede. */
  const suggest = (i: GroceryItem): Row => {
    const best = prices?.get(i.id)?.best ?? null;
    const paid = prices?.get(i.id)?.paid ?? null;
    const pack = best ? (best.pack_qty && best.pack_unit ? { qty: Number(best.pack_qty), unit: best.pack_unit } : parsePack(best.name)) : (paid?.pack ?? null);
    return {
      price: "",
      qty: String(packsNeeded(i.quantity, i.unit, pack)),
      size: pack ? packText(pack) : "",
      brand: best?.brand ?? paid?.brand ?? "",
    };
  };
  const rowOf = (i: GroceryItem) => rows[i.id] ?? suggest(i);
  const setRow = (i: GroceryItem, patch: Partial<Row>) => setRows((r) => ({ ...r, [i.id]: { ...rowOf(i), ...patch } }));

  const filled = chosen
    .map((i) => {
      const r = rowOf(i);
      const qty = parseDecimal(r.qty);
      return { item: i, price: parseDecimal(r.price), qty: qty && qty > 0 ? qty : 1, pack: parsePack(r.size.trim() ? (/^\d/.test(r.size.trim()) ? r.size : `1 ${r.size}`) : ""), brand: r.brand.trim() || null };
    })
    .filter((r) => r.price != null && r.price > 0);
  const total = filled.reduce((sum, r) => sum + (r.price ?? 0) * r.qty, 0);

  async function save() {
    if (filled.length === 0) return setMsg("Preencha o preço de pelo menos um item.");
    setSaving(true);
    const store = stores.find((s) => s.id === storeId);
    const { error } = await createClient()
      .from("purchases")
      .insert(
        filled.map(({ item, price, qty, pack, brand }) => ({
          household_id: householdId,
          item_id: item.id,
          item_name: item.name,
          store_id: store?.id ?? null,
          store_name: store?.name ?? (otherStore.trim() || null),
          // Preço de uma embalagem × quantas embalagens; com o tamanho, os alertas comparam por kg/L
          price_paid: price,
          quantity: qty,
          unit: "un",
          brand: brand?.slice(0, 80) ?? null,
          pack_qty: pack?.qty ?? null,
          pack_unit: pack?.unit ?? null,
          purchased_at: date,
        })),
      );
    setSaving(false);
    if (error) return setMsg(ptError(error));
    onDone(items.length > 0);
  }

  if (nfce) return <NfceImport householdId={householdId} items={allItems} onSaved={onReceipt} onCancel={() => setNfce(false)} />;

  const scan = (
    <button onClick={() => setNfce(true)} className="card flex w-full items-center gap-3 bg-sky p-4 text-left text-foreground">
      <QrCode className="size-6 shrink-0" aria-hidden />
      <span className="flex-1">
        <span className="block font-medium">Ler o QR Code do cupom</span>
        <span className="block text-sm text-foreground/70">Todos os preços pagos de uma vez, direto da nota fiscal.</span>
      </span>
    </button>
  );

  const addable = allItems.filter((i) => !chosen.some((c) => c.id === i.id)).sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));

  return (
    <div className="space-y-4">
      {scan}
      <p className="text-sm text-muted">
        Ou digite o preço de cada embalagem, quantas levou, o tamanho e a marca. Com o tamanho, o app compara por kg ou litro nos alertas.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="ps" className="label">Loja</label>
          <select id="ps" className="input" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="outro">Outra</option>
          </select>
        </div>
        <div>
          <label htmlFor="pd" className="label">Data</label>
          <input id="pd" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      {storeId === "outro" && (
        <div>
          <p className="label" aria-hidden>Nome da loja</p>
          <input className="input" value={otherStore} onChange={(e) => setOtherStore(e.target.value)} aria-label="Nome da loja" />
        </div>
      )}
      {chosen.length === 0 && <p className="rounded-2xl bg-surface-2 p-3 text-sm text-muted">Marque os itens que estão no carrinho, ou escolha abaixo o que comprou.</p>}
      <ul className="space-y-3">
        {chosen.map((i) => {
          const r = rowOf(i);
          const price = parseDecimal(r.price);
          const qty = parseDecimal(r.qty) || 1;
          const pack = parsePack(r.size.trim() ? (/^\d/.test(r.size.trim()) ? r.size : `1 ${r.size}`) : "");
          const per = price ? unitPrice(price, pack) : null;
          return (
            <li key={i.id} className="space-y-2 rounded-3xl bg-surface-2 p-3" data-testid="purchase-row">
              <p className="flex items-baseline justify-between gap-2 px-1">
                <span className="font-medium">{i.name}</span>
                {i.quantity != null && <span className="text-xs text-muted">lista: {formatQty(i.quantity, i.unit)}</span>}
              </p>
              <div className="grid grid-cols-[1fr_5.5rem] gap-2">
                <div>
                  <label htmlFor={`p-${i.id}`} className="label">Preço da embalagem</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm text-muted">R$</span>
                    <input id={`p-${i.id}`} className="input pl-11" inputMode="decimal" value={r.price} onChange={(e) => setRow(i, { price: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label htmlFor={`q-${i.id}`} className="label">Qtd.</label>
                  <input id={`q-${i.id}`} className="input text-center" inputMode="decimal" value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor={`s-${i.id}`} className="label">Peso ou volume</label>
                  <input id={`s-${i.id}`} className="input" value={r.size} onChange={(e) => setRow(i, { size: e.target.value })} />
                  <span className="help">Como 5 kg ou 1 L.</span>
                </div>
                <div>
                  <label htmlFor={`b-${i.id}`} className="label">Marca</label>
                  <input id={`b-${i.id}`} className="input" value={r.brand} maxLength={80} onChange={(e) => setRow(i, { brand: e.target.value })} />
                </div>
              </div>
              {price ? (
                <p className="px-1 text-xs text-muted">
                  {qty !== 1 && `${formatBRL(price * qty)} no total · `}
                  {per ? `${formatBRL(per.value)}/${per.per}` : r.size.trim() ? "Tamanho não reconhecido (use g, kg, ml ou L)" : "Sem tamanho: o alerta compara o preço da embalagem"}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {addable.length > 0 && (
        <div>
          <label htmlFor="padd" className="label">Comprou outro item?</label>
          <select id="padd" className="input" value="" onChange={(e) => e.target.value && setExtra((x) => [...x, e.target.value])}>
            <option value="">Escolher item…</option>
            {addable.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </div>
      )}
      <p className="text-right text-sm">Total: <strong data-testid="purchase-total">{formatBRL(total)}</strong></p>
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <div className="flex gap-2">
        <button onClick={() => onDone(false)} className="btn-secondary flex-1">Agora não</button>
        <button onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? "Salvando…" : items.length ? "Salvar e limpar" : "Salvar"}</button>
      </div>
    </div>
  );
}
