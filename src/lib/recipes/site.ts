/**
 * Leitura de receita em sites comuns: dados estruturados (schema.org/Recipe) ou, sem eles, o texto da página.
 * Só funções puras (sem rede), para dar para testar com páginas guardadas.
 */
import { decodeEntities, parseMetaTags } from "../../../supabase/functions/_shared/product/html";
import { UNITS } from "../grocery";
import type { RecipeDraft } from "./extract";
import { detectPlatform } from "./sources";
import { embeddedVideos, videoPlayer } from "./video";

export type SiteRecipe = {
  name: string;
  author: string | null;
  image: string | null;
  servings: number | null;
  minutes: number | null;
  ingredients: string[];
  steps: string[];
  /** Vídeo declarado pelo site como sendo desta receita */
  video: string | null;
};

export type SitePage = { /** Perfis do Instagram e do TikTok citados na página (sem @) */ profiles: string[]; /** Players soltos na página: podem ser de outra receita */ videos: string[]; recipe: SiteRecipe | null; title: string | null; image: string | null; text: string };

const MARKS: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", uml: "\u0308", cedil: "\u0327" };
const NAMED: Record<string, string> = { frac12: "½", frac14: "¼", frac34: "¾", deg: "°", ordm: "º", ordf: "ª", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

/** Entidades comuns em páginas brasileiras (&ccedil;, &atilde;, &frac12;) além das básicas */
const entities = (s: string) =>
  decodeEntities(
    s
      .replace(/&([a-z])(acute|grave|circ|tilde|uml|cedil);/gi, (_, l: string, m: string) => (l + MARKS[m.toLowerCase()]).normalize("NFC"))
      .replace(/&(\w+);/g, (m, n: string) => NAMED[n] ?? m),
  );

/** Tira tags e entidades (algumas páginas codificam duas vezes) */
const clean = (v: unknown): string =>
  typeof v === "string" || typeof v === "number"
    ? entities(entities(String(v)).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
    : "";

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const isType = (o: Json, t: string) => asList(o["@type"]).some((x) => typeof x === "string" && x.replace(/^.*[/:]/, "") === t);

function findRecipe(v: unknown, depth = 0): Json | null {
  if (depth > 8) return null;
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = findRecipe(x, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (!isObj(v)) return null;
  if (isType(v, "Recipe") && (v.recipeIngredient ?? v.ingredients ?? v.recipeInstructions)) return v;
  for (const x of Object.values(v)) {
    if (x && typeof x === "object") {
      const r = findRecipe(x, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

/** "PT1H30M" → 90 */
export function isoMinutes(v: unknown): number | null {
  const m = typeof v === "string" ? v.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:\d+(?:\.\d+)?S)?)?$/i) : null;
  if (!m) return null;
  const n = Math.round(Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
  return n >= 1 && n <= 2880 ? n : null;
}

/** Texto com quebras (<br>, <p>, \n) em linhas limpas */
const lines = (s: string) =>
  entities(s).replace(/<\s*(?:br|\/p|\/li|\/div)\b[^>]*>/gi, "\n").split(/\n+/).map(clean).filter(Boolean);

function stepsOf(v: unknown, depth = 0): string[] {
  if (depth > 5) return [];
  if (typeof v === "string") return lines(v);
  if (Array.isArray(v)) return v.flatMap((x) => stepsOf(x, depth + 1));
  if (!isObj(v)) return [];
  if (v.itemListElement) return stepsOf(v.itemListElement, depth + 1);
  return stepsOf(v.text ?? v.name, depth + 1);
}

function imageOf(v: unknown): string | null {
  for (const x of asList(v)) {
    const u = typeof x === "string" ? x : isObj(x) ? (x.url ?? x.contentUrl) : null;
    if (typeof u === "string" && u) return u;
  }
  return null;
}

/** VideoObject da receita: o player vem antes do arquivo, que costuma expirar */
function videoOf(v: unknown): string | null {
  for (const x of asList(v)) {
    const urls = isObj(x) ? [x.embedUrl, x.contentUrl, x.url, x["@id"]] : [x];
    for (const u of urls) {
      const p = typeof u === "string" ? videoPlayer(entities(u)) : null;
      if (p) return p.url;
    }
  }
  return null;
}

const nameOf = (v: unknown): string | null => {
  const x = asList(v)[0];
  return clean(isObj(x) ? x.name : x) || null;
};

export function parseRecipeJsonLd(html: string): SiteRecipe | null {
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json: unknown;
    try {
      // Quebras de linha soltas dentro dos textos são comuns e invalidam o JSON
      json = JSON.parse(m[1].replace(/^\s*<!--|-->\s*$/g, "").replace(/[\u0000-\u001f]+/g, " "));
    } catch {
      continue;
    }
    const r = findRecipe(json);
    if (!r) continue;
    const ingredients = asList(r.recipeIngredient ?? r.ingredients).flatMap((x) => (typeof x === "string" ? lines(x) : []));
    const steps = stepsOf(r.recipeInstructions);
    const name = clean(r.name);
    if (!name || (!ingredients.length && !steps.length)) continue;
    const servings = Number(asList(r.recipeYield).map(clean).join(" ").match(/\d+/)?.[0]);
    const parts = [isoMinutes(r.prepTime), isoMinutes(r.cookTime)].filter((n): n is number => n != null);
    return {
      name,
      author: nameOf(r.author),
      image: imageOf(r.image),
      servings: servings >= 1 && servings <= 100 ? servings : null,
      minutes: isoMinutes(r.totalTime) ?? (parts.length ? parts.reduce((a, b) => a + b, 0) : null),
      ingredients,
      steps,
      video: videoOf(r.video),
    };
  }
  return null;
}

/** Texto visível da página, começando um pouco antes de "Ingredientes" quando a página é longa */
export function pageText(html: string, max = 10000): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|footer|form|aside|template|iframe|select)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(?:br|\/?(?:p|li|div|h[1-6]|tr|ul|ol|section|article))\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  const text = entities(body).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  if (text.length <= max) return text;
  // O título costuma vir antes; "Ingredientes" sozinho na linha é o começo da receita
  const at = text.search(/^\s*(ingredientes|ingredients)\b.{0,20}$/im);
  const start = Math.max(0, at - 1500);
  return text.slice(start, start + max);
}

const profilesOf = (html: string) => [...new Set([...html.matchAll(/(?:instagram\.com|tiktok\.com)(?:\\?\/)@?([\w.]+)/gi)].map((m) => m[1].toLowerCase()))];

export function parseSite(html: string): SitePage {
  const meta = parseMetaTags(html);
  const recipe = parseRecipeJsonLd(html);
  const title = recipe?.name ?? (clean(meta["og:title"] ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || null);
  return { recipe, title, image: recipe?.image ?? meta["og:image"] ?? meta["twitter:image"] ?? null, text: recipe ? recipeText(recipe) : pageText(html), videos: embeddedVideos(html), profiles: profilesOf(html) };
}

/** Receita do site em texto corrido: é o que a IA lê e o que fica guardado como original */
export function recipeText(r: SiteRecipe): string {
  return [
    r.name,
    r.servings ? `Rendimento: ${r.servings} porções` : "",
    r.minutes ? `Tempo total: ${r.minutes} minutos` : "",
    r.ingredients.length ? `Ingredientes:\n${r.ingredients.map((i) => `- ${i}`).join("\n")}` : "",
    r.steps.length ? `Modo de preparo:\n${r.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

const VULGAR: Record<string, string> = { "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8" };
const HOME_UNITS = /^((?:colher(?:es)?|col\.?)\s*(?:\(?\s*(?:de\s+)?(?:sopa|chá|cha|café|sobremesa)\s*\)?)|x[ií]caras?(?:\s*\(?\s*(?:de\s+)?chá\s*\)?(?!\w))?|copos?|dentes?|pitadas?|fatias?|ramos?|folhas?|potes?|tabletes?|envelopes?|sach[êe]s?)(?=\s|$)/i;

/** Separa "1 e 1/2 xícara (chá) de farinha" em quantidade, unidade e item. Reserva para quando a IA não responde. */
export function parseIngredientLine(raw: string): { quantity: number | null; unit: string | null; item: string } {
  const text = raw.replace(/(\d)?\s*([½¼¾⅓⅔⅛])/g, (_, d: string | undefined, f: string) => `${d ? `${d} ` : ""}${VULGAR[f]}`).replace(/^mei[ao]\s+/i, "1/2 ").replace(/\s+/g, " ").trim();
  const frac = (s: string) => {
    const [a, b] = s.split("/").map(Number);
    return b ? a / b : NaN;
  };
  let quantity: number | null = null;
  let rest = text;
  const mixed = text.match(/^(\d+)\s*(?:e\s+|\s)(\d\/\d)(?!\d)\s*/);
  const simple = text.match(/^(\d+\/\d+)\s*|^(\d+(?:[.,]\d+)?)\s*/);
  if (mixed) {
    quantity = Number(mixed[1]) + frac(mixed[2]);
    rest = text.slice(mixed[0].length);
  } else if (simple) {
    // "1.000 g" é mil; "1.5" é um e meio
    const n = simple[2]?.match(/^\d{1,3}\.\d{3}$/) ? simple[2].replace(".", "") : simple[2]?.replace(",", ".");
    quantity = simple[1] ? frac(simple[1]) : Number(n);
    rest = text.slice(simple[0].length);
  }
  // Faixa ("2 a 3 dentes", "2-3 ovos") ou "1 1/2 a 2": sem quantidade certa, a linha fica como está
  if (quantity == null || !Number.isFinite(quantity) || /^(?:a|ou|-|–|x)\s*\d/i.test(rest)) return { quantity: null, unit: null, item: text };
  let unit: string | null = null;
  const home = rest.match(HOME_UNITS);
  if (home) {
    unit = home[1].replace(/[()]/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
      .replace(/^(?:colheres|colher|col\.?)\s*(?:de\s+)?/, "colher de ").replace(/^x[ií]caras?.*/, "xícara").replace(/^(copo|dente|pitada|fatia|ramo|folha|pote|tablete|envelope|sach[êe])s$/, "$1");
    rest = rest.slice(home[0].length);
  } else {
    const w = rest.match(/^([a-zçúã]+)\.?(?=\s|$)/i);
    const known = w ? UNITS[w[1].toLowerCase()] : undefined;
    if (w && known) {
      unit = known;
      rest = rest.slice(w[0].length);
    }
  }
  const item = rest.replace(/^\s*(?:de|do|da)\s+/i, "").trim();
  return item ? { quantity: Math.round(quantity * 1000) / 1000, unit, item } : { quantity: null, unit: null, item: text };
}

/** Receita montada direto dos dados do site, sem IA (IA desligada, sem cota ou fora do ar) */
export function siteDraft(r: SiteRecipe): RecipeDraft {
  let section: string | null = null;
  return {
    is_recipe: true,
    title: r.name.slice(0, 160),
    servings: r.servings,
    total_minutes: r.minutes,
    ingredients: r.ingredients.flatMap((line) => {
      // "Para a massa:" no meio da lista é o nome da parte, não um ingrediente
      const head = line.trim().match(/^(?:para\s+)?(?:[oa]s?\s+)?([^\d:]{2,60}):$/i)?.[1];
      if (head) {
        section = head.charAt(0).toUpperCase() + head.slice(1);
        return [];
      }
      const p = parseIngredientLine(line);
      return [{ ...p, item: p.item.slice(0, 120), note: null, section, used_in: [], uncertain: p.quantity == null && /\d/.test(line) }];
    }),
    steps: r.steps,
    tips: [],
    tags: [],
    category: null,
    uncertain_fields: [],
  };
}

const AMOUNT = /(?:\d|[½¼¾⅓⅔])\s*(?:kg|g|gr|gramas?|ml|l|litros?|x[ií]c|colher|col\.|copos?|latas?|dentes?|ovos?|un|cups?|tbsp|tsp|oz)/gi;

/** O texto do post já traz a receita (quantidades e preparo)? Se sim, não é preciso procurar em outro lugar. */
export function looksComplete(text: string): boolean {
  return (text.match(AMOUNT)?.length ?? 0) >= 3 && /preparo|como fazer|mistur|asse\b|assar|coz(?:inhe|er|ido)|bata\b|refog|forno|instru|directions|method|bake|mix\b/i.test(text);
}

export const NOT_RECIPE_HOSTS = /(?:^|\.)(?:facebook|fb|threads|twitter|x|whatsapp|wa|t|spotify|amazon|amzn|shopee|mercadolivre|magazineluiza|linktr|hotmart|pinterest|patreon|discord|google|apple)\.(?:com(?:\.br)?|me|to|ee|net|gg|link|co)$/i;

/** Links do post que podem levar à receita escrita (sem redes sociais nem lojas) */
export function captionLinks(text: string, max = 3): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    try {
      const u = new URL(m[0].replace(/[).,;!?]+$/, ""));
      if (detectPlatform(u.toString()) === "outro" && !NOT_RECIPE_HOSTS.test(u.hostname) && (u.pathname !== "/" || u.search)) out.add(u.toString());
    } catch {}
    if (out.size >= max) break;
  }
  return [...out];
}

const STOP = new Set(["receita", "recipe", "com", "sem", "para", "the", "and", "with", "como", "fazer", "mais", "melhor", "facil", "simples", "rapido", "rapida", "caseiro", "caseira"]);
export const words = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));

/** A receita do site é a mesma do post? Evita aceitar outra receita que só foi citada. */
export function sameRecipe(siteName: string, postText: string): boolean {
  const name = [...new Set(words(siteName))];
  const post = new Set(words(postText));
  return name.length > 0 && name.filter((w) => post.has(w)).length / name.length >= 0.6;
}
