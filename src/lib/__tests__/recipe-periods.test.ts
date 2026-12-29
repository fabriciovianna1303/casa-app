import { describe, expect, it } from "vitest";
import { filterByPeriod, periodsLabel, togglePeriod } from "../recipes/periods";
import type { RecipePeriod } from "../types";

const r = (id: string, periods?: RecipePeriod[]) => ({ id, periods: periods as RecipePeriod[] });
const all = [r("a", ["almoco", "jantar"]), r("b", ["especial"]), r("c", []), r("antiga")];
const ids = (f: Parameters<typeof filterByPeriod>[1]) => filterByPeriod(all, f).map((x) => x.id);

describe("períodos das receitas", () => {
  it("filtra, e uma receita aparece em cada período dela", () => {
    expect(ids("todas")).toEqual(["a", "b", "c", "antiga"]);
    expect(ids("almoco")).toEqual(["a"]);
    expect(ids("jantar")).toEqual(["a"]);
    expect(ids("cafe")).toEqual([]);
  });
  it("sem período inclui cópias antigas sem a coluna", () => expect(ids("sem")).toEqual(["c", "antiga"]));
  it("liga e desliga na ordem do dia", () => {
    expect(togglePeriod(["jantar"], "cafe")).toEqual(["cafe", "jantar"]);
    expect(togglePeriod(["cafe", "jantar"], "cafe")).toEqual(["jantar"]);
  });
  it("escreve os nomes", () => {
    expect(periodsLabel(["especial", "almoco"])).toBe("Almoço, Data especial");
    expect(periodsLabel(undefined)).toBe("");
  });
});
