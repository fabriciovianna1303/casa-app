"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, parseDecimal } from "@/lib/format";
import type { GroceryItem, Store } from "@/lib/types";
import { QrCode } from "lucide-react";
import { NfceImport } from "./nfce-import";
import { lineTotal } from "@/lib/spending";

/** Registra o preço pago de cada item comprado. Esse preço é a referência dos alertas. */
export function PurchaseRecorder({
  householdId,
  items,
  allItems,
  onDone,
  onReceipt,
  startWithNfce = false,
}: {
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
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    createClient()
      .from("household_stores")
      .select("store:stores(*)")
      .eq("household_id", householdId)
      .then(({ data }) => {
        const list = ((data ?? []) as unknown as { store: Store }[]).map((r) => r.store).filter(Boolean);
        setStores(list);
        if (list[0]) setStoreId(list[0].id);
        else setStoreId("outro");
      });
  }, [householdId]);

  const filled = items
    .map((i) => ({ item: i, price: parseDecimal(prices[i.id] ?? "") }))
    .filter((r) => r.price != null);
  const total = filled.reduce((sum, r) => sum + lineTotal({ price_paid: r.price ?? 0, quantity: r.item.quantity, unit: r.item.unit }), 0);

  async function save() {
    if (filled.length === 0) return setMsg("Preencha o preço de pelo menos um item.");
    setSaving(true);
    const store = stores.find((s) => s.id === storeId);
    const { error } = await createClient()
      .from("purchases")
      .insert(
        filled.map(({ item, price }) => ({
          household_id: householdId,
          item_id: item.id,
          item_name: item.name,
          store_id: store?.id ?? null,
          store_name: store?.name ?? (otherStore.trim() || null),
          price_paid: price,
          quantity: item.quantity,
          unit: item.unit,
          purchased_at: date,
        })),
      );
    setSaving(false);
    if (error) return setMsg(ptError(error));
    onDone(true);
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

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        {scan}
        <p className="text-sm text-muted">Ou marque os itens que estão no carrinho e volte aqui para digitar quanto pagou em cada um.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {scan}
      <p className="text-sm text-muted">Ou digite o preço pago de cada item (por unidade, kg ou litro). Ele vira a referência dos alertas de queda ou alta.</p>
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
        <input className="input" placeholder="Nome da loja" value={otherStore} onChange={(e) => setOtherStore(e.target.value)} aria-label="Nome da loja" />
      )}
      <ul className="divide-y divide-border">
        {items.map((i) => (
          <li key={i.id} className="flex min-h-12 items-center gap-3">
            <label htmlFor={`p-${i.id}`} className="flex-1 text-sm">{i.name}</label>
            <div className="relative w-32">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted">R$</span>
              <input
                id={`p-${i.id}`}
                className="input pl-9 text-right"
                inputMode="decimal"
                placeholder="0,00"
                value={prices[i.id] ?? ""}
                onChange={(e) => setPrices((p) => ({ ...p, [i.id]: e.target.value }))}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="text-right text-sm">Total: <strong>{formatBRL(total)}</strong></p>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <div className="flex gap-2">
        <button onClick={() => onDone(false)} className="btn-secondary flex-1">Agora não</button>
        <button onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? "Salvando…" : "Salvar e limpar"}</button>
      </div>
    </div>
  );
}
