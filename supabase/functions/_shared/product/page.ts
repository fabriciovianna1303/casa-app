/** Lê nome, preço, imagem, marca e loja de uma página de produto (JSON-LD Product, metatags og:/product:). Código puro (app e Edge Functions). */
import { decodeEntities, parseMetaTags } from "./html.ts";

export type ProductPage = {
  name: string | null;
  price: number | null;
  imageUrl: string | null;
  brand: string | null;
  store: string | null;
  /** false quando a página diz que o produto está esgotado/indisponível (o preço pode ser antigo) */
  available?: boolean;
  /** true quando o preço é o menor entre variações (tamanho, cor, voltagem): "a partir de" */
  priceFrom?: boolean;
  /** true quando a página se declara produto (JSON-LD Product/ProductGroup, og:type product ou HTML da Amazon) */
  isProduct?: boolean;
};

const money = (v: unknown): number | null => {
  if (v == null) return null;
  // Número do JSON já vem certo (61.11000000000001 → 61.11)
  if (typeof v === "number") return Number.isFinite(v) && v > 0 && v < 10_000_000 ? Math.round(v * 100) / 100 : null;
  let s = String(v).trim().replace(/[^\d.,]/g, "");
  if (!s) return null;
  // "1.299,90" (pt-BR) ou "1299.90" / "1,299.90" (en); "1.299" ou "1.299.000" sem vírgula é milhar (igual ao parseDecimal do app)
  if (s.includes(",") && (!s.includes(".") || s.lastIndexOf(",") > s.lastIndexOf("."))) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
};

/** Marcas "de mentira" que algumas lojas publicam quando o vendedor não informou (Americanas, Carrefour). */
const NO_BRAND = /^(n[ãa]o (dispon[ií]vel|informad[oa])|sem marca|gen[ée]ric[oa]|outr[oa]s?|n\/?a|null|undefined|-+)$/i;
const realBrand = (b: string | null | undefined): string | null => (b && !NO_BRAND.test(b.trim()) ? b.trim() : null);

type Json = Record<string, unknown>;
function* walk(node: unknown): Generator<Json> {
  if (Array.isArray(node)) for (const n of node) yield* walk(n);
  else if (node && typeof node === "object") {
    yield node as Json;
    const o = node as Json;
    if (o["@graph"]) yield* walk(o["@graph"]);
    // Página de item (WebPage/ItemPage) com o produto dentro
    if (o.mainEntity) yield* walk(o.mainEntity);
  }
}
const typeIs = (o: Json, name: string) =>
  ([] as unknown[]).concat(o["@type"] ?? []).some((t) => typeof t === "string" && t.replace(/^(https?:\/\/schema\.org\/|schema:)/i, "") === name);
// ProductGroup = produto com variações (tamanho, cor), como na Decathlon
const isProduct = (o: Json) => typeIs(o, "Product") || typeIs(o, "ProductGroup");
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);
const str = (v: unknown): string | null => {
  const x = first(v);
  if (typeof x === "string") return decodeEntities(x).trim() || null;
  // Nome de objeto (Brand) também vem com entidades: {"name":"TOK&amp;STOK"}
  if (x && typeof x === "object" && typeof (x as Json).name === "string") return decodeEntities((x as Json).name as string).trim() || null;
  return null;
};
/** Imagem: texto, lista ou ImageObject (url/contentUrl; o "name" de um ImageObject não é endereço). */
const img = (v: unknown): string | null => {
  const x = first(v);
  if (typeof x === "string") return decodeEntities(x).trim() || null;
  if (x && typeof x === "object") {
    const u = (x as Json).url ?? (x as Json).contentUrl;
    if (typeof u === "string") return u.trim() || null;
  }
  return null;
};

/** JSON-LD de loja às vezes traz quebra de linha/tab crua dentro de texto (inválido em JSON) ou vem embrulhado em comentário/CDATA. */
function parseLd(raw: string): unknown {
  const s = raw
    .trim()
    .replace(/^<!--|-->$/g, "")
    .replace(/^\/\*\s*<!\[CDATA\[\s*\*\/|\/\*\s*\]\]>\s*\*\/$/g, "")
    .trim();
  try {
    return JSON.parse(s);
  } catch {
    try {
      return JSON.parse(s.replace(/[\u0000-\u001f]+/g, " "));
    } catch {
      return null;
    }
  }
}

const OUT_OF_STOCK = /(OutOfStock|SoldOut|Discontinued)$/i;

function fromJsonLd(html: string): Partial<ProductPage> {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const data = parseLd(m[1]);
    if (data == null) continue;
    for (const o of walk(data)) {
      if (!isProduct(o)) continue;
      // Produto com variações: as ofertas ficam em cada variação (hasVariant)
      const variants = [o, ...walk(o.hasVariant)].filter(isProduct);
      const offers = variants.flatMap((v) => [...walk(v.offers)]);
      const priceOf = (of: Json) => money(of.price) ?? money(of.lowPrice) ?? money((first(of.priceSpecification) as Json | undefined)?.price);
      const known = offers.filter((of) => typeof of.availability === "string");
      const inStock = known.filter((of) => !OUT_OF_STOCK.test(of.availability as string));
      const prices = (inStock.length ? inStock : offers).map(priceOf).filter((p): p is number => p != null);
      const multi = variants.length > 1 && new Set(prices).size > 1;
      // Sem variações: a 1ª oferta com preço (como antes); com variações de preço diferente: o menor, marcado "a partir de"
      const price = prices.length ? (multi ? Math.min(...prices) : prices[0]) : null;
      return {
        name: str(o.name),
        price,
        imageUrl: img(o.image) ?? variants.map((v) => img(v.image)).find(Boolean) ?? null,
        brand: str(o.brand) ?? variants.map((v) => str(v.brand)).find(Boolean) ?? null,
        available: known.length ? inStock.length > 0 : undefined,
        priceFrom: multi || undefined,
        isProduct: true,
      };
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
  const metaStock = meta["product:availability"] ?? meta["og:availability"];
  // Magento (Havan) publica product:price:amount "0" quando o produto está esgotado
  const zeroPrice = /^0+([.,]0+)?$/.test((meta["product:price:amount"] ?? "").trim());
  const available = ld.available ?? (metaStock ? !/out ?of ?stock|oos|sold ?out|indispon/i.test(metaStock) : zeroPrice ? false : undefined);
  const isProduct = ld.isProduct || /^(og:)?product/i.test(meta["og:type"] ?? "") || mk.name != null || undefined;
  try {
    imageUrl = imageUrl ? new URL(imageUrl, pageUrl).toString() : null;
    if (imageUrl && !imageUrl.startsWith("https://")) imageUrl = null;
  } catch {
    imageUrl = null;
  }
  const host = new URL(pageUrl).hostname.replace(/^www\./, "");
  const store = meta["og:site_name"]?.trim() || storeName(host);
  return {
    name: name ? name.slice(0, 120) : null,
    price,
    imageUrl,
    brand: realBrand(ld.brand) ?? realBrand(meta["product:brand"]) ?? realBrand(mk.brand) ?? null,
    store: decodeEntities(store).slice(0, 80),
    available,
    priceFrom: ld.priceFrom,
    isProduct,
  };
}

/**
 * Página de bloqueio que chega com status 200 (captcha da Amazon, verificação do Mercado Livre, desafio da Cloudflare, login).
 * Olha o endereço final, o título e só páginas pequenas, para não confundir com o script de reCAPTCHA de uma página de produto normal.
 */
export function looksBlocked(html: string, finalUrl = ""): boolean {
  let path = "";
  try {
    path = new URL(finalUrl).pathname;
  } catch {}
  if (/\/(gz\/)?account-verification|\/errors\/validatecaptcha|\/captcha|\/challenge|\/(buyer\/)?login(\/|$)|\/entrar(\/|$)|\/signin(\/|$)|\/ap\/signin/i.test(path)) return true;
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  if (/just a moment|um momento|attention required|access denied|acesso negado|robot check|captcha|are you a human|verifica[çc][ãa]o de seguran/i.test(title)) return true;
  return html.length < 60_000 && /Digite os caracteres|Type the characters you see|api-services-support@amazon|px-captcha|cf-chl-|_Incapsula_Resource|geo\.captcha-delivery/i.test(html);
}

const TRACKING =
  /^(utm_\w+|gclid|gclsrc|gbraid|wbraid|gad_\w+|fbclid|msclkid|ttclid|twclid|igshid|mc_cid|mc_eid|partner_id|seller_id|srsltid|_gl|ref|ref_|matt_\w+|tracking_id|_branch_match_id)$/i;

/** Link sem parâmetros de anúncio/rastreamento (utm, gclid…), para guardar limpo; http vira https (o leitor só aceita https). */
export function cleanProductUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol === "http:") {
      u.protocol = "https:";
      if (u.port === "80") u.port = "";
    }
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
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s; // "%E9" solto (latin-1) não pode derrubar a leitura
      }
    })
    .map((s) =>
      s
        .replace(/\.html?$/i, "")
        .replace(/-i\.\d+\.\d+$/, "") // Shopee: …-i.LOJA.ITEM
        .replace(/[_-]\d{5,}$/, "") // código no fim: Leroy "_1566974297", Mobly/MadeiraMadeira "-1052089"
        .replace(/^-+/, ""),
    )
    .filter((s) => (s.match(/-/g) ?? []).length >= 2 && /[a-z]{3}/i.test(s))
    .sort((a, b) => b.length - a.length)[0];
  const name = slug
    ? slug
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
    "amzn.to": "Amazon",
    "a.co": "Amazon",
    "mercadolivre.com": "Mercado Livre",
    "madeiramadeira.com.br": "MadeiraMadeira",
    "mobly.com.br": "Mobly",
    "fastshop.com.br": "Fast Shop",
    "kabum.com.br": "KaBuM!",
    "carrefour.com.br": "Carrefour",
    "boticario.com.br": "O Boticário",
    "natura.com.br": "Natura",
  };
  const h = host.replace(/^www\./, "");
  const found = known[h] ?? Object.entries(known).find(([k]) => h.endsWith(`.${k}`))?.[1];
  return found ?? h;
}
