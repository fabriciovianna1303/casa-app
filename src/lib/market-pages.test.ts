import { describe, expect, it } from "vitest";
import { formatQty } from "./format";
import { assignStores, gapTo, storeGap, cheapestStore, comparePair, droppedFrom, equalSpread, notesByMonth, referenceNote, splitSavings, statusOf, yesterdayWindow } from "./market-pages";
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

describe("mercado escolhido", () => {
  const choices = new Map([["arroz", "a"], ["óleo", "b"], ["café", "c"]]);
  it("com um mercado, tudo fica nele, tendo ou não o produto", () => {
    expect([...assignStores(["arroz", "óleo", "café", "sal"], ["a"], choices).values()]).toEqual(["a", "a", "a", "a"]);
  });
  it("com dois, vale a escolha; o que era de um terceiro volta para o primeiro", () => {
    expect([...assignStores(["arroz", "óleo", "café", "sal"], ["a", "b"], choices).values()]).toEqual(["a", "b", "a", "a"]);
  });
  it("sem mercado, ninguém é escolhido", () => expect(assignStores(["arroz"], [], choices).size).toBe(0));
});

describe("diferença de preço", () => {
  const product = (last_price: number | null, pack_qty: number | null = 1000, name = "Produto") => ({ name, last_price, pack_qty, pack_unit: pack_qty ? ("g" as const) : null });
  it("entre dois mercados, em reais e em porcentagem do mais caro", () => {
    expect(storeGap(product(22.68), product(25.08))).toEqual({ cheaper: "a", diff: 2.4, pct: 9.6, unit: null });
    expect(storeGap(product(5), product(5))).toEqual({ cheaper: null, diff: 0, pct: 0, unit: null });
    expect(storeGap(product(5), product(null))).toBeNull();
  });
  it("com pesos diferentes, mostra também por kg", () => {
    const g = storeGap(product(10, 1000), product(8, 500))!;
    expect(g.cheaper).toBe("b");
    expect(g.unit).toEqual({ cheaper: "a", diff: 6, pct: 37.5, per: "kg" });
  });
  it("em relação a uma base, com sinal; pesos diferentes viram preço por medida", () => {
    expect(gapTo(product(25.08), product(22.68))).toEqual({ diff: 2.4, pct: 10.6, per: null });
    expect(gapTo(product(8, 500), product(10, 1000))).toEqual({ diff: 6, pct: 60, per: "kg" });
    expect(gapTo(product(8, null), product(10, 1000))).toEqual({ diff: -2, pct: -20, per: null });
  });
});

it("quantidade com a unidade no plural", () => {
  expect([formatQty(2, "maço"), formatQty(1, "maço"), formatQty(200, "g"), formatQty(3, "L"), formatQty(2, null)]).toEqual(["2 maços", "1 maço", "200 g", "3 L", "2"]);
});
