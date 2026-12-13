// Conferência diária do preço dos itens da Casa que têm link. Código puro (regras) + leitura segura da página.
import { looksBlocked, parseProductPage } from "./page.ts";

/** Baixou o suficiente para avisar? Pelo menos R$ 1 e 3% abaixo do preço anterior. */
export function priceDrop(old: number | null, now: number | null): { drop: boolean; pct: number | null } {
  if (old == null || now == null || old <= 0 || now <= 0) return { drop: false, pct: null };
  const diff = old - now;
  const pct = Math.round((diff / old) * 1000) / 10;
  return { drop: diff >= 1 && diff >= old * 0.03, pct };
}

const BLOCKED = /(^|\.)(localhost|local|internal|lan|home|corp|test|example|invalid)$/i;

/** Só links https de sites públicos (sem IP, porta ou usuário). */
export function publicHttpsUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host) || BLOCKED.test(host)) return null;
  return u;
}

export type Fetcher = (url: string, init: { headers: Record<string, string>; redirect: "manual"; signal: AbortSignal }) => Promise<Response>;

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";
const MAX_BYTES = 3 * 1024 * 1024;

/** Lê a página do produto (até 3 redirecionamentos, cada um checado) e devolve o preço, ou o motivo de não ter. */
export async function readPrice(raw: string, fetchFn: Fetcher = fetch): Promise<{ price: number | null; store: string | null; error: string | null }> {
  let url = publicHttpsUrl(raw);
  for (let hop = 0; url && hop < 4; hop++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    let res: Response;
    try {
      res = await fetchFn(url.toString(), { headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "pt-BR,pt;q=0.9" }, redirect: "manual", signal: ctrl.signal });
    } catch {
      clearTimeout(t);
      return { price: null, store: null, error: "A loja não respondeu." };
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      clearTimeout(t);
      url = publicHttpsUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    if (!res.ok) {
      clearTimeout(t);
      return { price: null, store: null, error: `A loja respondeu ${res.status}.` };
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    clearTimeout(t);
    const html = new TextDecoder().decode(chunks.length === 1 ? chunks[0] : concat(chunks, size));
    if (looksBlocked(html, url.toString())) return { price: null, store: null, error: "A loja pediu verificação de robô." };
    const page = parseProductPage(html, url.toString());
    // Esgotado: o preço da página costuma ser antigo; não troca o preço do item nem avisa baixa falsa
    if (page.available === false) return { price: null, store: page.store, error: "A loja diz que o produto está indisponível." };
    return { price: page.price, store: page.store, error: page.price == null ? "A página não mostrou o preço." : null };
  }
  return { price: null, store: null, error: "Link inválido ou redirecionamentos demais." };
}

function concat(chunks: Uint8Array[], size: number) {
  const out = new Uint8Array(Math.min(size, MAX_BYTES + 65536));
  let at = 0;
  for (const c of chunks) {
    if (at + c.byteLength > out.length) break;
    out.set(c, at);
    at += c.byteLength;
  }
  return out.subarray(0, at);
}
