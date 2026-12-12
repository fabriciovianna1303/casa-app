import { describe, expect, it } from "vitest";
import { addMonths, ageText, daysBetween, relativeDays } from "../dates";
import { reminderState, supplies, weightSeries } from "../pets";
import { groupByRoom, totalsByPriority } from "../home";
import type { HomeItem, PetEvent, PetPurchase, Room } from "../types";

describe("datas", () => {
  it("idade, meses e distância em dias", () => {
    expect(ageText("2023-03-10", "2026-05-12")).toBe("3 anos e 2 meses");
    expect(ageText("2026-01-20", "2026-05-12")).toBe("3 meses");
    expect(ageText("2026-05-01", "2026-05-12")).toBe("1 semana");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(relativeDays("2026-05-13", "2026-05-12")).toBe("amanhã");
    expect(relativeDays("2026-05-10", "2026-05-12")).toBe("há 2 dias");
  });
});

const purchase = (o: Partial<PetPurchase>): PetPurchase => ({
  id: Math.random().toString(), household_id: "h", pet_id: "p", category: "racao", item_name: "Ração", quantity: 10, unit: "kg",
  price_paid: 200, store_name: null, purchased_at: "2026-05-01", lasts_days: null, created_at: "2026-05-01T00:00:00Z", ...o,
});

describe("ração acabando", () => {
  it("usa a duração informada", () => {
    const [s] = supplies([purchase({ lasts_days: 30 })], "2026-05-25");
    expect(s).toMatchObject({ runsOut: "2026-05-31", daysLeft: 6, basis: "informado" });
  });
  it("sem duração, usa a média entre compras", () => {
    const [s] = supplies(
      [purchase({ purchased_at: "2026-01-01" }), purchase({ purchased_at: "2026-03-02" }), purchase({ item_name: "ração ", purchased_at: "2026-05-01" })],
      "2026-06-20",
    );
    expect(s.lastsDays).toBe(60);
    expect(s.basis).toBe("media");
    expect(s.runsOut).toBe("2026-06-30");
  });
  it("uma compra sem duração não tem estimativa", () => {
    expect(supplies([purchase({})])[0].runsOut).toBeNull();
  });
});

describe("lembretes e peso", () => {
  it("situação do lembrete", () => {
    expect(reminderState("2026-05-10", 7, "2026-05-12").tone).toBe("late");
    expect(reminderState("2026-05-15", 7, "2026-05-12").tone).toBe("soon");
    expect(reminderState("2026-08-15", 7, "2026-05-12").tone).toBe("ok");
  });
  it("série de peso ordenada", () => {
    const ev = (date: string, kg: number | null) => ({ event_date: date, weight_kg: kg }) as PetEvent;
    expect(weightSeries([ev("2026-03-01", 4.4), ev("2026-01-01", 4), ev("2026-02-01", null)])).toEqual([
      { date: "2026-01-01", kg: 4 },
      { date: "2026-03-01", kg: 4.4 },
    ]);
  });
});

describe("casa por cômodo", () => {
  const rooms: Room[] = [
    { id: "q", household_id: "h", name: "Quarto", icon: null, position: 2 },
    { id: "c", household_id: "h", name: "Cozinha", icon: null, position: 1 },
  ];
  const item = (o: Partial<HomeItem>) => ({ id: Math.random().toString(), name: "x", room_id: "c", priority: "quero", estimated_price: null, status: "a_comprar", ...o }) as HomeItem;
  it("agrupa na ordem dos cômodos, soma o estimado e ordena por prioridade", () => {
    const groups = groupByRoom(
      [
        item({ name: "Panela", estimated_price: 100 }),
        item({ name: "Faca", priority: "precisa", estimated_price: 50 }),
        item({ name: "Abajur", room_id: "q" }),
        item({ name: "Comprado", estimated_price: 999, status: "comprado" }),
        item({ name: "Solto", room_id: null, estimated_price: 10 }),
      ],
      rooms,
    );
    expect(groups.map((g) => g.room?.name ?? "sem")).toEqual(["Cozinha", "Quarto", "sem"]);
    expect(groups[0].items.map((i) => i.name)).toEqual(["Faca", "Panela"]);
    expect(groups[0].total).toBe(150);
    expect(groups[1].missingPrice).toBe(1);
  });
  it("totais por prioridade ignoram comprados", () => {
    const t = totalsByPriority([item({ priority: "precisa", estimated_price: 10 }), item({ priority: "precisa", estimated_price: 5, status: "comprado" })]);
    expect(t[0]).toMatchObject({ id: "precisa", count: 1, total: 10 });
  });
});
