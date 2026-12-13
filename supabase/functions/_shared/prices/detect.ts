// "Adicionar supermercado": a partir do link do site, descobre se a loja é VTEX (o app já sabe ler) e se entrega no CEP.
// Só faz GET em caminhos públicos da VTEX, no próprio site informado.
import { AdapterError, USER_AGENT, type FetchLike } from "./types.ts";

export type StoreSite = { host: string; origin: string; id: string; name: string };

const BLOCKED = /(^|\.)(localhost|local|internal|lan|home|corp|test|example|invalid)$/i;

/** Link colado → site da loja. Só https em domínio público (sem IP, sem porta, sem usuário). */
export function storeSite(raw: string): StoreSite | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (u.username || u.password || (u.port && u.port !== "443")) return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host) || BLOCKED.test(host) || host.length > 100) return null;
  const root = host.replace(/^(www|loja|mercado|delivery|shop)\./, "");
  const label = root.split(".")[0];
  if (label.length < 2) return null;
  return {
    host,
    origin: `https://${host}`,
    id: label.replace(/[^a-z0-9]/g, "").slice(0, 30) || label,
    name: label.charAt(0).toUpperCase() + label.slice(1),
  };
}

export type Detected = { vtex: false } | { vtex: true; delivers: boolean; checkout: string };

const json = async (res: { ok: boolean; text(): Promise<string> }) => {
  if (!res.ok) return null;
  try {
    return JSON.parse(await res.text()) as unknown;
  } catch {
    return null;
  }
};

export async function detectVtex(site: StoreSite, cep: string, fetchFn: FetchLike): Promise<Detected> {
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
  const regions = await json(await fetchFn(`${site.origin}/api/checkout/pub/regions?country=BRA&postalCode=${cep}`, { headers }).catch(() => ({ ok: false, text: async () => "" })));
  if (!Array.isArray(regions)) return { vtex: false };
  const search = await json(await fetchFn(`${site.origin}/api/io/_v/api/intelligent-search/product_search?query=arroz&count=1`, { headers }).catch(() => ({ ok: false, text: async () => "" })));
  if (!search || typeof search !== "object" || !Array.isArray((search as { products?: unknown }).products)) return { vtex: false };
  const first = regions[0] as { id?: string; sellers?: unknown[] } | undefined;
  let delivers = !!first?.id && (!Array.isArray(first.sellers) || first.sellers.length > 0);
  if (delivers) {
    // Região existe, mas há estoque para esse CEP? (há sites que respondem e não entregam)
    const regional = (await json(
      await fetchFn(`${site.origin}/api/io/_v/api/intelligent-search/product_search?query=arroz&count=12&regionId=${encodeURIComponent(first!.id!)}`, { headers }).catch(() => ({ ok: false, text: async () => "" })),
    )) as { products?: { items?: { sellers?: { commertialOffer?: { AvailableQuantity?: number } }[] }[] }[] } | null;
    delivers = !!regional?.products?.some((p) => p.items?.some((i) => i.sellers?.some((x) => (x.commertialOffer?.AvailableQuantity ?? 0) > 0)));
  }
  // Lojas novas da VTEX têm o carrinho em secure.<domínio>; as antigas, no próprio site
  const root = site.host.replace(/^www\./, "");
  const secure = `https://secure.${root}`;
  const of = await fetchFn(`${secure}/api/checkout/pub/orderForm`, { headers }).catch(() => null);
  const checkout = of && of.ok ? secure : site.origin;
  return { vtex: true, delivers, checkout };
}

export function assertCep(cep: string | null | undefined): string {
  const d = (cep ?? "").replace(/\D/g, "");
  if (d.length !== 8) throw new AdapterError("Informe o CEP da casa (8 números) para testar a entrega.");
  return d;
}
