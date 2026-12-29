// Tenda Atacado (site próprio em Next.js). O robots.txt do Tenda proíbe robôs na busca (/busca?q=),
// então a busca usa o mapa de produtos do site (sitemap, permitido) para achar os nomes e lê o preço
// na página de cada produto (/produto/..., permitida). Poucas páginas por busca: cada uma pesa ~1 MB.
import { parsePack } from "./units.ts";
import { matchesQuery, words } from "./pick.ts";
import { AdapterError, USER_AGENT, type Candidate, type FetchLike, type PriceResult, type ProductRef, type StoreAdapter } from "./types.ts";

const BASE = "https://www.tendaatacado.com.br";
const SITEMAP_TTL = 6 * 60 * 60 * 1000;
/** Páginas de produto lidas por busca (as mais parecidas com o que se procura). */
export const TENDA_MAX_PAGES = 4;

type Entry = { slug: string; name: string };

/** "<loc>https://www.tendaatacado.com.br/produto/arroz-tipo-1-select-1kg</loc>" → slug e nome aproximado. */
export function parseTendaSitemap(xml: string): Entry[] {
  const out: Entry[] = [];
  for (const m of xml.matchAll(/<loc>\s*https:\/\/(?:www\.)?tendaatacado\.com\.br\/produto\/([a-z0-9-]{3,200})\s*<\/loc>/g)) {
    const slug = m[1];
    // Alguns links terminam com o código do produto ("...-500g-30780"): fica fora do nome
    out.push({ slug, name: slug.replace(/-\d{4,}$/, "").replace(/-/g, " ") });
  }
  return out;
}

/** Os produtos do mapa que batem com a busca, mais curtos primeiro (nomes genéricos antes de kits e variações). */
export function rankTenda(entries: Entry[], query: string, limit = TENDA_MAX_PAGES): Entry[] {
  const q = words(query);
  if (!q.length) return [];
  return entries
    .filter((e) => matchesQuery(e.name, query))
    .sort((a, b) => a.name.length - b.name.length || a.slug.localeCompare(b.slug))
    .slice(0, limit);
}

type TendaProduct = {
  token?: string;
  name?: string;
  price?: number;
  brand?: string | null;
  thumbnail?: string | null;
  availability?: string;
  isAvailable?: boolean;
  url?: string;
};

function findProduct(node: unknown, slug: string): TendaProduct | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findProduct(n, slug);
      if (r) return r;
    }
  } else if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (o.token === slug && "price" in o) return o as TendaProduct;
    for (const v of Object.values(o)) {
      const r = findProduct(v, slug);
      if (r) return r;
    }
  }
  return null;
}

/** Produto da página /produto/{slug} (dados do __NEXT_DATA__). */
export function parseTendaProduct(html: string, slug: string): Candidate {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new AdapterError("Página do Tenda mudou (sem dados do produto)");
  const p = findProduct(JSON.parse(m[1]), slug);
  if (!p?.name) throw new AdapterError("Produto não encontrado no Tenda", 404);
  const price = typeof p.price === "number" && p.price > 0 ? Math.round(p.price * 100) / 100 : null;
  const available = !!price && p.isAvailable !== false && (p.availability ?? "in_stock") === "in_stock";
  return {
    externalId: slug,
    name: p.name,
    brand: p.brand ?? null,
    url: `${BASE}/produto/${slug}`,
    imageUrl: p.thumbnail && /^https:\/\//.test(p.thumbnail) ? p.thumbnail : null,
    price,
    listPrice: price,
    onSale: false,
    available,
    pack: parsePack(p.name),
  };
}

export function tendaAdapter(base = BASE, opts: { now?: () => number; pauseMs?: number } = {}): StoreAdapter {
  const now = opts.now ?? Date.now;
  const pause = opts.pauseMs ?? 300;
  let cache: { at: number; entries: Entry[] } | null = null;
  const headers = { "User-Agent": USER_AGENT, Accept: "text/html,application/xml" };

  async function entries(fetchFn: FetchLike) {
    if (cache && now() - cache.at < SITEMAP_TTL) return cache.entries;
    const res = await fetchFn(`${base}/google-sitemap/sitemap-produtos.xml`, { headers });
    if (!res.ok) throw new AdapterError(`Tenda respondeu ${res.status}`, res.status);
    cache = { at: now(), entries: parseTendaSitemap(await res.text()) };
    return cache.entries;
  }
  async function page(slug: string, fetchFn: FetchLike) {
    if (!/^[a-z0-9-]{3,200}$/.test(slug)) throw new AdapterError("Código de produto inválido");
    const res = await fetchFn(`${base}/produto/${slug}`, { headers });
    if (res.status === 404) throw new AdapterError("Produto não encontrado no Tenda", 404);
    if (!res.ok) throw new AdapterError(`Tenda respondeu ${res.status}`, res.status);
    return parseTendaProduct(await res.text(), slug);
  }
  return {
    id: "tenda",
    async search(query, _location, fetchFn) {
      const top = rankTenda(await entries(fetchFn), query);
      const out: Candidate[] = [];
      let failure: unknown = null;
      for (const [i, e] of top.entries()) {
        if (i > 0 && pause) await new Promise((r) => setTimeout(r, pause));
        try {
          out.push(await page(e.slug, fetchFn));
        } catch (err) {
          // Produto que saiu do site (404): segue com os outros
          if (!(err instanceof AdapterError && err.status === 404)) failure = err;
          // A loja pediu para esperar: não insiste nas outras páginas
          if (err instanceof AdapterError && err.status === 429) break;
        }
      }
      // Nenhuma página abriu: é falha da loja, não "produto não encontrado"
      if (!out.length && failure) throw failure;
      return out;
    },
    async getPrice(ref: ProductRef, fetchFn): Promise<PriceResult> {
      const c = await page(ref.externalId, fetchFn);
      return { price: c.price, listPrice: c.listPrice, onSale: c.onSale, available: c.available };
    },
  };
}
