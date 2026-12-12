import { describe, expect, it } from "vitest";
import { listCounts, projectItems, splitPatch } from "../lists";
import type { GroceryItem, GroceryListItem } from "../types";

const item = (id: string, extra: Partial<GroceryItem> = {}) =>
  ({ id, household_id: "h", section_id: null, name: id, quantity: null, unit: null, note: null, on_list: true, checked: false, checked_at: null, is_staple: false, times_added: 1, last_added_at: "", updated_at: "", ...extra }) as GroceryItem;
const mem = (list: string, itemId: string, extra: Partial<GroceryListItem> = {}) =>
  ({ list_id: list, item_id: itemId, household_id: "h", on_list: true, checked: false, checked_at: null, quantity: null, unit: null, ...extra }) as GroceryListItem;

describe("listas", () => {
  it("mostra só o que está na lista aberta, com a quantidade dela", () => {
    const catalog = [item("arroz", { quantity: 1, unit: "kg" }), item("leite"), item("cafe")];
    const members = [mem("mes", "arroz", { quantity: 5, unit: "kg" }), mem("agora", "leite", { checked: true }), mem("mes", "cafe", { on_list: false })];
    const mes = projectItems(catalog, members, "mes");
    expect(mes.find((i) => i.id === "arroz")).toMatchObject({ on_list: true, quantity: 5 });
    expect(mes.find((i) => i.id === "leite")).toMatchObject({ on_list: false, checked: false });
    expect(mes.find((i) => i.id === "cafe")?.on_list).toBe(false);
    const agora = projectItems(catalog, members, "agora");
    expect(agora.find((i) => i.id === "leite")).toMatchObject({ on_list: true, checked: true });
    expect(agora.find((i) => i.id === "arroz")?.on_list).toBe(false);
  });
  it("sem quantidade na lista, usa a última quantidade do catálogo", () => {
    const r = projectItems([item("arroz", { quantity: 2, unit: "kg" })], [mem("mes", "arroz")], "mes");
    expect(r[0]).toMatchObject({ quantity: 2, unit: "kg" });
  });
  it("separa o que é da lista do que é do catálogo", () => {
    const { list, catalog } = splitPatch({ checked: true, checked_at: "x", quantity: 3, unit: "kg", note: "sem lactose", section_id: "s" });
    expect(list).toEqual({ checked: true, checked_at: "x", quantity: 3, unit: "kg" });
    expect(catalog).toEqual({ quantity: 3, unit: "kg", note: "sem lactose", section_id: "s" });
    expect(splitPatch({ on_list: false }).catalog).toEqual({});
  });
  it("conta itens e marcados de cada lista", () => {
    const members = [mem("a", "1"), mem("a", "2", { checked: true }), mem("a", "3", { on_list: false }), mem("b", "1")];
    expect(listCounts(members, "a")).toEqual({ total: 2, checked: 1 });
  });
});
