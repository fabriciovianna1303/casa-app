/** Lê nome, preço, imagem, marca e loja de uma página de produto (JSON-LD Product, metatags og:/product:). Código puro (app e Edge Functions). */
import { decodeEntities, parseMetaTags } from "./html.ts";

export type ProductPage = { name: string | null; price: number | null; imageUrl: string | null; brand: string | null; store: string | null };

const money = (v: unknown): number | null => {
  if (v == null) return null;
  let s = String(v).trim().replace(/[^\d.,]/g, "");
  if (!s) return null;
  // "1.299,90" (pt-BR) ou "1299.90" / "1,299.90" (en)
  if (s.includes(",") && (!s.includes(".") || s.lastIndexOf(",") > s.lastIndexOf("."))) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
};

type Json = Record<string, unknown>;
function* walk(node: unknown): Generator<Json> {
  if (Array.isArray(node)) for (const n of node) yield* walk(n);
  else if (node && typeof node === "object") {
    yield node as Json;
    const o = node as Json;
    if (o["@graph"]) yield* walk(o["@graph"]);
  }
}
const isProduct = (o: Json) => {
  const t = o["@type"];
  return t === "Product" || (Array.isArray(t) && t.includes("Product"));
};
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);
const str = (v: unknown): string | null => {
  const x = first(v);
  if (typeof x === "string") return decodeEntities(x).trim() || null;
  if (x && typeof x === "object" && typeof (x as Json).name === "string") return ((x as Json).name as string).trim() || null;
  if (x && typeof x === "object" && typeof (x as Json).url === "string") return (x as Json).url as string;
  return null;
};

function fromJsonLd(html: string): Partial<ProductPage> {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    for (const o of walk(data)) {
      if (!isProduct(o)) continue;
      const offers = [...walk(o.offers)];
      let price: number | null = null;
      for (const of of offers) price ??= money(of.price) ?? money(of.lowPrice) ?? money((first(of.priceSpecification) as Json | undefined)?.price);
      return { name: str(o.name), price, imageUrl: str(o.image), brand: str(o.brand) };
    }
  }
  return {};
}

/**
 * Lojas que não publicam o produto em JSON-LD nem em metatags (Amazon): preço, foto e nome pelo HTML da página.
 * Procura primeiro o preço "a pagar" do bloco principal, para não pegar preço de outro vendedor ou de produto sugerido.
 */
function fromMarkup(html: string): Partial<ProductPage> {
  const offscreen = (re: RegExp) => money(decodeEntities(html.match(re)?.[1] ?? ""));
  const price =
    offscreen(/apex-pricetopay-value[^>]*>\s*<span class="a-offscreen">([^<]+)</) ??
    offscreen(/id="corePrice(?:Display_desktop)?_feature_div"[\s\S]{0,4000}?<span class="a-offscreen">([^<]+)</) ??
    offscreen(/id="priceblock_(?:ourprice|dealprice)"[^>]*>([^<]+)</) ??
    money(html.match(/"priceAmount":\s*([\d.]+)/)?.[1]);
  const image =
    html.match(/id="landingImage"[^>]*data-old-hires="(https:[^"]+)"/)?.[1] ||
    html.match(/data-old-hires="(https:[^"]+)"[^>]*id="landingImage"/)?.[1] ||
    html.match(/id="(?:landingImage|imgBlkFront)"[^>]*data-a-dynamic-image="\{&quot;(https:[^&]+)&quot;/)?.[1] ||
    html.match(/id="landingImage"[^>]*src="(https:[^"]+)"/)?.[1] ||
    null;
  const title = html.match(/id="productTitle"[^>]*>([\s\S]*?)<\/span>/)?.[1];
  // Linha "Marca" da tabela de detalhes; senão o link "Visite a loja X" / "Marca: X"
  const brand =
    html.match(/po-brand"[\s\S]{0,400}?po-break-word">\s*([^<]{1,60}?)\s*</)?.[1] ??
    html.match(/id="bylineInfo"[^>]*>\s*([^<]{2,120}?)\s*</)?.[1];
  return {
    price,
    imageUrl: image,
    name: title ? decodeEntities(title).replace(/\s+/g, " ").trim() || null : null,
    brand: brand ? decodeEntities(brand).replace(/^(Marca:|Visite a loja)\s*/i, "").trim() || null : null,
  };
}

export function parseProductPage(html: string, pageUrl: string): ProductPage {
  const ld = fromJsonLd(html);
  const mk = fromMarkup(html);
  const meta = parseMetaTags(html);
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const name = ld.name ?? meta["og:title"] ?? meta["twitter:title"] ?? mk.name ?? (title ? decodeEntities(title).replace(/\s+/g, " ").trim() : null);
  const price =
    ld.price ??
    money(meta["product:price:amount"]) ??
    money(meta["og:price:amount"]) ??
    money(html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i)?.[1]) ??
    money(html.match(/content=["']([^"']+)["'][^>]*itemprop=["']price["']/i)?.[1]) ??
    mk.price ??
    null;
  let imageUrl: string | null = ld.imageUrl ?? meta["og:image"] ?? meta["twitter:image"] ?? mk.imageUrl ?? null;
  try {
    imageUrl = imageUrl ? new URL(imageUrl, pageUrl).toString() : null;
    if (imageUrl && !imageUrl.startsWith("https://")) imageUrl = null;
  } catch {
    imageUrl = null;
  }
  const host = new URL(pageUrl).hostname.replace(/^www\./, "");
  const store = meta["og:site_name"]?.trim() || storeName(host);
  return { name: name ? name.slice(0, 120) : null, price, imageUrl, brand: ld.brand ?? meta["product:brand"] ?? mk.brand ?? null, store: store.slice(0, 80) };
}

const TRACKING = /^(utm_\w+|gclid|gclsrc|gbraid|wbraid|gad_\w+|fbclid|msclkid|partner_id|seller_id|srsltid|_gl|ref|ref_)$/i;

/** Link sem parâmetros de anúncio/rastreamento (utm, gclid…), para guardar limpo. */
export function cleanProductUrl(raw: string): string {
  try {
    const u = new URL(raw);
    // Amazon: o link curto /dp/CÓDIGO abre a mesma página e chama menos a atenção do bloqueio de robôs
    const asin = /(^|\.)amazon\.[a-z.]+$/i.test(u.hostname) ? u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1] : null;
    if (asin) return `https://${u.hostname}/dp/${asin.toUpperCase()}`;
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString().replace(/\?$/, "").replace(/\?&/, "?");
  } catch {
    return raw;
  }
}

const SMALL = new Set(["de", "da", "do", "das", "dos", "e", "com", "para", "em", "x"]);

/** Quando a loja não deixa ler a página: nome a partir do próprio link (ex.: /purificador-de-agua-electrolux-.../p/123). */
export function productFromUrl(raw: string): ProductPage {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { name: null, price: null, imageUrl: null, brand: null, store: null };
  }
  const slug = u.pathname
    .split("/")
    .map((s) => decodeURIComponent(s))
    .filter((s) => (s.match(/-/g) ?? []).length >= 2 && /[a-z]{3}/i.test(s))
    .sort((a, b) => b.length - a.length)[0];
  const name = slug
    ? slug
        .replace(/\.html?$/i, "")
        .split("-")
        .filter(Boolean)
        .map((w, i) => (i > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : /\d/.test(w) && w.length <= 8 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
        .join(" ")
        .slice(0, 120)
    : null;
  return { name, price: null, imageUrl: null, brand: null, store: storeName(u.hostname) };
}

function storeName(host: string) {
  const known: Record<string, string> = {
    "magazineluiza.com.br": "Magazine Luiza",
    "amazon.com.br": "Amazon",
    "mercadolivre.com.br": "Mercado Livre",
    "casasbahia.com.br": "Casas Bahia",
    "leroymerlin.com.br": "Leroy Merlin",
    "tokstok.com.br": "Tok&Stok",
    "americanas.com.br": "Americanas",
    "shopee.com.br": "Shopee",
  };
  const h = host.replace(/^www\./, "");
  const found = known[h] ?? Object.entries(known).find(([k]) => h.endsWith(`.${k}`))?.[1];
  return found ?? h;
}
