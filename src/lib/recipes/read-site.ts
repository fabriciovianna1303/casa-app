import "server-only";
import { safeFetch, SafeFetchError } from "../safe-fetch";
import { parseSite, type SitePage } from "./site";

const PAGE = { maxBytes: 3 * 1024 * 1024, timeoutMs: 10_000, accept: "text/html,application/xhtml+xml" };

/** Páginas antigas em ISO-8859-1 perderiam os acentos se lidas como UTF-8 */
function decode(body: Buffer, type: string): string {
  const charset = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? body.subarray(0, 4096).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return body.toString("utf8");
  }
}

export type SiteRead = { url: string; page: SitePage | null; blocked: boolean };

/** Abre a página da receita com as proteções do leitor de links (só https público). Nunca lança erro. */
export async function readSite(raw: string): Promise<SiteRead> {
  const url = raw.replace(/^http:/i, "https:");
  try {
    const res = await safeFetch(url, PAGE);
    if (res.type && !/html|xml/i.test(res.type)) return { url: res.url, page: null, blocked: false };
    return { url: res.url, page: parseSite(decode(res.body, res.type)), blocked: false };
  } catch (e) {
    const err = e instanceof SafeFetchError ? e : null;
    return { url: err?.url ?? raw, page: null, blocked: /respondeu (401|403|429|503)/.test(err?.message ?? "") };
  }
}

/** Link curto do TikTok (vm.tiktok.com, /t/…) → endereço do vídeo, para reconhecer o mesmo post */
export async function resolveShort(raw: string): Promise<string> {
  const u = new URL(raw);
  if (!/^(vm|vt)\.tiktok\.com$/.test(u.hostname) && !(u.hostname.endsWith("tiktok.com") && u.pathname.startsWith("/t/"))) return raw;
  return safeFetch(raw.replace(/^http:/i, "https:"), { ...PAGE, maxBytes: 1024, timeoutMs: 5000 }).then((r) => r.url, () => raw);
}
