// Casos achados na auditoria de links reais (dez/2026). Fixtures: trechos reduzidos das páginas, sem dados pessoais.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanProductUrl, looksBlocked, parseProductPage, productFromUrl } from "../product-page";
import { decodeEntities } from "../../../supabase/functions/_shared/product/html";
import { sniffImage } from "../image-type";

const fx = (name: string) => readFileSync(join(__dirname, "fixtures", "links", name), "utf8");

describe("preço", () => {
  it('"1.299" sem vírgula é milhar (como o parseDecimal do formulário), não 1,299', () => {
    const html = `<meta property="og:type" content="product"><meta property="product:price:amount" content="1.299">`;
    expect(parseProductPage(html, "https://loja.com.br/p").price).toBe(1299);
  });
  it.each([
    ["1.299,90", 1299.9],
    ["1299.9", 1299.9],
    ["1,299.90", 1299.9],
    ["R$ 2.402,10", 2402.1],
    ["1.299.000", 1299000],
    ["0", null],
  ])("meta %s → %s", (raw, want) => {
    expect(parseProductPage(`<meta property="product:price:amount" content="${raw}">`, "https://loja.com.br/p").price).toBe(want);
  });
  it("float do JSON (61.11000000000001) vira 61.11", () => {
    expect(parseProductPage(fx("tokstok-esgotado.html"), "https://www.tokstok.com.br/almofada/p").price).toBe(61.11);
  });
});

describe("Tok&Stok: esgotado e marca com &amp;", () => {
  const p = parseProductPage(fx("tokstok-esgotado.html"), "https://www.tokstok.com.br/almofada-38-cm-mostarda-multicor-bicharada/p");
  it("decodifica a marca e o nome da loja", () => {
    expect(p.brand).toBe("TOK&STOK");
    expect(p.store).toBe("Tok&Stok");
  });
  it("avisa que está indisponível (a página não mostra preço; o do JSON-LD é antigo)", () => {
    expect(p.available).toBe(false);
  });
});

describe("Decathlon: produto com variações (ProductGroup)", () => {
  const p = parseProductPage(fx("decathlon-variacoes.html"), "https://www.decathlon.com.br/calca-2145648052/p");
  it("acha o preço nas variações, ignorando a esgotada com preço 0", () => {
    expect(p).toMatchObject({ name: "Calça Feminina Under Armour Unstoppable Airvent Parachute", price: 389.99, brand: "UNDER ARMOUR", available: true, isProduct: true });
    expect(p.imageUrl).toMatch(/^https:\/\/decathlonstore\.vtexassets\.com\//);
  });
  it('variações com preços diferentes: menor preço e marca "a partir de"', () => {
    const html = `<script type="application/ld+json">{"@type":"ProductGroup","name":"Ventilador","hasVariant":[
      {"@type":"Product","name":"Ventilador 127V","offers":{"@type":"Offer","price":"199.90","availability":"https://schema.org/InStock"}},
      {"@type":"Product","name":"Ventilador 220V","offers":{"@type":"Offer","price":"219.90","availability":"https://schema.org/InStock"}}]}</script>`;
    expect(parseProductPage(html, "https://loja.com.br/p")).toMatchObject({ price: 199.9, priceFrom: true });
  });
});

describe("Havan (Magento): sem JSON-LD de produto", () => {
  const p = parseProductPage(fx("havan-esgotado.html"), "https://www.havan.com.br/panela-de-arroz-philco-ph10v-com-visor-glass-inox/p");
  it("lê nome com entidades &#x20; e foto pelas metatags", () => {
    expect(p.name).toBe("Panela de Arroz Philco PH10V com Visor Glass Inox");
    expect(p.imageUrl).toMatch(/^https:\/\/www\.havan\.com\.br\/media\//);
  });
  it('preço "0" na metatag = esgotado, sem preço', () => {
    expect(p).toMatchObject({ price: null, available: false, isProduct: true });
  });
});

describe("marca de mentira do marketplace", () => {
  it('"Não Disponível" / "Não Informado" não viram marca', () => {
    expect(parseProductPage(fx("americanas-sem-marca.html"), "https://www.americanas.com.br/mesa/p").brand).toBeNull();
    const carrefour = `<script type="application/ld+json">{"@type":"Product","name":"Sofá de Ar","brand":{"@type":"Brand","name":"Não Informado"},"offers":{"@type":"Offer","price":94.49}}</script>`;
    expect(parseProductPage(carrefour, "https://www.carrefour.com.br/produto/x").brand).toBeNull();
  });
});

describe("JSON-LD inválido e ImageObject", () => {
  const p = parseProductPage(fx("vtex-json-com-quebra.html"), "https://www.loja.com.br/tigela/p");
  it("lê mesmo com quebra de linha crua dentro do texto", () => {
    expect(p).toMatchObject({ name: "Tigela Ramequin 100 Ml Branco", brand: "Oxford", price: 1299 });
  });
  it("usa a url do ImageObject, não o name", () => {
    expect(p.imageUrl).toBe("https://cdn.loja.com.br/tigela.jpg");
  });
  it('aceita @type "https://schema.org/Product"', () => {
    const html = `<script type="application/ld+json">{"@type":"https://schema.org/Product","name":"Cadeira","offers":{"price":"350"}}</script>`;
    expect(parseProductPage(html, "https://loja.com.br/p")).toMatchObject({ name: "Cadeira", price: 350, isProduct: true });
  });
  it("entidade numérica inválida não derruba a leitura", () => {
    expect(() => decodeEntities("a &#99999999; b &#x110000; c")).not.toThrow();
  });
});

describe("páginas que não são produto", () => {
  it("vídeo do YouTube não é produto", () => {
    const p = parseProductPage(fx("youtube-video.html"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(p.isProduct).toBeFalsy();
    expect(p.price).toBeNull();
  });
  it("Shopee (página montada no navegador) não tem nome; o nome sai do link", () => {
    const url = "https://shopee.com.br/LANTERNA-TRASEIRA-VOYAGE-G6-CRISTAL-LADO-DIREITO-i.390168708.14636082506";
    expect(parseProductPage(fx("shopee-spa.html"), url).name).toBeNull();
    expect(productFromUrl(url)).toMatchObject({ name: "Lanterna Traseira Voyage G6 Cristal Lado Direito", store: "Shopee" });
  });
});

describe("bloqueio com status 200", () => {
  it("captcha da Amazon", () => {
    expect(looksBlocked(fx("amazon-captcha.html"), "https://www.amazon.com.br/dp/B09B8VGCR8")).toBe(true);
  });
  it("verificação do Mercado Livre e login pelo endereço final", () => {
    expect(looksBlocked("<html></html>", "https://www.mercadolivre.com.br/gz/account-verification?go=x")).toBe(true);
    expect(looksBlocked("<html></html>", "https://shopee.com.br/buyer/login?next=x")).toBe(true);
  });
  it("página de produto normal com script de reCAPTCHA não é bloqueio", () => {
    const html = fx("tokstok-esgotado.html") + '<script src="https://www.google.com/recaptcha/api.js"></script>' + " ".repeat(70_000);
    expect(looksBlocked(html, "https://www.tokstok.com.br/almofada/p")).toBe(false);
    expect(looksBlocked("<title>Kit Login Rápido</title>", "https://loja.com.br/login-kit-rapido/p")).toBe(false);
  });
});

describe("link", () => {
  it("http vira https (antes dava “Use um link https de loja.”)", () => {
    expect(cleanProductUrl("http://www.tokstok.com.br/almofada/p?utm_source=x")).toBe("https://www.tokstok.com.br/almofada/p");
  });
  it("tira rastreio do Mercado Livre e de redes sociais", () => {
    expect(cleanProductUrl("https://produto.mercadolivre.com.br/MLB-123-x-_JM?matt_tool=1&matt_word=a&tracking_id=b&fbclid=c")).toBe("https://produto.mercadolivre.com.br/MLB-123-x-_JM");
  });
  it("Amazon: destino do amzn.to sem tag de afiliado", () => {
    expect(
      cleanProductUrl("https://www.amazon.com.br/Fritadeira-%C3%93leo-Arno-Airfry-Ultra/dp/B093WZK8B1?th=1&linkCode=sl1&tag=loja-20&linkId=5da3&language=pt_BR&ref_=as_li_ss_tl"),
    ).toBe("https://www.amazon.com.br/dp/B093WZK8B1");
  });
});

describe("nome pelo link (loja que bloqueia)", () => {
  it("Leroy Merlin: tira o código _1566974297", () => {
    expect(productFromUrl("https://www.leroymerlin.com.br/luminaria-pendente-pluma-lustre-cristal_1566974297").name).toBe("Luminaria Pendente Pluma Lustre Cristal");
  });
  it("Mobly/MadeiraMadeira: tira o código -1052089.html", () => {
    expect(productFromUrl("https://www.mobly.com.br/conjunto-mesa-em-l-e-estante-nick-natura-preto-1052089.html").name).toBe("Conjunto Mesa em L e Estante Nick Natura Preto");
  });
  it("Amazon: nome do slug antes do /dp/", () => {
    expect(productFromUrl("https://www.amazon.com.br/Fritadeira-%C3%93leo-Arno-Airfry-Ultra/dp/B093WZK8B1").name).toBe("Fritadeira Óleo Arno Airfry Ultra");
  });
  it("amzn.to é Amazon", () => {
    expect(productFromUrl("https://amzn.to/3O9z2od").store).toBe("Amazon");
  });
  it("%E9 solto (latin-1) não derruba", () => {
    expect(() => productFromUrl("https://loja.com.br/cadeira-de-caf%E9-preta/p")).not.toThrow();
  });
});

describe("foto", () => {
  it("reconhece JPEG/PNG/WEBP pelos bytes (CDN que manda application/octet-stream)", () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(new TextEncoder().encode("<html>"))).toBeNull();
  });
});
