// Atualiza preços de produtos vinculados, sem repetir a mesma consulta e com pausa entre pedidos.
import { parsePack, unitPrice } from "./units.ts";
import { AdapterError, type FetchLike, type PriceResult, type StoreAdapter } from "./types.ts";

export type Linked = {
  id: string;
  store_id: string;
  location: string;
  external_id: string;
  url: string | null;
  name: string;
  pack_qty: number | null;
  pack_unit: "g" | "ml" | "un" | null;
};

export type Outcome =
  | { id: string; ok: true; result: PriceResult; unitPrice: number | null }
  | { id: string; ok: false; error: string };

export type StoreSummary = { store_id: string; checked: number; failed: number; error: string | null };

export async function refreshPrices(
  products: Linked[],
  adapters: Record<string, StoreAdapter>,
  fetchFn: FetchLike,
  opts: { delayMs?: number; maxPerStore?: number; parallel?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ outcomes: Outcome[]; stores: StoreSummary[]; refused: boolean }> {
  const delay = opts.delayMs ?? 400;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const groups = new Map<string, Linked[]>();
  for (const p of products) {
    const key = `${p.store_id}|${p.location}|${p.external_id}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const outcomes: Outcome[] = [];
  const stores = new Map<string, StoreSummary>();
  const perStore = new Map<string, number>();
  const queue = [...groups.values()];
  // A loja recusou (403) ou pediu para esperar (429): ninguém pega mais produtos desta rodada
  let refused = false;
  const one = async (group: Linked[], wait: () => Promise<void>) => {
    const p = group[0];
    const adapter = adapters[p.store_id];
    const summary = stores.get(p.store_id) ?? { store_id: p.store_id, checked: 0, failed: 0, error: null };
    stores.set(p.store_id, summary);
    if (!adapter) {
      for (const g of group) outcomes.push({ id: g.id, ok: false, error: "Loja sem adaptador" });
      return;
    }
    const n = (perStore.get(p.store_id) ?? 0) + 1;
    perStore.set(p.store_id, n);
    if (opts.maxPerStore && n > opts.maxPerStore) {
      for (const g of group) outcomes.push({ id: g.id, ok: false, error: "Limite de consultas desta rodada" });
      return;
    }
    await wait();
    if (refused) return;
    summary.checked++;
    try {
      const result = await adapter.getPrice({ externalId: p.external_id, url: p.url, location: p.location }, fetchFn);
      for (const g of group) {
        const pack = g.pack_qty && g.pack_unit ? { qty: Number(g.pack_qty), unit: g.pack_unit } : parsePack(g.name);
        outcomes.push({ id: g.id, ok: true, result, unitPrice: unitPrice(result.price, pack)?.value ?? null });
      }
    } catch (e) {
      summary.failed++;
      if (opts.parallel && e instanceof AdapterError && (e.status === 403 || e.status === 429)) refused = true;
      const msg = e instanceof AdapterError ? e.message : "Falha ao consultar a loja";
      summary.error = msg;
      for (const g of group) outcomes.push({ id: g.id, ok: false, error: msg });
    }
  };
  // Cada fila consulta um produto por vez, com pausa entre os seus pedidos
  await Promise.all(
    Array.from({ length: opts.parallel ?? 1 }, async () => {
      let first = true;
      const wait = async () => {
        if (!first) await sleep(delay);
        first = false;
      };
      while (queue.length && !refused) await one(queue.shift()!, wait);
    }),
  );
  return { outcomes, stores: [...stores.values()], refused };
}
