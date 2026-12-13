// Regras da rota /api/casa/ler-link (mensagens, link curto, charset, redirecionamento para fora do produto).
import { describe, expect, it } from "vitest";
import { blockedMessage, decodeHtml, fetchErrorMessage, productFromLinks, readMessage, redirectedAway, shortName } from "../read-link";
import type { ProductPage } from "../product-page";

const base: ProductPage = { name: "Geladeira Frost Free", price: 3084.44, imageUrl: null, brand: "Brastemp", store: "Fast Shop", isProduct: true };

describe("mensagens da leitura", () => {
  it("tudo certo: sem mensagem (o editor mostra “Lido em …”)", () => {
    expect(readMessage(base)).toBeUndefined();
  });
  it("esgotado avisa que o preço pode ser antigo", () => {
    expect(readMessage({ ...base, available: false })).toMatch(/indisponível/);
  });
  it('"a partir de"', () => {
    expect(readMessage({ ...base, priceFrom: true })).toMatch(/a partir de/);
  });
  it("busca, categoria ou YouTube: não parece produto", () => {
    expect(readMessage({ ...base, isProduct: undefined, price: null, name: "Soquetes Torx" })).toMatch(/não parece ser de um produto/);
  });
  it("produto que saiu de linha e redirecionou para a categoria (Mobly)", () => {
    expect(readMessage({ ...base, isProduct: undefined, price: null }, { redirectedAway: true })).toMatch(/mandou para outra página/);
  });
  it("produto sem preço", () => {
    expect(readMessage({ ...base, price: null })).toBe("A página não mostrou o preço. Preencha à mão.");
  });
  it("404 explica que o produto sumiu, sem número técnico", () => {
    expect(fetchErrorMessage("A loja respondeu 404.")).toMatch(/não encontrou esse produto/);
    expect(fetchErrorMessage("A loja demorou demais para responder.")).toBe("A loja demorou demais para responder. Preencha nome e preço à mão; o link fica guardado.");
  });
});

describe("loja que bloqueia", () => {
  it("link curto da Amazon: nome e loja saem do destino do redirecionamento", () => {
    const p = shortName(productFromLinks("https://amzn.to/3O9z2od", "https://amzn.to/3O9z2od", "https://www.amazon.com.br/Fritadeira-%C3%93leo-Arno-Airfry-Ultra/dp/B093WZK8B1?tag=x"), "https://amzn.to/3O9z2od");
    expect(p).toMatchObject({ store: "Amazon", brand: "Arno" });
    expect(p.name).toContain("Fritadeira");
    expect(blockedMessage(p)).toBe("Amazon não deixa o app ler a página. O nome veio do link; digite o preço e, se quiser, a foto.");
  });
  it("sem nome no link, a frase começa com maiúscula", () => {
    expect(blockedMessage(productFromLinks("https://www.magazineluiza.com.br/busca/air+fryer/"))).toBe("Magazine Luiza não deixa o app ler a página. Digite o preço e, se quiser, a foto.");
  });
  it("mantém a mensagem que o e2e espera", () => {
    const p = productFromLinks("https://loja.teste/aspirador-robo-xiaomi-s10/p/123/?utm_source=google");
    expect(blockedMessage(p)).toBe("loja.teste não deixa o app ler a página. O nome veio do link; digite o preço e, se quiser, a foto.");
  });
});

describe("redirecionamento", () => {
  it("produto → categoria conta como “saiu de linha”", () => {
    expect(redirectedAway("https://www.mobly.com.br/conjunto-mesa-nick-1052089.html", "https://www.mobly.com.br/moveis/moveis-escritorio?")).toBe(true);
  });
  it("produto → mesmo produto com slug completo não conta", () => {
    expect(redirectedAway("https://www.madeiramadeira.com.br/-825176.html", "https://www.madeiramadeira.com.br/rack-industrial-branco-825176.html")).toBe(false);
    expect(redirectedAway("https://www.carrefour.com.br/sofa-vg-mp922686127/p", "https://www.carrefour.com.br/produto/sofa-vg-315558765")).toBe(false);
  });
  it("link curto → loja não conta", () => {
    expect(redirectedAway("https://amzn.to/3O9z2od", "https://www.amazon.com.br/dp/B093WZK8B1")).toBe(false);
  });
});

describe("charset", () => {
  it("ISO-8859-1 não vira “Ã§”", () => {
    const latin1 = new Uint8Array([...new TextEncoder().encode("<title>Cadeira de caf"), 0xe9, ...new TextEncoder().encode("</title>")]);
    expect(decodeHtml(latin1, "text/html; charset=ISO-8859-1")).toBe("<title>Cadeira de café</title>");
    expect(decodeHtml(latin1, "text/html")).not.toBe("<title>Cadeira de café</title>"); // sem charset declarado: utf-8
  });
  it("charset pela metatag", () => {
    const body = new Uint8Array([...new TextEncoder().encode('<meta charset="windows-1252"><b>'), 0xe7, 0xe3, ...new TextEncoder().encode("</b>")]);
    expect(decodeHtml(body, "text/html")).toContain("çã");
  });
});
