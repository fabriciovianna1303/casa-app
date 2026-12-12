export type SpendRow = {
  price_paid: number | string;
  quantity: number | string | null;
  unit: string | null;
  purchased_at: string;
  store_name: string | null;
  item_name: string;
  receipt_id?: string | null;
};

const PER_QTY = new Set(["", "un", "und", "unid", "unidade", "unidades", "pc", "pct", "kg", "l", "lt", "cx", "dz"]);

/** Quanto saiu aquela linha: preço × quantidade quando o preço é por unidade/kg/L; senão o próprio preço (ex.: "500 g" a R$ 9,90). */
export function lineTotal(r: Pick<SpendRow, "price_paid" | "quantity" | "unit">) {
  const price = Number(r.price_paid);
  const q = r.quantity == null ? null : Number(r.quantity);
  const unit = (r.unit ?? "").trim().toLowerCase();
  if (!q || q <= 0 || !PER_QTY.has(unit)) return round(price);
  return round(price * q);
}

const round = (n: number) => Math.round(n * 100) / 100;

export const monthKey = (date: string) => date.slice(0, 7);

/** Últimos `n` meses (yyyy-mm), do mais antigo ao atual. */
export function lastMonths(n: number, today: string) {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

export function summarize(rows: SpendRow[], months: string[]) {
  const byMonth = new Map(months.map((k) => [k, 0]));
  const byStore = new Map<string, Map<string, number>>();
  const byItem = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const k = monthKey(r.purchased_at);
    if (!byMonth.has(k)) continue;
    const v = lineTotal(r);
    byMonth.set(k, round(byMonth.get(k)! + v));
    const s = (r.store_name ?? "").trim() || "Sem loja";
    const sm = byStore.get(k) ?? new Map();
    sm.set(s, round((sm.get(s) ?? 0) + v));
    byStore.set(k, sm);
    const name = r.item_name.trim();
    const label = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
    const im = byItem.get(k) ?? new Map();
    im.set(label, round((im.get(label) ?? 0) + v));
    byItem.set(k, im);
  }
  const sorted = (m?: Map<string, number>) => [...(m ?? new Map()).entries()].sort((a, b) => b[1] - a[1]);
  return {
    months: months.map((k) => ({ key: k, value: byMonth.get(k) ?? 0 })),
    stores: (k: string) => sorted(byStore.get(k)),
    items: (k: string) => sorted(byItem.get(k)),
  };
}
