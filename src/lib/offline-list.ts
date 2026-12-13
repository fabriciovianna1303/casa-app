/**
 * Lista de mercado offline: cópia local da lista e fila de mudanças feitas sem internet.
 * As mudanças entram na fila, aparecem na hora na tela e são enviadas quando a conexão volta.
 * Conflitos entre os dois celulares: vale a última mudança de cada campo.
 */
import type { GroceryItem, GrocerySection } from "./types";

export type ItemPatch = Partial<Omit<GroceryItem, "id" | "household_id">>;

export type ListOp =
  | { kind: "update"; ids: string[]; patch: ItemPatch }
  | {
      kind: "add";
      /** id do item na tela: um existente (mesmo nome) ou temporário "tmp-..." */
      targetId: string;
      name: string;
      quantity: number | null;
      unit: string | null;
      sectionId: string | null;
    };

export type Snapshot = { sections: GrocerySection[]; items: GroceryItem[]; savedAt: string };

export const isTempId = (id: string) => id.startsWith("tmp-");

export function newTempId() {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
  return `tmp-${rand}`;
}

/** Erro de rede (sem internet, servidor fora), em que vale tentar de novo depois. */
export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  const msg = (typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : String(err)).toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("load failed") || // Safari/iPhone
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("fetch failed") ||
    msg.includes("timeout") ||
    msg.includes("aborted")
  );
}

/** Aplica uma mudança na lista da tela. Pode ser aplicada mais de uma vez sem duplicar itens. */
export function applyOp(items: GroceryItem[], op: ListOp, householdId: string, now = new Date().toISOString()): GroceryItem[] {
  if (op.kind === "update") {
    const ids = new Set(op.ids);
    return items.map((x) => (ids.has(x.id) ? { ...x, ...op.patch } : x));
  }
  const lower = op.name.trim().toLowerCase();
  const existing = items.find((x) => x.id === op.targetId) ?? items.find((x) => x.name.toLowerCase() === lower);
  if (existing) {
    // Igual ao servidor: volta para a lista, desmarcado, e só troca o que veio preenchido
    return items.map((x) =>
      x.id === existing.id
        ? {
            ...x,
            on_list: true,
            checked: false,
            checked_at: null,
            quantity: op.quantity ?? x.quantity,
            unit: op.unit ?? x.unit,
            section_id: op.sectionId ?? x.section_id,
          }
        : x,
    );
  }
  return [
    ...items,
    {
      id: op.targetId,
      household_id: householdId,
      section_id: op.sectionId,
      name: op.name.trim(),
      quantity: op.quantity,
      unit: op.unit,
      note: null,
      on_list: true,
      checked: false,
      checked_at: null,
      is_staple: false,
      times_added: 1,
      last_added_at: now,
      updated_at: now,
    },
  ];
}

export function applyOps(items: GroceryItem[], ops: ListOp[], householdId: string) {
  return ops.reduce((acc, op) => applyOp(acc, op, householdId), items);
}

/** Junta mudanças seguidas no mesmo conjunto de itens para enviar menos requisições. */
export function enqueue(queue: ListOp[], op: ListOp): ListOp[] {
  const last = queue[queue.length - 1];
  if (
    op.kind === "update" &&
    last?.kind === "update" &&
    last.ids.length === op.ids.length &&
    last.ids.every((id, i) => id === op.ids[i])
  ) {
    return [...queue.slice(0, -1), { ...last, patch: { ...last.patch, ...op.patch } }];
  }
  return [...queue, op];
}

export type Executor = {
  add: (op: Extract<ListOp, { kind: "add" }>) => Promise<{ row?: GroceryItem; error?: unknown }>;
  update: (ids: string[], patch: ItemPatch) => Promise<{ error?: unknown }>;
};

export type FlushResult = {
  /** O que ainda falta enviar (parou por falta de rede) */
  remaining: ListOp[];
  /** Itens criados no servidor, para trocar o temporário pelo real */
  created: { tempId: string; row: GroceryItem }[];
  /** Erros definitivos (não de rede); a mudança foi descartada */
  errors: unknown[];
  /** Motivo da falha de rede que parou o envio (a mudança continua na fila) */
  blocked?: string;
};

/** Envia a fila em ordem. Para no primeiro erro de rede e devolve o resto para tentar depois. */
export async function flushQueue(queue: ListOp[], exec: Executor): Promise<FlushResult> {
  const idMap = new Map<string, string>();
  const dropped = new Set<string>();
  const created: FlushResult["created"] = [];
  const errors: unknown[] = [];
  const mapIds = (ids: string[]) => ids.map((id) => idMap.get(id) ?? id);

  for (let i = 0; i < queue.length; i++) {
    const op = queue[i];
    if (op.kind === "add") {
      const { row, error } = await exec.add(op);
      if (error) {
        if (isNetworkError(error)) return { remaining: remap(queue.slice(i), idMap), created, errors, blocked: errorText(error) };
        errors.push(error);
        if (isTempId(op.targetId)) dropped.add(op.targetId);
        continue;
      }
      if (row && row.id !== op.targetId) {
        idMap.set(op.targetId, row.id);
        if (isTempId(op.targetId)) created.push({ tempId: op.targetId, row });
      }
    } else {
      // Itens temporários que não chegaram a existir no servidor ficam de fora
      const ids = mapIds(op.ids).filter((id) => !dropped.has(id) && !isTempId(id));
      if (!ids.length) continue;
      const { error } = await exec.update(ids, op.patch);
      if (error) {
        if (isNetworkError(error)) return { remaining: remap(queue.slice(i), idMap), created, errors, blocked: errorText(error) };
        errors.push(error);
      }
    }
  }
  return { remaining: [], created, errors };
}

function errorText(err: unknown): string {
  const msg = typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : String(err);
  return msg.slice(0, 120);
}

/** Espera até a próxima tentativa de envio: 5 s, 10 s, 20 s, 40 s… até 2 min. */
export function retryDelay(attempt: number): number {
  return Math.min(120_000, 5_000 * 2 ** Math.max(0, attempt));
}

function remap(ops: ListOp[], idMap: Map<string, string>): ListOp[] {
  if (!idMap.size) return ops;
  return ops.map((op) =>
    op.kind === "update"
      ? { ...op, ids: op.ids.map((id) => idMap.get(id) ?? id) }
      : { ...op, targetId: idMap.get(op.targetId) ?? op.targetId },
  );
}

/* ---------- guardar no aparelho ---------- */

const snapKey = (hh: string) => `casa:lista:${hh}`;
const queueKey = (hh: string) => `casa:fila:${hh}`;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export const loadSnapshot = (hh: string) => read<Snapshot>(snapKey(hh));
export const saveSnapshot = (hh: string, snap: Snapshot) => write(snapKey(hh), snap);
export const loadQueue = (hh: string) => read<ListOp[]>(queueKey(hh)) ?? [];
export function saveQueue(hh: string, queue: ListOp[]) {
  if (queue.length) write(queueKey(hh), queue);
  else
    try {
      localStorage.removeItem(queueKey(hh));
    } catch {}
}

/** Apaga as cópias locais ao sair da conta (celular compartilhado). */
export function clearLocalData() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("casa:lista:") || key.startsWith("casa:fila:") || key.startsWith("casa:casas:") || key.startsWith("casa:tela:")) localStorage.removeItem(key);
    }
  } catch {}
}
