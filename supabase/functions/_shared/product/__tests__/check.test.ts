import { describe, expect, it } from "vitest";
import { priceDrop, publicHttpsUrl, readPrice, type Fetcher } from "../check.ts";

const page = (price: string) =>
  `<html><head><script type="application/ld+json">{"@type":"Product","name":"Geladeira X","offers":{"price":"${price}"}}</script></head></html>`;
const res = (status: number, body = "", headers: Record<string, string> = {}) => new Response(body, { status, headers });

describe("conferência de preço da Casa", () => {
  it("avisa só quando baixa pelo menos R$ 1 e 3%", () => {
    expect(priceDrop(2659.05, 2399)).toEqual({ drop: true, pct: 9.8 });
    expect(priceDrop(10, 9.8)).toMatchObject({ drop: false });
    expect(priceDrop(100, 98)).toMatchObject({ drop: false }); // 2%
    expect(priceDrop(100, 110)).toMatchObject({ drop: false });
    expect(priceDrop(null, 50)).toEqual({ drop: false, pct: null });
  });
  it("aceita só https em sites públicos", () => {
    expect(publicHttpsUrl("https://www.brastemp.com.br/x")?.hostname).toBe("www.brastemp.com.br");
    for (const bad of ["http://loja.com.br/x", "https://127.0.0.1/x", "https://localhost/x", "https://a.internal/x", "https://loja.com.br:8443/x", "lixo"]) expect(publicHttpsUrl(bad), bad).toBeNull();
  });
  it("lê o preço, segue redirecionamento checado e explica falhas", async () => {
    const calls: string[] = [];
    const ok: Fetcher = async (url) => {
      calls.push(url);
      if (url.endsWith("/antigo")) return res(301, "", { location: "/novo" });
      return res(200, page("2.399,00"));
    };
    expect(await readPrice("https://www.brastemp.com.br/antigo", ok)).toMatchObject({ price: 2399, error: null });
    expect(calls).toEqual(["https://www.brastemp.com.br/antigo", "https://www.brastemp.com.br/novo"]);
    const toInternal: Fetcher = async () => res(302, "", { location: "http://169.254.169.254/" });
    expect((await readPrice("https://loja.com.br/x", toInternal)).error).toMatch(/inválido/);
    expect((await readPrice("https://loja.com.br/x", async () => res(503))).error).toMatch(/503/);
    expect((await readPrice("https://loja.com.br/x", async () => res(200, "<html>sem preço</html>"))).error).toMatch(/não mostrou o preço/);
  });
});
