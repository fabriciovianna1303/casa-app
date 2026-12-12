import { describe, expect, it } from "vitest";
import { lastMonths, lineTotal, summarize } from "../spending";

describe("gastos", () => {
  it("linha: preço × quantidade por unidade/kg; pacote em gramas vale o preço", () => {
    expect(lineTotal({ price_paid: 6.99, quantity: 1.25, unit: "KG" })).toBe(8.74);
    expect(lineTotal({ price_paid: "3.50", quantity: "2", unit: "UN" })).toBe(7);
    expect(lineTotal({ price_paid: 9.9, quantity: 500, unit: "g" })).toBe(9.9);
    expect(lineTotal({ price_paid: 12, quantity: null, unit: null })).toBe(12);
  });

  it("meses e somas por mês, loja e item", () => {
    const months = lastMonths(3, "2026-01-15");
    expect(months).toEqual(["2025-11", "2025-12", "2026-01"]);
    const s = summarize(
      [
        { price_paid: 10, quantity: 2, unit: "un", purchased_at: "2026-01-03", store_name: "Tauste", item_name: "ARROZ" },
        { price_paid: 5, quantity: null, unit: null, purchased_at: "2026-01-09", store_name: "Confiança", item_name: "arroz" },
        { price_paid: 7, quantity: null, unit: null, purchased_at: "2025-12-20", store_name: null, item_name: "Café" },
        { price_paid: 99, quantity: null, unit: null, purchased_at: "2025-01-01", store_name: "X", item_name: "Velho" },
      ],
      months,
    );
    expect(s.months.map((m) => m.value)).toEqual([0, 7, 25]);
    expect(s.stores("2026-01")).toEqual([["Tauste", 20], ["Confiança", 5]]);
    expect(s.items("2026-01")).toEqual([["Arroz", 25]]);
    expect(s.stores("2025-12")).toEqual([["Sem loja", 7]]);
  });
});
