/**
 * Post sem a receita na legenda: reconhecer a mesma receita no site ou no canal de quem postou.
 * Só funções puras. Na dúvida a resposta é "não é a mesma": receita parecida de outra pessoa não serve.
 */
import { NOT_RECIPE_HOSTS, sameRecipe, words, type SiteRecipe } from "./site";
import { detectPlatform, type SourceInfo } from "./sources";

const list = (s: string) => new Set(s.split(" "));
/** Ingredientes que dão nome ou cara a uma receita (sem acento, no singular) */
const FOODS = list(
  "abacate abacaxi abobora abobrinha acai alho alcaparra alface ameixa amendoa amendoim arroz atum aveia azeitona bacalhau bacon banana batata baunilha berinjela beterraba brocolis cacau cafe calabresa camarao canela caramelo carne castanha cebola cenoura cereja chocolate chuchu coco cogumelo costela couve cream cupuacu damasco ervilha espinafre feijao figado figo framboesa frango fuba gengibre gergelim goiabada gorgonzola granola iogurte jaca laranja leite lentilha limao linguica lombo maca macarrao mandioca mandioquinha manga manjericao maracuja mel melancia milho mirtilo morango mostarda mussarela nozes ovo palmito parmesao peixe pepino pera peru pessego pimentao pinhao pipoca pistache polvilho presunto queijo quiabo quinoa repolho ricota rucula salmao salsicha sardinha soja tapioca tilapia tofu tomate trigo uva vinho",
);
const DISHES = list(
  "almondega bala barrinha biscoito bolinho bolo bombom brigadeiro brownie caldo calda carpaccio ceviche cheesecake cookie coxinha creme crepe cupcake empada empadao esfiha estrogonofe farofa focaccia geleia hamburguer lasanha macarronada maionese molho moqueca mousse muffin nhoque omelete panqueca pao pastel pate pave petit pizza pudim pure quiche rabanada risoto rocambole salada sanduiche smoothie sopa sorvete strogonoff suco sushi tarte torrada torta trufa vitamina waffle",
);

/** "Morangos" → "morango", "limões" → "limao" (o texto já chega sem acento) */
const singular = (w: string) => (FOODS.has(w) || DISHES.has(w) ? w : w.endsWith("oes") || w.endsWith("aes") ? `${w.slice(0, -3)}ao` : w.endsWith("ns") ? `${w.slice(0, -2)}m` : w.replace(/s$/, ""));
const pick = (text: string, from: Set<string>) => new Set(words(text).map(singular).filter((w) => from.has(w)));

/** Legenda sem hashtags, perfis marcados e links: sobra o que descreve a receita */
const plain = (caption: string) => caption.replace(/https?:\/\/\S+|[#@][\p{L}\p{N}_.]+/gu, " ");

export type Post = { handle: string; author: string | null; caption: string };

/** Quem postou, pelo endereço (TikTok) ou pela legenda (Instagram) */
export function postOf(source: SourceInfo): Post | null {
  const handle = source.platform === "tiktok" ? source.url.match(/tiktok\.com\/@([\w.]+)/i)?.[1] : source.platform === "instagram" ? source.author : null;
  return handle && source.caption ? { handle: handle.toLowerCase(), author: source.author, caption: source.caption } : null;
}

/** Sites a consultar: os escritos na legenda e o endereço com o nome do perfil (@guiadacozinha → guiadacozinha.com.br) */
export function candidateSites(post: Post): { host: string; /** O próprio post indica o site */ cited: boolean }[] {
  const cited = new Set<string>();
  for (const m of post.caption.matchAll(/(?<![@\w.-])(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com\.br|blog\.br|art\.br|com|net|org|blog))(?![\w.]*@|\w|-)/gi)) {
    const host = m[1].toLowerCase();
    if (!NOT_RECIPE_HOSTS.test(host) && detectPlatform(`https://${host}`) === "outro") cited.add(host);
  }
  const label = post.handle.replace(/[._]/g, "");
  const names = [label, label.replace(/(?:blog|receitas?|oficial)$/, "")].filter((n) => n.length >= 5);
  const guessed = [...new Set(names)].flatMap((n) => [`${n}.com.br`, `${n}.com`]).filter((h) => !cited.has(h) && !cited.has(`www.${h}`));
  return [...[...cited].slice(0, 2).map((host) => ({ host, cited: true })), ...guessed.map((host) => ({ host, cited: false }))];
}

/** O que procurar: o prato e os ingredientes citados e, se der outra coisa, as primeiras palavras do post */
export function postQueries(post: Post): string[] {
  const text = plain(post.caption);
  const main = [...[...pick(text.slice(0, 400), DISHES)].slice(0, 1), ...[...pick(text.slice(0, 400), FOODS)].slice(0, 2)].join(" ");
  const first = words(text.split("\n").find((l) => words(l).length) ?? "").slice(0, 4).join(" ");
  return [...new Set([main, first])].filter((q) => q.length >= 4);
}

/** O nome achado combina com o post, e não traz prato nem ingrediente que o post não cita */
export function nameFits(name: string, post: Post): boolean {
  const text = plain(post.caption);
  const said = new Set([...pick(text, FOODS), ...pick(text, DISHES)]);
  return sameRecipe(name, text) && [...pick(name, FOODS), ...pick(name, DISHES)].every((w) => said.has(w));
}

/** Todo ingrediente citado no post está na receita achada. Post que não cita nenhum não dá para conferir: não serve. */
export function foodsFit(recipeText: string, post: Post): boolean {
  const said = pick(plain(post.caption), FOODS);
  const has = pick(recipeText, FOODS);
  return said.size > 0 && [...said].every((w) => has.has(w));
}

export function sameAsPost(recipe: SiteRecipe, post: Post): boolean {
  return recipe.ingredients.length >= 2 && recipe.steps.length > 0 && nameFits(recipe.name, post) && foodsFit(recipe.ingredients.join("\n"), post);
}

const letters = (s: string) => s.normalize("NFD").replace(/[^a-z0-9]/gi, "").toLowerCase();

/** O canal do YouTube é de quem postou? Compara com o perfil e com o nome, sem espaços nem acentos. */
export function sameAuthor(channel: string, post: Post): boolean {
  const c = letters(channel);
  return c.length >= 5 && [post.handle, post.author ?? ""].some((n) => letters(n) === c);
}
