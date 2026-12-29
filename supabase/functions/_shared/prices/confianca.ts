// Confiança (Oracle Commerce Cloud). Preço muda por "site" (cidade/loja):
// headers x-ccsite e x-ccpricelistgroup. Preço: /ccstore/v1/prices/{id} → { list, sale }.
import { cleanEan, parsePack } from "./units.ts";
import { AdapterError, USER_AGENT, type Candidate, type FetchLike, type PriceResult, type ProductRef, type StoreAdapter } from "./types.ts";

export const CONFIANCA_SITES: Record<string, { priceList: string; slug: string }> = {
  ConfiancaSorocaba: { priceList: "DefaultPriceListSorocaba", slug: "sorocaba" },
  "200001": { priceList: "DefaultPriceListSorocaba183", slug: "sorocaba183" },
  Confianca: { priceList: "DefaultPriceListFlex", slug: "bauru" },
  ConfiancaBotucatu: { priceList: "DefaultPriceListBotucatu", slug: "botucatu" },
  ConfiancaJau: { priceList: "DefaultPriceListJau", slug: "jau" },
  ConfiancaEsmeralda: { priceList: "DefaultPriceListEsmeralda", slug: "marilia" },
};

function site(location: string) {
  const s = CONFIANCA_SITES[location];
  if (!s) throw new AdapterError("Unidade do Confiança inválida");
  return s;
}

const first = (v: unknown): string | null => {
  if (Array.isArray(v)) return v.length ? String(v[0]) : null;
  return v == null ? null : String(v);
};
const money = (v: unknown): number | null => {
  const n = Number(first(v));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

type Rec = { attributes?: Record<string, unknown>; records?: Rec[] };

export function parseConfiancaSearch(json: unknown, location: string, base: string, publicBase = "https://www.confianca.com.br"): Candidate[] {
  const { slug } = site(location);
  const records = ((json as { resultsList?: { records?: Rec[] } })?.resultsList?.records ?? []) as Rec[];
  const out: Candidate[] = [];
  for (const r of records) {
    const a = r.records?.[0]?.attributes ?? r.attributes;
    if (!a) continue;
    const id = first(a["product.id"]) ?? first(a["product.repositoryId"]);
    const name = first(a["product.displayName"]);
    if (!id || !name) continue;
    const active = first(a[`sku.x_active${location}`]);
    if (active === "0") continue;
    const listPrice = money(a["sku.listPrice"]);
    const price = money(a["sku.salePrice"]) ?? money(a["sku.activePrice"]) ?? listPrice;
    const route = first(a["product.route"]);
    const img = first(a["product.primaryMediumImageURL"]) ?? first(a["product.primaryFullImageURL"]);
    out.push({
      externalId: id,
      name,
      brand: titleBrand(first(a["product.brand"])),
      url: route && route.startsWith("/") ? `${publicBase}/${slug}${route}` : null,
      imageUrl: img && img.startsWith("/") ? `${publicBase}${img}` : null,
      price,
      listPrice: listPrice ?? price,
      onSale: price != null && listPrice != null && listPrice > price,
      available: price != null && first(a["sku.availabilityStatus"]) !== "OUTOFSTOCK",
      pack: parsePack(name),
    });
  }
  return out;
}

export function parseConfiancaPrice(json: unknown): PriceResult {
  const j = (json ?? {}) as { list?: unknown; sale?: unknown; errorCode?: string };
  const listPrice = money(j.list);
  const sale = money(j.sale);
  const price = sale ?? listPrice;
  return {
    price,
    listPrice: listPrice ?? price,
    onSale: price != null && listPrice != null && listPrice > price,
    available: price != null,
  };
}

/** Códigos de barras de vários produtos num pedido só: { id → código }. */
export function parseConfiancaBarcodes(json: unknown): Map<string, string> {
  const items = (json as { items?: { id?: string; childSKUs?: { barcode?: string | null }[] }[] })?.items ?? [];
  const out = new Map<string, string>();
  for (const i of items) {
    const ean = cleanEan(i.childSKUs?.[0]?.barcode);
    if (i.id && ean) out.set(i.id, ean);
  }
  return out;
}

function titleBrand(b: string | null) {
  if (!b) return null;
  return b
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export function confiancaAdapter(base = "https://www.confianca.com.br"): StoreAdapter {
  const headersFor = (location: string) => {
    const s = site(location);
    return {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      "x-ccsite": location,
      "x-ccpricelistgroup": s.priceList,
    };
  };
  /** A busca não traz o código de barras: pede à parte. É um extra; sem ele a comparação segue pela descrição. */
  async function withBarcodes(found: Candidate[], location: string, fetchFn: FetchLike): Promise<Candidate[]> {
    const ids = found.map((c) => c.externalId).filter((id) => /^[A-Za-z0-9_-]{1,40}$/.test(id));
    if (!ids.length) return found;
    try {
      const res = await fetchFn(`${base}/ccstore/v1/products?productIds=${ids.join(",")}&fields=items.id,items.childSKUs.barcode`, { headers: headersFor(location) });
      if (!res.ok) return found;
      const eans = parseConfiancaBarcodes(JSON.parse(await res.text()));
      return found.map((c) => ({ ...c, ean: eans.get(c.externalId) ?? null }));
    } catch {
      return found;
    }
  }
  return {
    id: "confianca",
    async search(query, location, fetchFn: FetchLike) {
      const res = await fetchFn(`${base}/ccstore/v1/search?Ntt=${encodeURIComponent(query)}&Nrpp=20`, { headers: headersFor(location) });
      if (!res.ok) throw new AdapterError(`Confiança respondeu ${res.status}`, res.status);
      return withBarcodes(parseConfiancaSearch(JSON.parse(await res.text()), location, base), location, fetchFn);
    },
    async getPrice(ref: ProductRef, fetchFn: FetchLike) {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(ref.externalId)) throw new AdapterError("Código de produto inválido");
      const res = await fetchFn(`${base}/ccstore/v1/prices/${ref.externalId}`, { headers: headersFor(ref.location) });
      if (res.status === 404) throw new AdapterError("Produto não encontrado no Confiança", 404);
      if (!res.ok) throw new AdapterError(`Confiança respondeu ${res.status}`, res.status);
      return parseConfiancaPrice(JSON.parse(await res.text()));
    },
  };
}
