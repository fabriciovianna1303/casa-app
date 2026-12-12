// Tauste (Magento 2). Loja por código no caminho da URL: tauste.com.br/sorocaba1/...
// Busca: /{loja}/catalogsearch/result/?q=  (HTML). Preço: página do produto (price-box).
import { parsePack } from "./units.ts";
import { AdapterError, USER_AGENT, type Candidate, type FetchLike, type PriceResult, type ProductRef, type StoreAdapter } from "./types.ts";

export const TAUSTE_LOCATIONS = ["sorocaba1", "sorocaba2", "sorocaba3", "campinas1", "jundiai", "bauru", "marilia", "saojosedoscampos", "taubate"];

const ACCENT = { acute: "\u0301", tilde: "\u0303", cedil: "\u0327", circ: "\u0302", grave: "\u0300", uml: "\u0308" };

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-zA-Z])(acute|tilde|cedil|circ|grave|uml);/g, (_, l, k) => (l + ACCENT[k as keyof typeof ACCENT]).normalize("NFC"))
    .replace(/\s+/g, " ")
    .trim();

const stripTags = (s: string) => decode(s.replace(/<[^>]*>/g, " "));

function priceOf(html: string, type: "finalPrice" | "oldPrice"): number | null {
  const re = new RegExp(`data-price-amount="([0-9.]+)"[^>]*data-price-type="${type}"|data-price-type="${type}"[^>]*data-price-amount="([0-9.]+)"`);
  const m = html.match(re);
  const v = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
}

function checkLocation(location: string) {
  if (!/^[a-z0-9]+$/.test(location)) throw new AdapterError("Unidade do Tauste inválida");
}

export function parseTausteSearch(html: string, base: string): Candidate[] {
  const parts = html.split(/<li class="item product product-item"/).slice(1);
  const out: Candidate[] = [];
  for (const raw of parts) {
    const part = raw.split(/<\/li>\s*<li class="item product product-item"/)[0];
    const id = part.match(/data-product-id="(\d+)"/)?.[1];
    const nameBlock = part.match(/product-item-name">\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!id || !nameBlock) continue;
    const brand = part.match(/product-item-brand">\s*<a[^>]*>([\s\S]*?)<\/a>/)?.[1];
    const img = part.match(/<img[^>]*class="product-image-photo"[^>]*src="([^"]+)"/)?.[1] ?? part.match(/<img[^>]*src="([^"]+)"[^>]*class="product-image-photo"/)?.[1];
    const name = stripTags(nameBlock[2]);
    const price = priceOf(part, "finalPrice");
    const listPrice = priceOf(part, "oldPrice") ?? price;
    out.push({
      externalId: id,
      name,
      brand: brand ? stripTags(brand) : null,
      url: safeUrl(nameBlock[1], base),
      imageUrl: img ? safeUrl(img, base) : null,
      price,
      listPrice,
      onSale: price != null && listPrice != null && listPrice > price,
      available: price != null && !/out-of-stock|unavailable/.test(part),
      pack: parsePack(name),
    });
  }
  return out;
}

export function parseTausteProduct(html: string, externalId: string): PriceResult {
  const start = html.indexOf(`data-price-box="product-id-${externalId}"`);
  if (start < 0) {
    if (/404|Página não encontrada/i.test(html.slice(0, 3000))) throw new AdapterError("Produto não encontrado no Tauste", 404);
    throw new AdapterError("Página do produto mudou (sem preço)");
  }
  const box = html.slice(start, start + 3000);
  const price = priceOf(box, "finalPrice");
  const listPrice = priceOf(box, "oldPrice") ?? price;
  const tail = html.slice(start, start + 6000);
  const unavailable = /class="stock unavailable"|Fora de estoque|Indispon[ií]vel/i.test(tail);
  return {
    price,
    listPrice,
    onSale: price != null && listPrice != null && listPrice > price,
    available: price != null && !unavailable,
  };
}

function safeUrl(href: string, base: string): string | null {
  try {
    const u = new URL(decode(href), base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString().replace(/^http:/, "https:") : null;
  } catch {
    return null;
  }
}

export function tausteAdapter(base = "https://tauste.com.br"): StoreAdapter {
  const headers = { "User-Agent": USER_AGENT, Accept: "text/html" };
  return {
    id: "tauste",
    async search(query, location, fetchFn: FetchLike) {
      checkLocation(location);
      const res = await fetchFn(`${base}/${location}/catalogsearch/result/?q=${encodeURIComponent(query)}`, { headers });
      if (!res.ok) throw new AdapterError(`Tauste respondeu ${res.status}`, res.status);
      return parseTausteSearch(await res.text(), base).slice(0, 20);
    },
    async getPrice(ref: ProductRef, fetchFn: FetchLike) {
      checkLocation(ref.location);
      if (!ref.url) throw new AdapterError("Produto do Tauste sem link");
      const u = new URL(ref.url);
      // só a própria loja, na unidade escolhida
      if (u.hostname !== new URL(base).hostname && u.hostname !== "tauste.com.br" && u.hostname !== "www.tauste.com.br") {
        throw new AdapterError("Link fora do Tauste");
      }
      const path = u.pathname.replace(/^\/[a-z0-9]+\//, `/${ref.location}/`);
      const res = await fetchFn(`${base}${path}`, { headers });
      if (res.status === 404) throw new AdapterError("Produto não encontrado no Tauste", 404);
      if (!res.ok) throw new AdapterError(`Tauste respondeu ${res.status}`, res.status);
      return parseTausteProduct(await res.text(), ref.externalId);
    },
  };
}
