import "server-only";
import { safeFetch } from "../safe-fetch";
import { decodeEntities } from "../../../supabase/functions/_shared/product/html";
import { candidateSites, foodsFit, nameFits, postOf, postQueries, sameAsPost, sameAuthor, type Post } from "./original";
import { readSite } from "./read-site";
import type { SiteRecipe } from "./site";
import { fetchSource, type SourceInfo } from "./sources";

export type Original =
  | { kind: "site"; url: string; recipe: SiteRecipe; text: string }
  | { kind: "youtube"; url: string; text: string };

/** A busca é uma tentativa a mais: não pode gastar o tempo da leitura */
const TOTAL_MS = 17_000;
const SEARCH_MS = 10_000;

/** Procura a receita escrita no site de quem postou e, se não houver, o mesmo vídeo no canal dele. Nunca lança erro. */
export async function findOriginal(source: SourceInfo): Promise<Original | null> {
  const post = postOf(source);
  if (!post) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), TOTAL_MS); });
  const search = Promise.all([onSite(post).catch(() => null), onYouTube(post).catch(() => null)]).then(([site, video]) => site ?? video);
  return Promise.race([search, late]).finally(() => clearTimeout(timer));
}

/** Busca pública dos sites em WordPress, a mesma que o próprio site oferece a outros programas */
async function searchSite(host: string, query: string): Promise<{ url: string; title: string }[]> {
  try {
    const res = await safeFetch(`https://${host}/wp-json/wp/v2/posts?per_page=10&orderby=relevance&_fields=link,title&search=${encodeURIComponent(query)}`, { maxBytes: 200_000, timeoutMs: SEARCH_MS, accept: "application/json" });
    const rows: unknown = JSON.parse(res.body.toString("utf8"));
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((r: { link?: unknown; title?: { rendered?: unknown } }) => (typeof r?.link === "string" && typeof r.title?.rendered === "string" ? [{ url: r.link, title: decodeEntities(r.title.rendered) }] : []));
  } catch {
    return [];
  }
}

async function onSite(post: Post): Promise<Original | null> {
  const queries = postQueries(post);
  const found = await Promise.all(candidateSites(post).flatMap((s) => queries.map(async (q) => (await searchSite(s.host, q)).map((r) => ({ ...r, cited: s.cited })))));
  const pages = new Map(found.flat().filter((r) => nameFits(r.title, post)).map((r) => [r.url, r]));
  const read = await Promise.all([...pages.values()].slice(0, 4).map(async (r) => ({ ...(await readSite(r.url)), cited: r.cited })));
  const hits = new Map<string, Original>();
  for (const { url, page, cited } of read) {
    // Endereço adivinhado pelo nome do perfil: a página precisa apontar para esse mesmo perfil
    if (page?.recipe && (cited || page.profiles.includes(post.handle)) && sameAsPost(page.recipe, post)) hits.set(url, { kind: "site", url, recipe: page.recipe, text: page.text });
  }
  // Duas receitas que combinam com o post: não dá para saber qual é
  return hits.size === 1 ? [...hits.values()][0] : null;
}

/** Busca oficial do YouTube (100 por dia sem custo). Sem YOUTUBE_API_KEY, fica desligada. */
async function onYouTube(post: Post): Promise<Original | null> {
  const key = process.env.YOUTUBE_API_KEY;
  const query = postQueries(post)[0];
  if (!key || !query) return null;
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=10&q=${encodeURIComponent(`${query} ${post.author ?? post.handle}`)}`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(SEARCH_MS) });
  if (!res.ok) return null;
  const { items = [] } = (await res.json()) as { items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }[] };
  const hit = items.find((i) => i.id?.videoId && sameAuthor(decodeEntities(i.snippet?.channelTitle ?? ""), post) && nameFits(decodeEntities(i.snippet?.title ?? ""), post));
  if (!hit) return null;
  const url = `https://www.youtube.com/watch?v=${hit.id!.videoId}`;
  const video = await fetchSource(url);
  const text = `${decodeEntities(hit.snippet!.title!)}\n${video.caption ?? ""}`;
  return foodsFit(text, post) ? { kind: "youtube", url, text } : null;
}
