import { describe, expect, it } from "vitest";
import { cleanProductUrl, parseProductPage } from "../product-page";

// Trecho no formato da página de produto da Amazon (sem JSON-LD nem preço em metatag)
const html = `<html><head><title>Amazon.com.br : Tapete Coletor de Areia</title></head><body>
<span id="productTitle" class="a-size-large">   Tapete Coletor de Areia para Gatos, Cinza   </span>
<a id="bylineInfo" href="/stores/x">Marca: Catareia</a>
<div id="corePriceDisplay_desktop_feature_div"><span class="a-price priceToPay apex-pricetopay-value" data-a-size="xl"><span class="a-offscreen">R$47,40</span></span></div>
<div id="similar"><span class="a-offscreen">R$ 9,90</span></div>
<img alt="Tapete" id="landingImage" src="https://m.media-amazon.com/images/I/71J._AC_SY300_.jpg" data-old-hires="https://m.media-amazon.com/images/I/71J._AC_SL1500_.jpg" data-a-dynamic-image="{&quot;https://m.media-amazon.com/images/I/71J._AC_SX425_.jpg&quot;:[425,425]}">
</body></html>`;

describe("link da Amazon", () => {
  it("lê nome, preço a pagar, foto grande e marca", () => {
    expect(parseProductPage(html, "https://www.amazon.com.br/dp/B0H12CWM4F")).toEqual({
      name: "Tapete Coletor de Areia para Gatos, Cinza",
      price: 47.4,
      imageUrl: "https://m.media-amazon.com/images/I/71J._AC_SL1500_.jpg",
      brand: "Catareia",
      store: "Amazon",
      isProduct: true,
    });
  });
  it("encurta o link para /dp/CÓDIGO e mantém os outros links", () => {
    expect(cleanProductUrl("https://www.amazon.com.br/Tapete-Coletor-Areia-Catareia-Chefe/dp/B0H12CWM4F/ref=sr_1_3?crid=X&keywords=tapete&sr=8-3")).toBe("https://www.amazon.com.br/dp/B0H12CWM4F");
    expect(cleanProductUrl("https://www.amazon.com.br/gp/product/b0h12cwm4f?psc=1")).toBe("https://www.amazon.com.br/dp/B0H12CWM4F");
    expect(cleanProductUrl("https://www.tokstok.com.br/mesa/p?utm_source=x")).toBe("https://www.tokstok.com.br/mesa/p");
  });
});
