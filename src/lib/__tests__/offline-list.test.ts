import { describe, expect, it } from "vitest";
import { applyOp, applyOps, enqueue, flushQueue, isNetworkError, type Executor, type ListOp } from "../offline-list";
import type { GroceryItem } from "../types";

const HH = "hh-1";
const item = (over: Partial<GroceryItem>): GroceryItem => ({
  id: "a",
  household_id: HH,
  section_id: null,
  name: "Arroz",
  quantity: null,
  unit: null,
  note: null,
  on_list: false,
  checked: false,
  checked_at: null,
  is_staple: false,
  times_added: 3,
  last_added_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});

const netErr = { message: "TypeError: Load failed" };

describe("applyOp", () => {
  it("adiciona item novo com id temporário só uma vez", () => {
    const op: ListOp = { kind: "add", targetId: "tmp-1", name: "Feijão", quantity: 1, unit: "kg", sectionId: "s1" };
    const once = applyOp([], op, HH);
    const twice = applyOp(once, op, HH);
    expect(twice).toHaveLength(1);
    expect(twice[0]).toMatchObject({ id: "tmp-1", name: "Feijão", on_list: true, section_id: "s1" });
  });

  it("item que já existe pelo nome volta para a lista sem duplicar", () => {
    const list = [item({ id: "a", name: "Arroz", section_id: "s2", checked: true })];
    const out = applyOp(list, { kind: "add", targetId: "tmp-9", name: "arroz", quantity: 2, unit: "kg", sectionId: null }, HH);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "a", on_list: true, checked: false, quantity: 2, section_id: "s2" });
  });

  it("aplica mudanças em vários itens", () => {
    const list = [item({ id: "a" }), item({ id: "b", name: "Leite" })];
    const out = applyOps(list, [{ kind: "update", ids: ["a", "b"], patch: { on_list: true } }], HH);
    expect(out.every((x) => x.on_list)).toBe(true);
  });
});

describe("enqueue", () => {
  it("junta mudanças seguidas no mesmo item", () => {
    let q: ListOp[] = [];
    q = enqueue(q, { kind: "update", ids: ["a"], patch: { checked: true } });
    q = enqueue(q, { kind: "update", ids: ["a"], patch: { checked: false } });
    expect(q).toEqual([{ kind: "update", ids: ["a"], patch: { checked: false } }]);
  });
});

describe("isNetworkError", () => {
  it("reconhece erros de rede do Chrome e do iPhone", () => {
    expect(isNetworkError({ message: "TypeError: Failed to fetch" })).toBe(true);
    expect(isNetworkError(netErr)).toBe(true);
    expect(isNetworkError({ message: "new row violates row-level security" })).toBe(false);
  });
});

describe("flushQueue", () => {
  const ops: ListOp[] = [
    { kind: "add", targetId: "tmp-1", name: "Feijão", quantity: null, unit: null, sectionId: null },
    { kind: "update", ids: ["tmp-1"], patch: { checked: true } },
    { kind: "update", ids: ["a"], patch: { on_list: true } },
  ];

  it("envia em ordem e troca o id temporário pelo real", async () => {
    const calls: string[] = [];
    const exec: Executor = {
      add: async (op) => {
        calls.push(`add ${op.name}`);
        return { row: item({ id: "real-1", name: op.name }) };
      },
      update: async (ids) => {
        calls.push(`update ${ids.join(",")}`);
        return {};
      },
    };
    const res = await flushQueue(ops, exec);
    expect(calls).toEqual(["add Feijão", "update real-1", "update a"]);
    expect(res.remaining).toEqual([]);
    expect(res.created).toEqual([{ tempId: "tmp-1", row: expect.objectContaining({ id: "real-1" }) }]);
  });

  it("para no erro de rede e guarda o resto, já com o id real", async () => {
    let n = 0;
    const exec: Executor = {
      add: async () => ({ row: item({ id: "real-1", name: "Feijão" }) }),
      update: async () => (n++ === 0 ? { error: netErr } : {}),
    };
    const res = await flushQueue(ops, exec);
    expect(res.remaining).toEqual([
      { kind: "update", ids: ["real-1"], patch: { checked: true } },
      { kind: "update", ids: ["a"], patch: { on_list: true } },
    ]);
  });

  it("erro definitivo descarta a mudança e as que dependem dela", async () => {
    const updates: string[][] = [];
    const exec: Executor = {
      add: async () => ({ error: { message: "permission denied" } }),
      update: async (ids) => {
        updates.push(ids);
        return {};
      },
    };
    const res = await flushQueue(ops, exec);
    expect(res.errors).toHaveLength(1);
    expect(updates).toEqual([["a"]]);
    expect(res.remaining).toEqual([]);
  });
});

describe("mudança presa por falha de rede", () => {
  it("guarda o motivo e espaça as novas tentativas", async () => {
    const { flushQueue: fq, retryDelay } = await import("../offline-list");
    const ops: ListOp[] = [{ kind: "update", ids: ["a"], patch: { checked: true } }];
    const exec: Executor = { add: async () => ({}), update: async () => ({ error: { message: "Load failed" } }) };
    const r = await fq(ops, exec);
    expect(r.remaining.length).toBe(1);
    expect(r.blocked).toBe("Load failed");
    expect([0, 1, 2, 3, 10].map(retryDelay)).toEqual([5000, 10000, 20000, 40000, 120000]);
  });
});
