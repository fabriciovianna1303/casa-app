import { describe, expect, it } from "vitest";
import { cheapestStore, comparePair, droppedFrom, equalSpread, notesByMonth, referenceNote, splitSavings, statusOf, yesterdayWindow } from "./market-pages";
import type { CartLine, StoreOffer } from "./store-cart";
import type { StoreProduct } from "./types";

const offer = (pay: number, similar = false, accepted = false) => ({ product: { is_similar: similar, accepted, last_price: pay } as StoreProduct, pay, packs: 1, fair: pay }) as StoreOffer;
const line = (id: string, offers: Record<string, StoreOffer>): CartLine => ({ id, name: id, offers: new Map(Object.entries(offers)) });

describe("situação", () => {
  it("similar aceito pela casa vira disponível", () => {
    expect([statusOf(offer(1)), statusOf(offer(1, true)), statusOf(offer(1, true, true)), statusOf(undefined)]).toEqual(["ok", "similar", "ok", "out"]);
  });
  it("o menor preço prefere o produto da casa ao similar mais barato", () => {
    const l = line("café", { a: offer(10), b: offer(5, true) });
    expect(cheapestStore(l, ["a", "b"])).toBe("a");
    expect(cheapestStore(l, ["b"])).toBe("b");
    expect(cheapestStore(l, ["c"])).toBeNull();
  });
});

describe("dois mercados e economia", () => {
  const lines = [line("1", { a: offer(10), b: offer(8) }), line("2", { a: offer(5), b: offer(9) }), line("3", { b: offer(100) }), line("4", { a: offer(20), b: offer(2, true), c: offer(19) })];
  it("compara só os itens que os dois têm", () => {
    expect(comparePair(lines, "a", "b")).toEqual({ count: 3, a: 35, b: 19, best: 33 });
  });
  it("não conta similar sem pedir e ignora o que falta na base", () => {
    const s = splitSavings(lines, ["a", "b", "c"], "a", false);
    expect(s.counted).toBe(3);
    expect(s.combos.map((c) => c.total)).toEqual([35, 33, 32]);
    expect(s.saved).toBe(3);
    expect(splitSavings(lines, ["a", "b", "c"], "a", true).saved).toBe(20);
  });
  it("sem mercado não quebra", () => expect(splitSavings(lines, [], null, false).combos).toEqual([]));
  it("diferença só entre produtos iguais", () => expect([equalSpread(lines[0], ["a", "b"]), equalSpread(lines[3], ["a", "b"])]).toEqual([2, 0]));
});

describe("queda desde ontem", () => {
  const { from, to } = yesterdayWindow(new Date("2026-12-29T01:30:00Z")); // 22h30 do dia 28 em São Paulo
  it("usa o dia de São Paulo", () => expect([from, to]).toEqual(["2026-12-27T03:00:00.000Z", "2026-12-28T03:00:00.000Z"]));
  it("só conta preço consultado hoje e menor", () => {
    const y = new Map([["p", 10]]);
    const p = { id: "p", last_price: 9, last_checked_at: "2026-12-28T12:00:00Z" };
    expect(droppedFrom(p, y, to)).toBe(10);
    expect(droppedFrom({ ...p, last_price: 10 }, y, to)).toBeNull();
    expect(droppedFrom({ ...p, last_checked_at: "2026-12-27T12:00:00Z" }, y, to)).toBeNull();
  });
});

describe("notas", () => {
  const notes = [
    { id: "1", issued_at: "2026-11-02", total: 10.1 },
    { id: "2", issued_at: "2026-12-11", total: 20.2, reference_at: null },
    { id: "3", issued_at: "2025-12-01", total: null, reference_at: "2026-12-20T00:00:00Z" },
  ];
  it("soma por mês e por ano", () => {
    const y = notesByMonth(notes);
    expect(y.map((a) => [a.year, a.total, a.months.map((m) => m.key)])).toEqual([["2026", 30.3, ["2026-12", "2026-11"]], ["2025", 0, ["2025-12"]]]);
  });
  it("a marcada vale; sem marca, a mais recente", () => {
    expect(referenceNote(notes)?.id).toBe("3");
    expect(referenceNote(notes.slice(0, 2))?.id).toBe("2");
    expect(referenceNote([])).toBeNull();
  });
});
