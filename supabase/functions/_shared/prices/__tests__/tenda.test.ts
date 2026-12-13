import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FetchLike } from "../types.ts";
import { parseTendaProduct, parseTendaSitemap, rankTenda, tendaAdapter } from "../tenda.ts";

const fx = (f: string) => readFileSync(join(__dirname, "fixtures", f), "utf8");
const ok = (body: string) => ({ ok: true, status: 200, text: async () => body });

describe("Tenda", () => {
  it("lê o mapa de produtos e acha os parecidos com a busca", () => {
    const entries = parseTendaSitemap(fx("tenda-sitemap.xml"));
    expect(entries.length).toBeGreaterThan(5);
    const r = rankTenda(entries, "arroz parboilizado");
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((e) => e.name.startsWith("arroz parboilizado"))).toBe(true);
    // "doce de leite" não entra numa busca por leite; feijão não entra em arroz
    expect(rankTenda(entries, "leite").some((e) => e.slug.startsWith("doce-de-leite"))).toBe(false);
  });
  it("lê nome, preço, marca e estoque da página do produto", () => {
    expect(parseTendaProduct(fx("tenda-produto.html"), "arroz-tipo-1-select-1kg")).toMatchObject({
      externalId: "arroz-tipo-1-select-1kg",
      name: "Arroz Tipo 1 Select 1Kg",
      brand: "Select",
      price: 4.09,
      available: true,
      url: "https://www.tendaatacado.com.br/produto/arroz-tipo-1-select-1kg",
      pack: { qty: 1000, unit: "g" },
    });
  });
  it("busca: mapa uma vez (fica guardado) e no máximo 4 páginas", async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      if (url.endsWith(".xml")) return ok(fx("tenda-sitemap.xml"));
      return ok(fx("tenda-produto.html").replaceAll("arroz-tipo-1-select-1kg", url.split("/produto/")[1]));
    };
    const a = tendaAdapter(undefined, { pauseMs: 0 });
    const r = await a.search("arroz", "site", fetchFn);
    expect(r.length).toBeGreaterThan(0);
    expect(urls.filter((u) => u.includes("/produto/")).length).toBeLessThanOrEqual(4);
    await a.search("feijão carioca", "site", fetchFn);
    expect(urls.filter((u) => u.endsWith(".xml")).length).toBe(1);
    expect(urls.some((u) => u.includes("/busca"))).toBe(false); // nunca usa a busca proibida no robots.txt
  });
});
