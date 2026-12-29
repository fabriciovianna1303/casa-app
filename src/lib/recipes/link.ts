import { detectPlatform, youtubeId } from "./sources";

const TRACKING = /^(utm_.*|fbclid|gclid|igsh|igshid|si|feature|ref|ref_src|mc_cid|mc_eid|_ga|amp|share.*)$/i;

/** Chave que é igual para o mesmo post ou página, mesmo com link curto do YouTube, "?igsh=" ou "www." a mais. */
export function linkKey(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const platform = detectPlatform(raw);
  if (platform === "youtube") {
    const id = youtubeId(raw) ?? u.pathname.match(/^\/(?:embed|live)\/([^/]+)/)?.[1];
    if (id) return `youtube:${id}`;
  }
  if (platform === "instagram") {
    const id = u.pathname.match(/\/(?:p|reels?|tv)\/([^/]+)/)?.[1];
    if (id) return `instagram:${id}`;
  }
  if (platform === "tiktok") {
    const id = u.pathname.match(/\/(?:video|photo)\/(\d+)/)?.[1];
    if (id) return `tiktok:${id}`;
  }
  const query = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("&");
  return `${u.hostname.replace(/^www\.|^m\./, "").toLowerCase()}${u.pathname.replace(/\/amp\/?$/, "").replace(/\/+$/, "")}${query ? `?${query}` : ""}`;
}

/** Receita já guardada com o mesmo link */
export function findSaved<T extends { source_url: string | null }>(saved: T[], url: string): T | null {
  const key = linkKey(url);
  return key ? (saved.find((r) => r.source_url && linkKey(r.source_url) === key) ?? null) : null;
}
