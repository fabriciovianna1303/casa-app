// Lojas VTEX (Atacadão e outras). A unidade é o CEP da casa: a VTEX devolve a "região" do CEP e os preços dela.
// Busca: intelligent-search com regionId. Preço de um produto já vinculado: simulação do carrinho para o CEP.
// Carrinho: link /checkout/cart/add?sku=..&qty=..&seller=..&sc=.. (abre no navegador da pessoa, com o login dela).
import { cleanEan, parsePack } from "./units.ts";
import { AdapterError, USER_AGENT, type Candidate, type FetchLike, type PriceResult, type ProductRef, type StoreAdapter } from "./types.ts";
import { splitRef, type VtexStore } from "./cart-link.ts";
export { splitRef, VTEX_STORES, vtexCartUrl, vtexStoreOf, type VtexStore } from "./cart-link.ts";

/** "18035-000" → "18035000"; null se não for um CEP. */
export function cleanCep(location: string): string | null {
  const d = location.replace(/\D/g, "");
  return d.length === 8 ? d : null;
}

const money = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

type Offer = { Price?: number; ListPrice?: number; PriceWithoutDiscount?: number; AvailableQuantity?: number };
type Seller = { sellerId: string; commertialOffer?: Offer };
type Item = { itemId: string; ean?: string | null; images?: { imageUrl?: string }[]; sellers?: Seller[] };
type Product = { productId: string; productName: string; brand?: string | null; linkText?: string; items?: Item[] };

export function parseVtexSearch(data: { products?: Product[] }, store: VtexStore): Candidate[] {
  const out: Candidate[] = [];
  for (const p of data.products ?? []) {
    const it = p.items?.[0];
    if (!it) continue;
    // Vendedor com preço e estoque na região; senão, o primeiro (aparece como indisponível)
    const seller = it.sellers?.find((s) => (s.commertialOffer?.AvailableQuantity ?? 0) > 0 && money(s.commertialOffer?.Price)) ?? it.sellers?.[0];
    const offer = seller?.commertialOffer ?? {};
    const price = money(offer.Price);
    const list = money(offer.ListPrice) ?? money(offer.PriceWithoutDiscount);
    out.push({
      externalId: seller && seller.sellerId !== "1" ? `${it.itemId}@${seller.sellerId}` : it.itemId,
      name: p.productName,
      brand: p.brand ?? null,
      url: p.linkText ? `${store.base}/${p.linkText}/p` : null,
      imageUrl: it.images?.[0]?.imageUrl ?? null,
      price,
      listPrice: list ?? price,
      onSale: !!price && !!list && list > price,
      available: !!price && (offer.AvailableQuantity ?? 0) > 0,
      pack: parsePack(p.productName),
      ean: cleanEan(it.ean),
    });
  }
  return out;
}

type Simulated = { price?: number; listPrice?: number; sellingPrice?: number; unitMultiplier?: number; availability?: string };

/**
 * Preço em centavos. No que se vende por peso, `sellingPrice` é o da porção mínima (200 g de batata, `unitMultiplier` 0.2) e
 * `price` é o do quilo, como na busca. Sem desconto usa `price`, que não tem o arredondamento da porção.
 */
function sellingCents(i: Simulated | undefined): number | null {
  if (i?.sellingPrice == null) return i?.price ?? null;
  const portion = i.unitMultiplier && i.unitMultiplier > 0 ? i.unitMultiplier : 1;
  if (i.price != null && Math.abs(i.sellingPrice - i.price * portion) <= 1) return i.price;
  return i.sellingPrice / portion;
}

export function parseVtexSimulation(data: { items?: Simulated[] }): PriceResult {
  const i = data.items?.[0];
  const cents = sellingCents(i);
  const price = cents != null ? money(cents / 100) : null;
  const list = i?.listPrice != null ? money(i.listPrice / 100) : price;
  return { price, listPrice: list, onSale: !!price && !!list && list > price, available: i?.availability === "available" && !!price };
}

export function vtexAdapter(store: VtexStore, base = store.base): StoreAdapter {
  const regions = new Map<string, string>();
  async function regionId(cep: string, fetchFn: FetchLike) {
    const hit = regions.get(cep);
    if (hit) return hit;
    const res = await fetchFn(`${base}/api/checkout/pub/regions?country=BRA&postalCode=${cep}`, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
    if (!res.ok) throw new AdapterError(`${store.name} respondeu ${res.status}`, res.status);
    const region = (JSON.parse(await res.text()) as { id?: string; sellers?: unknown[] }[])[0];
    const id = region?.id;
    // Região sem nenhuma loja: o site não entrega nesse CEP
    if (!id || (Array.isArray(region.sellers) && region.sellers.length === 0)) throw new AdapterError(`${store.name} não entrega nesse CEP`);
    regions.set(cep, id);
    return id;
  }
  return {
    id: store.id,
    async search(query, location, fetchFn) {
      const cep = cleanCep(location);
      if (!cep) throw new AdapterError("CEP inválido");
      const region = await regionId(cep, fetchFn);
      const url = `${base}/api/io/_v/api/intelligent-search/product_search?query=${encodeURIComponent(query)}&count=24&regionId=${encodeURIComponent(region)}`;
      const res = await fetchFn(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
      if (!res.ok) throw new AdapterError(`${store.name} respondeu ${res.status}`, res.status);
      return parseVtexSearch(JSON.parse(await res.text()), store);
    },
    async getPrice(ref: ProductRef, fetchFn) {
      const cep = cleanCep(ref.location);
      if (!cep) throw new AdapterError("CEP inválido");
      const { sku, seller } = splitRef(ref.externalId);
      if (!/^[0-9]{1,12}$/.test(sku)) throw new AdapterError("Código de produto inválido");
      const res = await fetchFn(`${base}/api/checkout/pub/orderForms/simulation?sc=${store.sc}`, {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ id: sku, quantity: 1, seller }], postalCode: cep, country: "BRA" }),
      });
      if (!res.ok) throw new AdapterError(`${store.name} respondeu ${res.status}`, res.status);
      return parseVtexSimulation(JSON.parse(await res.text()));
    },
  };
}
