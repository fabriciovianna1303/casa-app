import { describe, expect, it } from "vitest";
import { buildDay, dueLabel, fixWho, parseRepeat, parseWho, repeatLabel, timeSP, weekShare, whoOptions, whoValue, type Completion, type Task } from "../tasks";

const TODAY = "2026-12-29"; // terça
const task = (id: string, x: Partial<Task> = {}): Task => ({
  id, household_id: "h", name: id, room_id: null, routine_id: null, due_on: TODAY, start_time: null, minutes: null,
  repeat_every: null, repeat_unit: null, turn_user: null, rotates: false, done_at: null, ...x,
});
const done = (task_id: string, done_on = TODAY, done_by = "a"): Completion => ({ id: `c-${task_id}`, task_id, done_by, done_on, created_at: "" });
const people = [{ id: "a", name: "Ana" }, { id: "b", name: "Bia" }];

describe("tarefas", () => {
  it("monta o dia: períodos, atrasadas, feitas hoje e o que não tem hora", () => {
    const routines = [{ id: "r", household_id: "h", name: "Rotina da noite", start_time: "21:00:00" }];
    const day = buildDay(
      [
        task("cozinha", { start_time: "18:00:00" }),
        task("roupa", { start_time: "08:00:00", due_on: "2026-12-30", repeat_every: 1, repeat_unit: "day" }),
        task("atrasada", { due_on: "2026-12-27" }),
        task("futura", { due_on: "2027-01-02" }),
        task("lixo", { routine_id: "r", start_time: "09:00:00" }),
        task("louça", { routine_id: "r" }),
        task("órfã", { routine_id: "apagada", start_time: "13:00:00" }),
      ],
      routines,
      [done("roupa"), done("lixo", "2026-12-28")],
      [{ id: "m", meal: "jantar", title: "Risoto", recipe_id: "x" }],
      TODAY,
    );
    expect(day.periods.manha.map((e) => e.kind === "task" && [e.item.task.id, !!e.item.completion])).toEqual([["roupa", true]]);
    expect(day.periods.tarde).toHaveLength(1);
    expect(day.periods.noite.map((e) => e.kind)).toEqual(["task", "meal", "routine"]);
    expect(day.untimed).toHaveLength(1);
    expect(day.left).toBe(5);
    expect(day.next?.task.id).toBe("órfã");
  });
  it("diz quando vence", () => {
    expect(["2026-12-27", "2026-12-28", TODAY, "2026-12-30", "2027-01-01", "2027-01-05"].map((d) => dueLabel(d, TODAY)))
      .toEqual(["2 dias atrasada", "1 dia atrasada", "Hoje", "Amanhã", "Sexta", "05/01"]);
  });
  it("lê e escreve repetição e rodízio", () => {
    expect(repeatLabel(parseRepeat("2 week"))).toBe("A cada 15 dias");
    expect(parseRepeat("")).toEqual({ repeat_every: null, repeat_unit: null });
    expect(parseWho("r:a")).toEqual({ turn_user: "a", rotates: true });
    expect(parseWho("")).toEqual({ turn_user: null, rotates: false });
    expect(whoValue(parseWho("f:b"))).toBe("f:b");
    expect(fixWho("r:a", "")).toBe("f:a");
    expect(whoOptions(people, true)).toHaveLength(5);
    expect(whoOptions(people, false).map((o) => o.label)).toEqual(["Quem puder", "Ana", "Bia"]);
    expect(whoOptions([people[0]], true).map((o) => o.label)).toEqual(["Quem puder", "Sempre Ana"]);
  });
  it("conta quem fez e usa o relógio de Brasília", () => {
    expect(weekShare([done("x"), done("y"), done("z", TODAY, "b")], people).map((p) => p.n)).toEqual([2, 1]);
    expect(timeSP(new Date("2026-12-29T03:05:00Z"))).toBe("00:05");
  });
});
