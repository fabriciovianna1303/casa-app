/**
 * Mercados do iFood: o Hestia só abre a página do mercado já com a busca do item, na conta da pessoa.
 * Preços e produtos do iFood não são lidos nem guardados (os termos deles não permitem).
 */

export type IfoodStore = { id: string; household_id: string; name: string; path: string; active: boolean };

const SITE = "https://www.ifood.com.br";
const PATH = /^\/delivery\/[a-z0-9-]+\/([a-z0-9-]+)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Link colado → caminho da página do mercado e um nome tirado do endereço. Nulo quando não é página de mercado. */
export function parseIfoodStore(link: string): { path: string; name: string } | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/^(www\.)?ifood\.com\.br$/.test(url.hostname)) return null;
  const path = url.pathname.toLowerCase().replace(/\/$/, "");
  const slug = path.length <= 300 && path.match(PATH)?.[1];
  if (!slug) return null;
  const name = slug.split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ").slice(0, 80);
  return name ? { path, name } : null;
}

type Wanted = { name: string; variety?: string | null; preferred_brand?: string | null };

/** O que procurar: nome, tipo e marca, sem repetir palavra que já está no nome. */
export function ifoodQuery(item: Wanted): string {
  const flat = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return [item.variety, item.preferred_brand].reduce<string>((q, extra) => {
    const t = extra?.trim();
    return t && !flat(q).includes(flat(t)) ? `${q} ${t}` : q;
  }, item.name.trim());
}

/** Página do mercado no iFood já com a busca do item. */
export function ifoodSearchUrl(store: Pick<IfoodStore, "path">, item: Wanted): string | null {
  return PATH.test(store.path) ? `${SITE}${store.path}?buscar=${encodeURIComponent(ifoodQuery(item))}` : null;
}
