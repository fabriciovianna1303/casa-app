import { describe, expect, it } from "vitest";
import { parseProductPage } from "../product-page";

describe("leitura do link do produto", () => {
  it("usa o JSON-LD de Product", () => {
    const html = `<html><head><meta property="og:site_name" content="Loja Exemplo"><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":"Product","name":"Luminária de Piso Arco","image":["/img/lum.jpg"],"brand":{"@type":"Brand","name":"Tok"},"offers":{"@type":"Offer","price":"349.90","priceCurrency":"BRL"}}]}</script></head></html>`;
    expect(parseProductPage(html, "https://www.exemplo.com.br/p/lum")).toEqual({
      name: "Luminária de Piso Arco",
      price: 349.9,
      imageUrl: "https://www.exemplo.com.br/img/lum.jpg",
      brand: "Tok",
      store: "Loja Exemplo",
    });
  });
  it("cai nas metatags e entende preço brasileiro", () => {
    const html = `<title>Tapete 2x1,5 m | Casa &amp; Cia</title><meta property="og:image" content="https://cdn.x.com/t.jpg"><meta property="product:price:amount" content="1.299,90">`;
    expect(parseProductPage(html, "https://casaecia.com.br/tapete")).toMatchObject({ name: "Tapete 2x1,5 m | Casa & Cia", price: 1299.9, imageUrl: "https://cdn.x.com/t.jpg", store: "casaecia.com.br" });
  });
  it("sem preço na página, devolve null", () => {
    expect(parseProductPage("<title>Algo</title>", "https://a.com/x").price).toBeNull();
  });
});
