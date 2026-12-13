// Conferência diária: produto esgotado ou página de captcha não podem trocar o preço do item (nem gerar aviso de baixa falsa).
import { describe, expect, it } from "vitest";
import { readPrice, type Fetcher } from "../check.ts";

const ok = (body: string): Fetcher => async () => new Response(body, { status: 200 });

describe("conferência diária: estoque e bloqueio", () => {
  it("esgotado (Tok&Stok publica o preço antigo no JSON-LD) não devolve preço", async () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"Almofada","offers":{"@type":"Offer","availability":"https://schema.org/OutOfStock","price":"61.11000000000001"}}</script>`;
    expect(await readPrice("https://www.tokstok.com.br/almofada/p", ok(html))).toMatchObject({ price: null, error: "A loja diz que o produto está indisponível." });
  });
  it("em estoque segue normal", async () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"Almofada","offers":{"@type":"Offer","availability":"https://schema.org/InStock","price":"67.90"}}</script>`;
    expect(await readPrice("https://www.tokstok.com.br/almofada/p", ok(html))).toMatchObject({ price: 67.9, error: null });
  });
  it("captcha com status 200 vira erro, não “sem preço”", async () => {
    const html = `<title>Amazon.com.br</title><p>Digite os caracteres que você vê abaixo</p><form action="/errors/validateCaptcha"></form>`;
    expect(await readPrice("https://www.amazon.com.br/dp/B09B8VGCR8", ok(html))).toMatchObject({ price: null, error: "A loja pediu verificação de robô." });
  });
});
