// Pão de Açúcar (GPA). Busca: POST api.vendas.gpa.digital/pa/search/search (a mesma que o site usa; o robots.txt
// dessa API só bloqueia a raiz). A "unidade" é o código da loja do site; sem endereço de entrega, o site usa a loja 461.
import { parsePack } from "./units.ts";
import { AdapterError, USER_AGENT, type Candidate, type FetchLike, type PriceResult, type ProductRef, type StoreAdapter } from "./types.ts";

const API = "https://api.vendas.gpa.digital/pa";
const IMG = "https://static.paodeacucar.com";
export const PAO_DEFAULT_STORE = "461";

type GpaProduct = {
  id?: number;
  name?: string;
  brand?: string | null;
  price?: number;
  stock?: boolean;
  urlDetails?: string;
  productImages?: string[];
};

/** "TIO JOÃO" → "Tio João" (a marca vem em maiúsculas). */
function titleBrand(b: string | null | undefined) {
  if (!b) return null;
  return b
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export function parsePaoSearch(data: { products?: GpaProduct[] }): Candidate[] {
  const out: Candidate[] = [];
  for (const p of data.products ?? []) {
    if (!p.id || !p.name) continue;
    const price = typeof p.price === "number" && p.price > 0 ? Math.round(p.price * 100) / 100 : null;
    const url = p.urlDetails && /^https:\/\/(www\.)?paodeacucar\.com\/produto\//.test(p.urlDetails) ? p.urlDetails : null;
    const img = p.productImages?.[0];
    out.push({
      externalId: String(p.id),
      name: p.name,
      brand: titleBrand(p.brand),
      url,
      imageUrl: img && img.startsWith("/") ? `${IMG}${img}` : null,
      price,
      listPrice: price,
      onSale: false,
      available: !!price && p.stock !== false,
      pack: parsePack(p.name),
    });
  }
  return out;
}

const storeOf = (location: string) => (/^\d{1,6}$/.test(location) ? Number(location) : Number(PAO_DEFAULT_STORE));

/** Termos para achar de novo um produto já ligado: o nome que vem no link ("/produto/168465/arroz-parboilizado-…"). */
export function termsFromUrl(url: string | null): string | null {
  const slug = url?.match(/\/produto\/\d+\/([a-z0-9-]{3,200})/)?.[1];
  return slug ? slug.replace(/-/g, " ").slice(0, 80) : null;
}

export function paoAdapter(api = API): StoreAdapter {
  async function search(terms: string, location: string, fetchFn: FetchLike, perPage = 24) {
    const res = await fetchFn(`${api}/search/search`, {
      method: "POST",
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        terms,
        page: 1,
        sortBy: "relevance",
        resultsPerPage: perPage,
        // Com redirecionamento, busca de marca responde 302 sem produtos
        allowRedirect: false,
        storeId: storeOf(location),
        department: "ecom",
        customerPlus: true,
        partner: "fallback",
      }),
    });
    // Busca sem resultado também responde 404: não é falha da loja
    if (res.status === 404) return [];
    if (!res.ok) throw new AdapterError(`Pão de Açúcar respondeu ${res.status}`, res.status);
    return parsePaoSearch(JSON.parse(await res.text()));
  }
  return {
    id: "paodeacucar",
    search: (query, location, fetchFn) => search(query, location, fetchFn),
    async getPrice(ref: ProductRef, fetchFn): Promise<PriceResult> {
      if (!/^\d{1,12}$/.test(ref.externalId)) throw new AdapterError("Código de produto inválido");
      const terms = termsFromUrl(ref.url);
      if (!terms) throw new AdapterError("Produto do Pão de Açúcar sem link");
      const hit = (await search(terms, ref.location, fetchFn, 48)).find((c) => c.externalId === ref.externalId);
      if (!hit) throw new AdapterError("Produto não encontrado no Pão de Açúcar", 404);
      return { price: hit.price, listPrice: hit.listPrice, onSale: hit.onSale, available: hit.available };
    },
  };
}
