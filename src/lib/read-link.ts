// Regras da leitura do link de produto (rota /api/casa/ler-link), em código puro para testar sem rede.
import { productFromUrl, type ProductPage } from "./product-page";
import { splitProductName } from "./product-name";

/** HTML em texto respeitando o charset (lojas antigas ainda servem ISO-8859-1 / windows-1252). */
export function decodeHtml(body: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(body.subarray(0, 4096));
  const charset = (contentType.match(/charset=["']?([\w-]+)/i)?.[1] ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8").toLowerCase();
  try {
    return new TextDecoder(/^(iso-8859-1|latin1|windows-1252|cp1252)$/.test(charset) ? "windows-1252" : "utf-8").decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

/** Nome da loja vira marca + modelo curto (o app mostra a marca em cima e o modelo embaixo). */
export function shortName(p: ProductPage, url: string): ProductPage {
  let host: string | null = null;
  try {
    host = new URL(url).hostname;
  } catch {}
  const { brand, model } = splitProductName(p.name, p.brand, host);
  return { ...p, name: model, brand };
}

/** Quando a loja não deixa ler: nome pelo link colado, senão pelo link limpo, senão pelo destino do link curto. */
export function productFromLinks(...urls: (string | null | undefined)[]): ProductPage {
  const tries = urls.filter((u): u is string => !!u).map(productFromUrl);
  const named = tries.find((p) => p.name) ?? tries[0] ?? productFromUrl("");
  // A loja certa é a do destino (amzn.to → Amazon), quando o link curto não diz
  const store = tries.map((p) => p.store).find((s) => s && !/^(amzn\.to|a\.co|mercadolivre\.com)$/.test(s)) ?? named.store;
  return { ...named, store };
}

export function blockedMessage(product: ProductPage): string {
  // Sem nome do link, a frase começa em "Digite" (antes saía ". digite")
  return `${product.store ?? "Essa loja"} não deixa o app ler a página. ${product.name ? "O nome veio do link; digite" : "Digite"} o preço e, se quiser, a foto.`;
}

/** Mensagem da leitura que deu certo (undefined = tudo certo, o editor mostra "Lido em …"). */
export function readMessage(p: ProductPage, ctx: { redirectedAway?: boolean } = {}): string | undefined {
  if (!p.isProduct && p.price == null) {
    return ctx.redirectedAway
      ? "A loja mandou para outra página (o produto pode ter saído de linha). Confira o link e preencha à mão."
      : "Esse link não parece ser de um produto (busca, categoria ou outro site). Confira o link ou preencha à mão.";
  }
  if (p.available === false) return "A loja diz que o produto está indisponível; o preço pode estar desatualizado.";
  if (!p.name && p.price == null) return "A página não mostrou nome nem preço. Preencha à mão.";
  if (p.price == null) return "A página não mostrou o preço. Preencha à mão.";
  if (p.priceFrom) return "O preço é \"a partir de\": muda com tamanho, cor ou voltagem. Confira o da opção que você quer.";
  return undefined;
}

/** A loja levou para uma página diferente da colada (produto removido → categoria/início). */
export function redirectedAway(asked: string, landed: string): boolean {
  try {
    const a = new URL(asked);
    const b = new URL(landed);
    const host = (h: string) => h.replace(/^(www|m)\./, "");
    if (host(a.hostname) !== host(b.hostname)) return false; // link curto → loja: normal
    const tail = (p: string) => p.replace(/\/+$/, "").toLowerCase();
    return tail(a.pathname) !== tail(b.pathname) && (b.pathname === "/" || !/\d{4,}|\/p(\/|$)/.test(b.pathname));
  } catch {
    return false;
  }
}

/** Mensagem para quando a página não abriu (status da loja ou erro de rede). */
export function fetchErrorMessage(message: string): string {
  if (/respondeu (404|410)/.test(message)) return "A loja não encontrou esse produto (link antigo ou removido). Preencha à mão; o link fica guardado.";
  return `${message} Preencha nome e preço à mão; o link fica guardado.`;
}
