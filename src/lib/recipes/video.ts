/**
 * Vídeo da receita. O app não copia o vídeo: mostra o player oficial (ou o arquivo) de onde ele está publicado.
 * Só endereços reconhecidos viram player; nada vindo do site é aberto como está.
 */
import type { Recipe } from "../types";
import { youtubeId } from "./sources";

export type VideoPlayer = {
  /** "link": o dono não libera o player fora do site dele; mostramos a capa e abrimos lá */
  kind: "iframe" | "file" | "link";
  /** Endereço do player ou do arquivo */
  src: string;
  /** Endereço para guardar e para abrir fora do app */
  url: string;
  name: string;
  vertical: boolean;
};

const ID = /^[\w-]{3,40}$/;

export function videoPlayer(raw: string | null | undefined): VideoPlayer | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw.trim().replace(/^\/\//, "https://").replace(/^http:/i, "https:"));
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
    const id = ["embed", "live", "v"].includes(parts[0]) ? parts[1] : youtubeId(u.toString());
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    const vertical = parts[0] === "shorts";
    return { kind: "iframe", src: `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1`, url: vertical ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`, name: "YouTube", vertical };
  }
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    const id = u.pathname.match(/\/(?:video|v|embed(?:\/v\d)?|player\/v1)\/(\d{8,25})/)?.[1];
    return id ? { kind: "iframe", src: `https://www.tiktok.com/player/v1/${id}?rel=0&description=0`, url: u.origin + u.pathname, name: "TikTok", vertical: true } : null;
  }
  if (host === "instagram.com") {
    const id = u.pathname.match(/\/(?:p|reels?|tv)\/([\w-]{5,40})/)?.[1];
    return id ? { kind: "iframe", src: `https://www.instagram.com/p/${id}/embed/`, url: `https://www.instagram.com/reel/${id}/`, name: "Instagram", vertical: true } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = parts.find((p) => /^\d{5,12}$/.test(p));
    return id ? { kind: "iframe", src: `https://player.vimeo.com/video/${id}?dnt=1`, url: `https://vimeo.com/${id}`, name: "Vimeo", vertical: false } : null;
  }
  if (host === "dai.ly" || host === "dailymotion.com" || host === "geo.dailymotion.com") {
    const id = u.searchParams.get("video") ?? (host === "dai.ly" ? parts[0] : parts[parts.indexOf("video") + 1]);
    return id && /^[a-z0-9]{5,12}$/i.test(id) && (host !== "dailymotion.com" || parts.includes("video"))
      ? { kind: "link", src: `https://www.dailymotion.com/video/${id}`, url: `https://www.dailymotion.com/video/${id}`, name: "Dailymotion", vertical: false }
      : null;
  }
  if (/\.(mp4|m4v|webm)$/i.test(u.pathname) && u.toString().length <= 600) {
    return { kind: "file", src: u.toString(), url: u.toString(), name: "site da receita", vertical: false };
  }
  return null;
}

/** Vídeo guardado na receita ou, sem ele, o próprio post de onde ela veio */
export const recipeVideo = (r: Pick<Recipe, "video_url" | "source_url">): VideoPlayer | null => videoPlayer(r.video_url) ?? videoPlayer(r.source_url);

/** Entra em "Vídeos salvos": tem vídeo, ou é um post de rede social (link curto que não vira player) */
export const hasVideo = (r: Pick<Recipe, "video_url" | "source_url" | "source_platform">): boolean =>
  !!recipeVideo(r) || (!!r.source_url && ["instagram", "tiktok", "youtube"].includes(r.source_platform ?? ""));

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, "i"))?.[1]?.replace(/&amp;/g, "&") ?? null;

/** Players embutidos na página, na ordem em que aparecem. Pode ser vídeo de outro assunto: quem chama confere o título. */
export function embeddedVideos(html: string, max = 4): string[] {
  const out = new Set<string>();
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, " ");
  for (const [tag] of body.matchAll(/<(?:iframe|lite-youtube|video|source|div|amp-youtube)\b[^>]*>/gi)) {
    const isMedia = /^<(iframe|video|source)/i.test(tag);
    const found: (string | null)[] = isMedia ? ["src", "data-src", "data-lazy-src", "data-litespeed-src"].map((a) => attr(tag, a)) : [];
    if (/^<(lite|amp)-youtube/i.test(tag)) found.push(`https://www.youtube.com/watch?v=${attr(tag, "videoid") ?? attr(tag, "data-videoid")}`);
    // Player do grupo Webedia (TudoGostoso): <div data-video-id="x84239d" data-player-provider="dm">
    const id = attr(tag, "data-video-id");
    const provider = attr(tag, "data-player-provider");
    if (id && ID.test(id) && provider === "dm") found.push(`https://www.dailymotion.com/video/${id}`);
    if (id && ID.test(id) && (provider === "yt" || provider === "youtube")) found.push(`https://www.youtube.com/watch?v=${id}`);
    for (const f of found) {
      const p = videoPlayer(f);
      if (p && p.kind !== "file") out.add(p.url);
    }
    if (out.size >= max) break;
  }
  return [...out];
}

/** Endereço oficial que diz o título do vídeo (e falha se ele não pode ser exibido fora do site) */
export function oembedUrl(url: string): string | null {
  const p = videoPlayer(url);
  const q = encodeURIComponent(p?.url ?? "");
  if (p?.name === "YouTube") return `https://www.youtube.com/oembed?format=json&url=${q}`;
  if (p?.name === "Dailymotion") return `https://www.dailymotion.com/services/oembed?format=json&url=${q}`;
  if (p?.name === "Vimeo") return `https://vimeo.com/api/oembed.json?url=${q}`;
  return null;
}
