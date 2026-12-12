import { describe, expect, it } from "vitest";
import { greeting, longDate, plural } from "../today";

describe("resumo de hoje", () => {
  it("cumprimenta pelo horário de Brasília", () => {
    expect(greeting(new Date("2026-12-12T12:00:00Z"))).toBe("Bom dia"); // 09h em Brasília
    expect(greeting(new Date("2026-12-12T17:00:00Z"))).toBe("Boa tarde"); // 14h
    expect(greeting(new Date("2026-12-12T23:30:00Z"))).toBe("Boa noite"); // 20h30
    expect(greeting(new Date("2026-12-12T02:00:00Z"))).toBe("Boa noite"); // 23h do dia anterior
  });
  it("escreve a data por extenso e o plural", () => {
    expect(longDate(new Date("2026-12-12T15:00:00Z"))).toBe("sábado, 12 de dezembro");
    expect(plural(1, "item", "itens")).toBe("1 item");
    expect(plural(0, "item", "itens")).toBe("0 itens");
  });
});
