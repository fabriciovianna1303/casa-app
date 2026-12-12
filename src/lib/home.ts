import type { HomeItem, HomePriority, Room } from "./types";

export const PRIORITIES: { id: HomePriority; label: string }[] = [
  { id: "precisa", label: "Precisa" },
  { id: "quero", label: "Quero" },
  { id: "um_dia", label: "Um dia" },
];
export const priorityLabel = (p: HomePriority) => PRIORITIES.find((x) => x.id === p)?.label ?? p;
const rank: Record<HomePriority, number> = { precisa: 0, quero: 1, um_dia: 2 };

/** Ordena por prioridade e depois por nome. */
export function sortHomeItems(items: HomeItem[]) {
  return [...items].sort((a, b) => rank[a.priority] - rank[b.priority] || a.name.localeCompare(b.name, "pt-BR"));
}

export type RoomGroup = { room: Room | null; items: HomeItem[]; total: number; missingPrice: number };

/** Itens a comprar agrupados por cômodo (na ordem dos cômodos), com total estimado. */
export function groupByRoom(items: HomeItem[], rooms: Room[]): RoomGroup[] {
  const open = items.filter((i) => i.status === "a_comprar");
  const ordered = [...rooms].sort((a, b) => a.position - b.position);
  const ids = new Set(ordered.map((r) => r.id));
  const groups: RoomGroup[] = [...ordered.map((r) => ({ room: r as Room | null })), { room: null }].map(({ room }) => {
    const list = sortHomeItems(open.filter((i) => (room ? i.room_id === room.id : !i.room_id || !ids.has(i.room_id))));
    return {
      room,
      items: list,
      total: list.reduce((s, i) => s + (i.estimated_price != null ? Number(i.estimated_price) : 0), 0),
      missingPrice: list.filter((i) => i.estimated_price == null).length,
    };
  });
  return groups.filter((g) => g.room || g.items.length);
}

export function totalsByPriority(items: HomeItem[]) {
  const open = items.filter((i) => i.status === "a_comprar");
  return PRIORITIES.map((p) => ({
    ...p,
    count: open.filter((i) => i.priority === p.id).length,
    total: open.filter((i) => i.priority === p.id).reduce((s, i) => s + Number(i.estimated_price ?? 0), 0),
  }));
}
