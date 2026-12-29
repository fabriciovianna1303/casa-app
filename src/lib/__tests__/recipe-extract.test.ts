import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { extractRecipe, ExtractionBusy } from "@/lib/recipes/extract";

const DRAFT = { is_recipe: true, servings: null, total_minutes: null, ingredients: [], steps: [], tips: [], tags: [], category: null, uncertain_fields: [] };
const answer = (title: string) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ...DRAFT, title }) }] } }] });
type Reply = { after: number; res: (body: string) => Response };
let replies: Record<string, Reply>;
let calls: { model: string; at: number; aborted: boolean }[];
let start: number;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("GEMINI_API_KEY", "teste");
  calls = [];
  start = Date.now();
  // O relógio falso não controla o AbortSignal.timeout de verdade
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(new Error("tempo esgotado")), ms);
    return c.signal;
  });
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const model = url.match(/models\/([^:]+)/)![1];
    const call = { model, at: Date.now() - start, aborted: false };
    calls.push(call);
    return new Promise<Response>((resolve, reject) => {
      init.signal!.addEventListener("abort", () => { call.aborted = true; reject(new Error("cancelado")); });
      const r = replies[model];
      if (r) setTimeout(() => resolve(r.res(String(init.body))), r.after);
    });
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const MAIN = "gemini-3.8-flash", MID = "gemini-3.6-flash", LITE = "gemini-3.5-flash-lite";
const run = async (input: Partial<Parameters<typeof extractRecipe>[0]> = {}) => {
  const p = extractRecipe({ text: "receita", ...input }).then((d) => ({ title: d?.title, s: (Date.now() - start) / 1000 }), (e) => ({ error: e, s: (Date.now() - start) / 1000 }));
  await vi.runAllTimersAsync();
  return p;
};

describe("espera pelos modelos", () => {
  it("modelo principal rápido: só ele é chamado", async () => {
    replies = { [MAIN]: { after: 3000, res: () => answer("principal") } };
    expect(await run()).toEqual({ title: "principal", s: 3 });
    expect(calls.map((c) => c.model)).toEqual([MAIN]);
  });

  it("principal travado: o leve entra em 6 s e a leitura sai em 11 s, não em 55", async () => {
    replies = { [LITE]: { after: 5000, res: () => answer("leve") } };
    const trace: string[] = [];
    expect(await run({ trace })).toEqual({ title: "leve", s: 11 });
    expect(calls.map((c) => [c.model, c.at])).toEqual([[MAIN, 0], [LITE, 6000]]);
    expect(calls[0].aborted).toBe(true);
    expect(trace).toEqual([`${LITE} 200 5s`]);
  });

  it("principal responde depois do prazo curto, mas antes do leve: vale a dele", async () => {
    replies = { [MAIN]: { after: 8000, res: () => answer("principal") }, [LITE]: { after: 5000, res: () => answer("leve") } };
    expect(await run()).toEqual({ title: "principal", s: 8 });
  });

  it("sem vaga: passa para o próximo na hora", async () => {
    replies = { [MAIN]: { after: 200, res: () => Response.json({}, { status: 503 }) }, [LITE]: { after: 1000, res: () => answer("leve") } };
    expect(await run()).toEqual({ title: "leve", s: 1.2 });
  });

  it("ninguém responde: avisa que está sobrecarregado dentro do prazo", async () => {
    replies = {};
    const r = await run();
    expect("error" in r && r.error).toBeInstanceOf(ExtractionBusy);
    expect(r.s).toBeLessThanOrEqual(40);
    expect(calls.map((c) => c.model)).toEqual([MAIN, LITE, MID]);
  });

  it("vídeo: um modelo por vez, sem chamada em dobro", async () => {
    replies = { [MAIN]: { after: 40_000, res: () => answer("vídeo") } };
    expect(await run({ video: { fileUri: "https://www.youtube.com/watch?v=E_oUjyNJCAc" } })).toEqual({ title: "vídeo", s: 40 });
    expect(calls).toHaveLength(1);
  });

  it("modelo que não aceita o ajuste de raciocínio: repete sem ele", async () => {
    replies = { [MAIN]: { after: 100, res: (b) => (b.includes("thinkingLevel") ? Response.json({ error: { message: "Thinking level is not supported" } }, { status: 400 }) : answer("padrão")) } };
    expect(await run()).toEqual({ title: "padrão", s: 0.2 });
  });

  it("pedido recusado por outro motivo: não insiste", async () => {
    replies = { [MAIN]: { after: 100, res: () => Response.json({ error: { message: "vídeo privado" } }, { status: 400 }) } };
    const r = await run();
    expect("error" in r && String(r.error)).toContain("vídeo privado");
    expect(calls).toHaveLength(1);
  });
});
