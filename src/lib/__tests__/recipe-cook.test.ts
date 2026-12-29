import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearCook, readCook, writeCook } from "../recipes/cook-session";
import { toGrams } from "../recipes/grams";
import { stepIngredients } from "../recipes/step-ingredients";
import { addMinute, clockText, isRinging, startTimer, stepTimes, timeLeft, timeText, togglePause } from "../recipes/timers";

describe("tempos do passo", () => {
  const min = (step: string) => stepTimes(step).map((t) => (t.upTo ? [t.seconds / 60, t.upTo / 60] : t.seconds / 60));
  it.each<[string, unknown[]]>([
    ["Asse a 180 °C por 40 minutos.", [40]],
    ["Asse por 35-40 min", [[35, 40]]],
    ["Cozinhe de 10 a 15 minutos", [[10, 15]]],
    ["Deixe 1 hora e 30 minutos", [90]],
    ["Deixe descansar 1h30", [90]],
    ["Asse 1h30min.", [90]],
    ["Leve à geladeira por 1 hora e meia", [90]],
    ["Asse de 1 hora a 1 hora e meia", [[60, 90]]],
    ["Asse de 50 minutos a 1 hora", [[50, 60]]],
    ["Espere meia hora", [30]],
    ["Espere 1/2 hora", [30]],
    ["Espere 1 e 1/2 hora", [90]],
    ["Espere 2,5 horas", [150]],
    ["Bata por três minutos", [3]],
    ["Bata por vinte e cinco minutos", [25]],
    ["Bata por 1 minuto e meio", [1.5]],
    ["Micro-ondas por 30 segundos", [0.5]],
    ["Refogue 5 minutos, junte o caldo e cozinhe mais 20 minutos", [5, 20]],
    ["Doure 3 minutos de um lado e 3 minutos do outro", [3]],
    ["Cozinhe por 30 minutos, mexendo a cada 5 minutos", [30]],
    ["Nos últimos 5 minutos, junte o queijo", []],
    ["Tire da geladeira 30 minutos antes", []],
    ["Use 2 ovos e 180 ml de leite", []],
    ["Corte em 4 a 6 pedaços", []],
    ["Espere 2 horas e 3 ovos depois misture", [120]],
    ["Deixe por 3 dias", []],
  ])("%s", (step, expected) => expect(min(step)).toEqual(expected));

  it("escreve o tempo", () => {
    expect([timeText(2400), timeText(5400), timeText(90)]).toEqual(["40 min", "1 h 30 min", "1 min 30 s"]);
    expect([clockText(245_000), clockText(4_800_000), clockText(-5)]).toEqual(["4:05", "1:20:00", "0:00"]);
  });

  it("conta pela hora de término, pausa e soma minuto", () => {
    const t = startTimer("a", 0, { seconds: 60, upTo: null }, 1000);
    expect(timeLeft(t, 31_000)).toBe(30_000);
    const paused = togglePause(t, 31_000);
    expect(timeLeft(paused, 999_000)).toBe(30_000);
    expect(isRinging(paused, 999_000)).toBe(false);
    expect(togglePause(paused, 100_000).endsAt).toBe(130_000);
    expect(isRinging(t, 61_000)).toBe(true);
    expect(addMinute(t, 500_000).endsAt).toBe(560_000);
    expect(addMinute(t, 1000).endsAt).toBe(121_000);
    expect(addMinute(paused, 1000).left).toBe(90_000);
  });
});

describe("ingredientes do passo", () => {
  const names = (step: string, items: string[]) => stepIngredients([step], items)[0].map((x) => items[x.index]);
  const bolo = ["cenouras médias", "óleo", "açúcar", "ovos", "farinha de trigo", "fermento em pó"];
  it("acha pelo nome, no plural e pelo começo do nome", () => {
    expect(names("Bata as cenouras, o óleo, o açúcar e os ovos.", bolo)).toEqual(["cenouras médias", "óleo", "açúcar", "ovos"]);
    expect(names("Misture a farinha e o fermento.", bolo)).toEqual(["farinha de trigo", "fermento em pó"]);
    expect(names("Asse por 40 minutos.", bolo)).toEqual([]);
    expect(names("Bata as claras em neve", bolo)).toEqual(["ovos"]);
  });
  it("não confunde nomes compostos", () => {
    const items = ["leite", "leite condensado", "creme de leite"];
    expect(names("Junte o leite condensado", items)).toEqual(["leite condensado"]);
    expect(names("Junte o creme de leite", items)).toEqual(["creme de leite"]);
    expect(names("Junte o leite", items)).toEqual(["leite"]);
    expect(names("Junte o leite de coco", ["leite"])).toEqual([]);
    expect(names("Mexa até virar um creme", ["creme de leite"])).toEqual([]);
    expect(names("Despeje a massa na forma", ["massa de tomate"])).toEqual([]);
    expect(names("Pique o tomate", ["tomate", "extrato de tomate"])).toEqual(["tomate"]);
  });
  it("separa farinhas e, na dúvida, mostra as duas", () => {
    const items = ["farinha de trigo", "farinha de rosca"];
    expect(names("Passe na farinha de rosca", items)).toEqual(["farinha de rosca"]);
    expect(names("Passe na farinha", items)).toEqual(items);
  });
  it("lida com dois num item, embalagem no nome e outra grafia", () => {
    expect(names("Tempere com pimenta", ["sal e pimenta-do-reino (a gosto)"])).toHaveLength(1);
    expect(names("Doure o alho", ["dentes de alho", "peito de frango"])).toEqual(["dentes de alho"]);
    expect(names("Junte o frango", ["dentes de alho", "peito de frango"])).toEqual(["peito de frango"]);
    expect(names("Cubra com muçarela", ["queijo mussarela"])).toHaveLength(1);
    expect(names("Dissolva a maisena", ["amido de milho"])).toHaveLength(1);
  });
  it("avisa em que outros passos o ingrediente volta", () => {
    expect(stepIngredients(["Junte metade do açúcar", "Asse", "Polvilhe o açúcar"], ["açúcar"])).toEqual([[{ index: 0, also: [2], repeated: false }], [], [{ index: 0, also: [0], repeated: false }]]);
  });
  it("marca o ingrediente que está em duas linhas da receita", () => {
    const items = ["óleo", "cebola", "ovos", "óleo", "leite", "leite condensado"];
    const [refogar, bater] = stepIngredients(["Refogue os demais ingredientes", "Bata o leite, o óleo e os ovos"], items);
    expect(refogar.map((x) => [x.index, x.repeated])).toEqual([[0, true], [1, false], [3, true], [5, false]]);
    expect(bater.map((x) => [x.index, x.repeated])).toEqual([[0, true], [2, false], [3, true], [4, false]]);
  });
  it("todos e os demais ingredientes", () => {
    expect(names("Bata todos os ingredientes", bolo)).toEqual(bolo);
    expect(names("Misture todos os ingredientes secos", bolo)).toEqual([]);
    expect(stepIngredients(["Bata os ovos", "Junte os demais ingredientes", "Asse com o óleo"], ["ovos", "sal", "óleo"])[1].map((x) => x.index)).toEqual([1]);
  });
});

describe("medida caseira em gramas", () => {
  it.each<[number, string, string, number]>([
    [2, "xícara", "farinha de trigo", 240],
    [2, "xícaras (chá)", "Farinha de trigo", 240],
    [1, "colher de sopa", "maisena", 7.1875],
    [1, "colheres de sopa", "manteiga sem sal", 14.375],
    [1, "colher de chá", "sal", 6],
    [0.5, "xícara de chá", "óleo", 110],
    [1, "colher (sopa)", "fermento químico em pó", 12],
    [1, "xícara", "leite morno", 245],
  ])("%s %s de %s", (q, u, item, g) => expect(toGrams(q, u, item)).toBeCloseTo(g, 3));
  it("sem peso conhecido, não converte", () => {
    for (const [u, item, note] of [
      ["xícara", "farinha", null], ["xícara", "fubá", null], ["xícara", "açúcar mascavo", null], ["xícara", "cebola picada", null], ["xícara", "sal grosso", null],
      ["xícara", "manteiga com ervas", null], ["colher", "açúcar", null], ["xícara de café", "açúcar", null], ["copo", "leite", null], ["g", "açúcar", null], [null, "ovos", null],
      ["colher de sopa cheia", "açúcar", null], ["xícara", "farinha de trigo", "bem cheia"], ["xícara", "farinha de trigo peneirada", null],
    ] as const) expect(toGrams(1, u, item, note), `${u} ${item}`).toBeNull();
    expect(toGrams(null, "xícara", "açúcar")).toBeNull();
  });
});

describe("onde parou", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
  });
  it("guarda, ajusta ao número de passos, vence e apaga", () => {
    writeCook("r", { step: 5, servings: 8, timers: [] });
    expect(readCook("r", 3)).toMatchObject({ step: 2, servings: 8 });
    expect(readCook("outra", 3)).toBeNull();
    expect(readCook("r", 3, Date.now() + 13 * 3600_000)).toBeNull();
    writeCook("r", { step: 1, servings: null, timers: [startTimer("a", 1, { seconds: 20 * 3600, upTo: null }, Date.now())] });
    expect(readCook("r", 3, Date.now() + 21 * 3600_000)?.step).toBe(1);
    clearCook("r");
    expect(readCook("r", 3)).toBeNull();
  });
});
