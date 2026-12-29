import { describe, expect, it, vi } from "vitest";
import { fetchAll } from "../fetch-all";

const db = (total: number) => vi.fn(async (from: number, to: number) => ({ data: Array.from({ length: total }, (_, i) => i).slice(from, to + 1), error: null }));

describe("fetchAll", () => {
  it("junta as páginas até acabar", async () => {
    const page = db(2300);
    expect(await fetchAll<number>(page)).toEqual(Array.from({ length: 2300 }, (_, i) => i));
    expect(page.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it("para quando a última página vem cheia", async () => {
    expect(await fetchAll<number>(db(1000))).toHaveLength(1000);
  });
  it("repassa o erro", async () => {
    await expect(fetchAll(async () => ({ data: null, error: new Error("x") }))).rejects.toThrow("x");
  });
});
