/**
 * Leitura da legenda e da capa de um post de receita.
 * Sem login nem API paga: oEmbed (TikTok, YouTube) e as metatags da página.
 * O Instagram costuma esconder a legenda de quem não está logado; aí o app pede para colar o texto.
 */

export type Platform = "instagram" | "tiktok" | "youtube" | "outro";

export type SourceInfo = {
  url: string;
  platform: Platform;
  title: string | null;
  caption: string | null;
  author: string | null;
  thumbnailUrl: string | null;
  /** Vídeo da receita, quando o link é de um site */
  videoUrl?: string | null;
};

export function detectPlatform(raw: string): Platform {
  let host = "";
  try {
    host = new URL(raw).hostname.replace(/^www\.|^m\./, "");
  } catch {
    return "outro";
  }
  if (host === "instagram.com" || host.endsWith(".instagram.com") || host === "instagr.am") return "instagram";
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
  if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return "youtube";
  return "outro";
}

/** Aceita links colados com texto em volta ("Olha essa receita https://...") */
export function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return null;
  try {
    const u = new URL(m[0].replace(/[).,;!?]+$/, ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Link do YouTube (shorts, youtu.be, watch) → id do vídeo */
export function youtubeId(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.hostname === "youtu.be") return u.pathname.slice(1).split("/")[0] || null;
    if (u.pathname.startsWith("/shorts/")) return u.pathname.split("/")[2] || null;
    return u.searchParams.get("v");
  } catch {
    return null;
  }
}

export { decodeEntities, parseMetaTags } from "../../../supabase/functions/_shared/product/html";
import { parseMetaTags } from "../../../supabase/functions/_shared/product/html";

/** Descrição completa do vídeo, que o YouTube embute na página como JSON */
export function parseYouTubeDescription(html: string): string | null {
  const m = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return null;
  }
}

/**
 * Instagram: og:description vem como
 * '123 likes, 4 comments - perfil on March 3, 2026: "legenda...". ' ou, em português e sem curtidas,
 * 'perfil no March 3, 2026: "legenda..."'
 */
export function cleanInstagramDescription(desc: string): { caption: string; author: string | null } {
  const m = desc.match(/^(?:[\d.,\sKkMm]+(?:mil\s+|mi\s+)?(?:likes?|curtidas?)[^-]*-\s*)?([\w.]+)\s+(?:on|em|no|in)\s+[^:"“]{4,40}:\s*["“]([\s\S]*)["”]\.?\s*$/i);
  if (m) return { caption: m[2].trim(), author: m[1] };
  return { caption: desc.trim(), author: null };
}

/** Primeira linha da legenda, sem emojis nem hashtags: serve de título do post */
export function headline(caption: string): string | null {
  const line = caption.split("\n").map((l) => l.replace(/#[\p{L}\p{N}_]+|\p{Extended_Pictographic}|\u200d|\ufe0f/gu, " ").replace(/\s+/g, " ").trim()).find((l) => /\p{L}{3}/u.test(l));
  return line?.slice(0, 120).trim() ?? null;
}

type TikTokItem = { desc?: string; author?: { nickname?: string; uniqueId?: string }; video?: { cover?: string } };

/** Legenda, autor e capa que o TikTok embute na página pública do vídeo como JSON */
export function parseTikTokPage(html: string): { caption: string | null; author: string | null; cover: string | null } | null {
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const item = (JSON.parse(m[1]) as { __DEFAULT_SCOPE__?: Record<string, { itemInfo?: { itemStruct?: TikTokItem } }> }).__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
    return item ? { caption: item.desc?.trim() || null, author: item.author?.nickname || item.author?.uniqueId || null, cover: item.video?.cover || null } : null;
  } catch {
    return null;
  }
}

const UA = "Mozilla/5.0 (compatible; HestiaApp/1.0; uso pessoal)";

async function getText(url: string, ms = 8000): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, "accept-language": "pt-BR,pt;q=0.9" }, signal: AbortSignal.timeout(ms), redirect: "follow" });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function getJson<T>(url: string): Promise<T | null> {
  const t = await getText(url);
  if (!t) return null;
  try {
    return JSON.parse(t) as T;
  } catch {
    return null;
  }
}

type OEmbed = { title?: string; author_name?: string; thumbnail_url?: string };

/** Busca legenda, autor e capa. Nunca lança erro: o que não achar volta null. */
export async function fetchSource(url: string): Promise<SourceInfo> {
  const platform = detectPlatform(url);
  const info: SourceInfo = { url, platform, title: null, caption: null, author: null, thumbnailUrl: null };

  if (platform === "tiktok") {
    const o = await getJson<OEmbed>(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`);
    if (o) {
      info.caption = o.title?.trim() || null;
      info.author = o.author_name ?? null;
      info.thumbnailUrl = o.thumbnail_url ?? null;
    }
  }

  if (platform === "youtube") {
    const id = youtubeId(url);
    const watch = id ? `https://www.youtube.com/watch?v=${id}` : url;
    const o = await getJson<OEmbed>(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`);
    if (o) {
      info.title = o.title ?? null;
      info.author = o.author_name ?? null;
      info.thumbnailUrl = o.thumbnail_url ?? null;
    }
    const html = await getText(watch);
    if (html) info.caption = parseYouTubeDescription(html) ?? parseMetaTags(html)["og:description"] ?? null;
  }

  if (platform === "instagram" || platform === "outro" || (!info.caption && platform === "tiktok")) {
    const html = await getText(url);
    // Em 12/2026 o oEmbed do TikTok parou de mandar legenda, autor e capa
    const tiktok = html && platform === "tiktok" ? parseTikTokPage(html) : null;
    if (tiktok) {
      info.caption = tiktok.caption;
      info.author = info.author ?? tiktok.author;
      info.thumbnailUrl = info.thumbnailUrl ?? tiktok.cover;
      info.title = info.title ?? headline(tiktok.caption ?? "");
    } else if (html) {
      const meta = parseMetaTags(html);
      const desc = meta["og:description"] ?? meta["description"] ?? meta["twitter:description"] ?? null;
      if (desc) {
        if (platform === "instagram") {
          const c = cleanInstagramDescription(desc);
          info.caption = c.caption;
          info.author = info.author ?? c.author;
          // O og:title repete a legenda inteira
          if (c.author) info.title = headline(c.caption);
        } else info.caption = info.caption ?? desc;
      }
      info.title = info.title ?? meta["og:title"] ?? null;
      info.thumbnailUrl = info.thumbnailUrl ?? meta["og:image"] ?? meta["twitter:image"] ?? null;
    }
  }
  return info;
}
