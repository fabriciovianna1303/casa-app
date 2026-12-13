// Link de carrinho das lojas VTEX: abre no navegador da pessoa (com o login dela no site) e põe os itens no carrinho.
// Código puro, sem dependências (usado no app e na Edge Function).

export type VtexStore = {
  id: string;
  name: string;
  /** Site da loja (busca e páginas de produto) */
  base: string;
  /** Onde fica o checkout (carrinho) */
  checkout: string;
  /** Canal de venda */
  sc: string;
};

export const VTEX_STORES: Record<string, VtexStore> = {
  atacadao: { id: "atacadao", name: "Atacadão", base: "https://www.atacadao.com.br", checkout: "https://secure.atacadao.com.br", sc: "1" },
};

/** Loja VTEX: a fixa do app ou uma cadastrada pelos Ajustes (com o endereço do carrinho em config). */
export function vtexStoreOf(s: { id: string; name: string; platform?: string | null; config?: { base?: string; checkout?: string; sc?: string } | null }): VtexStore | null {
  if (VTEX_STORES[s.id]) return VTEX_STORES[s.id];
  const c = s.config;
  if (s.platform !== "vtex" || !c?.base || !c.checkout) return null;
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(c.base) || !/^https:\/\/[a-z0-9.-]+$/i.test(c.checkout)) return null;
  return { id: s.id, name: s.name, base: c.base, checkout: c.checkout, sc: /^\d{1,3}$/.test(c.sc ?? "") ? c.sc! : "1" };
}

/** O produto é guardado como "sku" ou "sku@vendedor" (quando o vendedor não é o "1"). */
export function splitRef(externalId: string): { sku: string; seller: string } {
  const [sku, seller] = externalId.split("@");
  return { sku, seller: seller || "1" };
}

/** Link que põe os itens no carrinho da loja. */
export function vtexCartUrl(store: VtexStore, lines: { externalId: string; quantity: number }[]): string | null {
  const params = lines
    .filter((l) => /^[0-9]{1,12}(@[A-Za-z0-9_-]{1,40})?$/.test(l.externalId))
    .map((l) => {
      const { sku, seller } = splitRef(l.externalId);
      const qty = Math.max(1, Math.min(99, Math.round(l.quantity)));
      return `sku=${sku}&qty=${qty}&seller=${encodeURIComponent(seller)}`;
    });
  return params.length ? `${store.checkout}/checkout/cart/add?${params.join("&")}&sc=${store.sc}` : null;
}
