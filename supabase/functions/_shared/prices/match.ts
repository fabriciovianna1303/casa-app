// Dois produtos de lojas diferentes são o mesmo? Idêntico, similar (com os motivos) ou incompatível.
// Idêntico: mesmo código de barras; sem ele, mesma marca, mesmo tamanho e nenhuma característica diferente no nome.
// Na dúvida (uma loja diz algo que a outra não diz), é similar, nunca idêntico.
// Código puro (Deno da Edge Function, navegador e Node dos testes).
import { fullName, matchesQuery, words } from "./pick.ts";
import { packText, parsePack, plain, type Pack } from "./units.ts";

/** O que se sabe de um produto para comparar. */
export type Described = {
  name: string;
  brand?: string | null;
  pack?: Pack | null;
  ean?: string | null;
  /** Comprado por peso: o tamanho do pacote não é diferença. */
  byWeight?: boolean;
};

export type Difference = { kind: "marca" | "tamanho" | "versao" | "codigo" | "estimado"; text: string };
export type Match =
  | { level: "identical"; differences: []; distance: 0 }
  | { level: "similar"; differences: Difference[]; distance: number }
  | { level: "incompatible"; differences: Difference[]; distance: number };

/** Fora do dobro (ou da metade) do tamanho, o preço por kg ou litro já não é comparável: é compra de atacado contra avulsa. */
export const MAX_SIZE_RATIO = 2;
const SAME_SIZE = 0.01;
/** Saco fechado acima disto (g) é compra de atacado, mesmo do que se vende por peso. */
const MAX_WEIGHT_PACK = 5000;
/** Marca, tamanho e versão diferentes ao mesmo tempo: já é outro produto. */
const MAX_DISTANCE = 3;

// ---------- Como a loja vende (peso, unidade) ----------

/** "Banana Prata Quilo", "Lombo Preço por quilo", "a granel": preço do kg (sem número antes do kg). */
export function soldByKg(name: string): boolean {
  const n = plain(name);
  return (/\bgranel\b/.test(n) && !parsePack(name)) || (/\b(kg|quilo|kilo)\b/.test(n) && !/\d\s*(kg|quilo|kilo)\b/.test(n));
}
/** "Banana Prata Unidade": preço de uma unidade (sem peso). */
export function soldByUnit(name: string): boolean {
  const n = plain(name);
  return /\b(unidade|unid|un)\b/.test(n) && !/\d\s*(unidades|unidade|unid|un)\b/.test(n);
}

/** Peso médio de uma unidade (g), para estimar o preço do kg de frutas e legumes vendidos por unidade. */
const UNIT_WEIGHT_G: [string, number][] = [
  ["banana nanica", 150], ["banana prata", 125], ["banana maca", 100], ["banana", 125], ["maca", 150], ["laranja", 200], ["limao", 100],
  ["tomate grape", 12], ["tomate cereja", 12], ["tomate", 130], ["cebola roxa", 150], ["cebola", 150], ["batata doce", 250], ["batata", 170],
  ["cenoura", 120], ["pepino", 250], ["abobrinha", 250], ["berinjela", 300], ["pimentao", 150], ["mamao papaya", 450], ["mamao formosa", 1500],
  ["mamao", 1000], ["manga", 400], ["abacate", 450], ["pera", 180], ["kiwi", 80], ["melao", 1500], ["melancia", 8000], ["abacaxi", 1500],
  ["beterraba", 150], ["chuchu", 300], ["coco", 600], ["goiaba", 150], ["maracuja", 150], ["tangerina", 150], ["mexerica", 150], ["caqui", 180],
];
export function unitWeightG(product: string): number | null {
  const p = words(product).join(" ");
  // Só o produto fresco: "extrato de tomate" e "coco ralado" não são vendidos por unidade
  return UNIT_WEIGHT_G.find(([k]) => p === k || p.startsWith(`${k} `))?.[1] ?? null;
}
const PROCESSED = /\b(palha|ralad[oa]|chips|suco|extrato|molho|doce de|congelad[oa]|po|seco|passas?)\b/;
/** Hortifrúti: não tem marca que importe e o preço justo é o do kg. */
const isProduce = (product: string) => (unitWeightG(product) != null || /^(alho|mandioquinha|gengibre|inhame|mandioca|repolho)\b/.test(plain(product))) && !PROCESSED.test(plain(product));

/** Folhas, frutas e legumes, também os vendidos por maço: a marca é a do produtor e muda de loja para loja. */
export const isFresh = (product: string) => isProduce(product) || FRESH.test(plain(product));

/** Tamanho para fazer conta: o da embalagem, 1 kg quando o preço é do kg, ou o peso médio de uma unidade (estimado). */
export function effectivePack(p: Described, product: string): { pack: Pack | null; estimated: boolean } {
  const pack = p.pack ?? parsePack(p.name);
  const unitG = isProduce(product) ? unitWeightG(product) : null;
  if (pack && !(unitG && pack.unit === "un")) return { pack, estimated: false };
  if (soldByKg(p.name)) return { pack: { qty: 1000, unit: "g" }, estimated: false };
  if (unitG && (soldByUnit(p.name) || pack?.unit === "un")) return { pack: { qty: unitG * (pack?.unit === "un" ? pack.qty : 1), unit: "g" }, estimated: true };
  return { pack, estimated: false };
}

// ---------- Outro produto com o mesmo nome ----------

/** Hortifrúti já preparado: paga-se o serviço, não dá para comparar com o inteiro. */
const PREPARED = /\b(cubos?|cubinhos|rodelas?|tiras|pedacos|fatiad[ao]s?|picad[ao]s?|cortad[ao]s?|descascad[ao]s?|ralad[ao]s?|cozid[ao]s?|congelad[ao]s?|vapor)\b/;
const FRESH = /^(abobora|acelga|alface|brocolis|couve|espinafre|melao|melancia|repolho|rucula|vagem)\b/;
/**
 * Palavra que muda o produto, por item: "batata" não é batata-doce nem yacon; "alho" não é alho-poró. Vale quando o item não
 * a pede. Variedade do mesmo produto (batata asterix, manga palmer, laranja pera) não entra aqui: é só característica.
 */
const OTHER_PRODUCT: [RegExp, RegExp][] = [
  [/^batata\b/, /\b(doce|baroa|yacon|palha|frit[ao]s?|rustica|aperitivo|congelad[ao]|pre ?frita|chips|noisette|smiles?|palito|ondulada|pure|salsa)\b/],
  [/^alho\b/, /\b(poro|porro|po|frito|granulado|pasta|triturado|picado|negro|oleo)\b/],
  [/^cebola\b/, /\b(po|frita|crispy|flocos|conserva)\b/],
  [/^tomate\b/, /\b(grape|cereja|seco|pelado|molho|extrato|polpa|po)\b/],
  [/^(cenoura|mandioquinha|beterraba|mandioca)\b/, /\b(cozid[ao]|vapor|congelad[ao]|ralad[ao]|palito|chips)\b/],
  [/^(banana|manga|coco|limao|laranja|maca|abacaxi)\b/, /\b(passa|chips|suco|polpa|congelad[ao]|desidratad[ao]|agua|ralado|doce)\b/],
  [/^banana\b/, /\b(terra|bananada)\b/],
  [/^cenoura\b/, /\b(baby|snack)\b/],
  [/^limao\b/, /\b(siciliano)\b/],
  [/^laranja\b/, /\b(kinkan)\b/],
  [/^couve\b/, /\b(flor|bruxelas|chinesa)\b/],
  [/^pepino\b/, /\b(conserva|picles)\b/],
  [/^pimenta\b/, /\b(pimentao)\b/],
  [/^arroz\b/, /\b(parboilizado|integral|arboreo|carnaroli|japones|momiji|sushi|basmati|jasmine?|negro|vermelho|selvagem)\b/],
  [/^sal\b/, /\b(light|hipossodico|gross[ao]|parrilla|churrasco|himalaia|rosa|negro|defumado|temperado|flor|frutas?|amargo|banho|pets?)\b/],
  [/^leite\b/, /\b(condensado|po|coco|fermentado|creme|rosas|soja|amendoas?|castanhas?|hidratante|magnesia)\b/],
  [/^(shampoo|condicionador)\b/, /\b(infantil|kids|baby|bebe|pet|caes|cachorros?|gatos?|cavalo|seco)\b/],
  [/^creme\b(?!.*\bdental\b)/, /\b(dental|barbear)\b/],
  [/^milho\b/, /\b(pipoca|canjica|farinha|amido)\b/],
  [/^canela\b/, /\b(pau|casca|rama)\b/],
  [/^lombo\b/, /\b(salgado|defumado|canadense|empanado)\b/],
  [/^macarrao\b/, /\b(instantaneo|lamen)\b/],
  [/^ovos?\b/, /\b(codorna|pascoa|chocolate|po|liquido)\b/],
  // Carne temperada em prato pronto não é a carne
  [/^(patinho|acem|musculo|alcatra|picanha|maminha|fraldinha|contra ?file|coxao|lagarto|cupim)\b/, /\b(pure|desfiad[ao]|escondidinho|lasanha|macarrao|marmita)\b/],
  [/^queijo\b|^mussarela\b/, /\b(bufala|vegan[oa])\b/],
];
/** Nunca é o alimento ou o produto de limpeza procurado, a não ser que o item diga. */
const NEVER = /\b(inseticida|racao|brinquedo|aparelho|suporte|dispenser|porta|fantasia|petisco)\b/;

/** Tipos que não se misturam, mesmo quando o item aceita qualquer um: feijão preto não substitui o carioca. */
const EXCLUSIVE: [RegExp, RegExp][] = [
  [/^feijao\b/, /\b(preto|carioca|branco|fradinho|vermelho|jalo|rosinha|bolinha|azuki)\b/],
];

const spaced = (s: string) => plain(s).replace(/[^a-z0-9+]+/g, " ").trim();
const hits = (re: RegExp, text: string) => [...text.matchAll(new RegExp(re.source, "g"))].map((m) => m[1]);
/** As tabelas de "outro produto" que valem para o item. */
const otherRules = (p: string) => [...OTHER_PRODUCT.filter(([item]) => item.test(p)).map(([, other]) => other), ...(isFresh(p) ? [PREPARED] : [])];

/** O que faz do nome um produto à parte dentro do item ("doce", "cubos"), sem gênero nem plural. */
function kindsOf(name: string, product: string) {
  const [n, p] = [spaced(name), spaced(product)];
  const stems = (res: RegExp[]) => new Set(res.flatMap((re) => hits(re, n)).map((w) => (w.length > 4 ? w.replace(/([ao]s?|s)$/, "") : w)));
  return { other: stems(otherRules(p)), exclusive: stems(EXCLUSIVE.filter(([item]) => item.test(p)).map(([, kind]) => kind)) };
}
type Kinds = ReturnType<typeof kindsOf>;
/** São produtos diferentes? "Batata doce" e "batata" são; "feijão" sem dizer o tipo e "feijão preto" ficam na dúvida (similar). */
function differentKind(a: Kinds, b: Kinds): boolean {
  const apart = (x: Set<string>, y: Set<string>) => ![...x].some((w) => y.has(w));
  return ((a.other.size > 0 || b.other.size > 0) && apart(a.other, b.other)) || (a.exclusive.size > 0 && b.exclusive.size > 0 && apart(a.exclusive, b.exclusive));
}

/** O produto da loja é outra coisa, embora o nome comece igual? */
export function isOtherProduct(name: string, product: string): boolean {
  const n = spaced(name);
  const p = spaced(product);
  const extra = (re: RegExp) => hits(re, n).some((w) => !` ${p} `.includes(` ${w} `));
  if (extra(NEVER)) return true;
  // "Kit 1 fio dental + 1 antisséptico": preço de duas coisas
  if (/\S\s\+\s\S/.test(plain(name)) && !/\bkit\b/.test(p)) return true;
  return otherRules(p).some(extra);
}

// ---------- Características escritas no nome ----------

/** Jeitos diferentes de escrever a mesma coisa viram uma palavra só. */
const PHRASES: [RegExp, string][] = [
  [/\b(zero|sem|s\/|0%?)\s*(de\s+)?lactose\b|\bzero ?lac\b|\blacfree\b/g, " zerolactose "],
  [/\b(zero|sem)\s*(de\s+)?(adicao de\s+)?acucar(es)?\b|\bdiet\b/g, " zeroacucar "],
  [/\b(zero|sem)\s*alcool\b/g, " zeroalcool "],
  [/\bsem sal\b/g, " semsal "], [/\bcom sal\b/g, " comsal "],
  [/\bsem gluten\b/g, " "], [/\bsem amido\b/g, " semamido "],
  [/\bsem osso\b|\bdesossad[ao]\b/g, " semosso "], [/\bcom osso\b/g, " comosso "],
  [/\bsem pele\b/g, " sempele "], [/\bcom pele\b/g, " compele "],
  [/\bsemi\s*desnatado\b/g, " semidesnatado "],
  [/\banti[\s-]+(\w+)/g, " anti$1 "],
  [/\bfolha (simples|dupla|tripla)\b/g, " folha$1 "],
  [/\bhot[\s-]?dog\b/g, " hotdog "], [/\bextra[\s-]?forte\b/g, " extraforte "],
  [/\bextra[\s-]?virgem\b/g, " extravirgem "],
  [/\blongo fino\b|\bagulhinha\b/g, " agulhinha "],
  [/\btahiti\b/g, " taiti "], [/\bspagh?etti\b|\bspaguete\b/g, " espaguete "],
  [/\btorrado e moido\b/g, " po "],
  [/\b(sweet|doce) grape\b/g, " grape "], [/\bpink lady\b/g, " pinklady "], [/\bnaturalmente fresc[ao]\b/g, " "],
  // Nomes regionais do mesmo produto
  [/\b(aipim|macaxeira)\b/g, " mandioca "],
  [/\bflocao\b/g, " flocos "], [/\bfinos? flocos\b|\bflocos finos\b/g, " flocosfinos "],
  // Embalagem e propaganda: não mudam o produto
  [/\btetra ?pac?k\b|\blonga vida\b|\babre facil\b|\bpreco especial\b|\bcom tampa\b|\bem conserva\b|\bleve\s*(mais|\d+|\+)?\s*(pague\s*-?\s*(menos|\d+)?)?/g, " "],
  [/\b\d+%\s*gratis\b|\bedicao limitada\b|\boferta especial\b|\bembalagem economica\b|\bpreco por quilo( na peca)?\b/g, " "],
  [/\baprox(imadamente|\.)?\s*\d+(\s*a\s*\d+)?\s*(unidades|unid|un)?/g, " "],
];
const LABEL: Record<string, string> = {
  zerolactose: "zero lactose", zeroacucar: "zero açúcar", zeroalcool: "sem álcool", semsal: "sem sal", comsal: "com sal", semamido: "sem amido", semosso: "sem osso",
  comosso: "com osso", sempele: "sem pele", compele: "com pele", folhasimples: "folha simples", folhadupla: "folha dupla", folhatripla: "folha tripla",
  hotdog: "hot dog", extraforte: "extra forte", extravirgem: "extra virgem", po: "em pó", flocosfinos: "flocos finos", pinklady: "Pink Lady",
};
/** Embalagem, ligação e palavras que não dizem nada sobre o produto. */
const NEUTRAL = new Set(
  ("de da do das dos com e em para a o as os na no ao p c tipo sabor kg g gr ml l lt un unid unidade unidades quilo kilo granel maco duzia " +
    "pacote pct frasco caixa cx garrafa garrafao pet lata pote sache sachet refil pack squeeze bisnaga bandeja vidro tp copo pouch peca embalagem litro litros ml mililitros gramas conjunto fardo saco rolo rolos tubo cabeca cabecas floss sabores " +
    "economico economica oferta promocao novo nova kit liquido uht resfriado resfriada fresco fresca bovino bovina suino suina roupa roupas t1 n").split(" "),
);

/** Versão comum do produto: não conta como característica a mais. */
const PLAIN = new Set("tradicional original branco agulhinha refinado cristal comsal semidesnatado espaguete ovo semola po folhadupla neutro".split(" "));

type Profile = { brand: string | null; words: Map<string, string>; kinds: Kinds; meters: string | null; pack: Pack | null; estimated: boolean };

/** Marca que a loja usa para "sem marca" ou para o setor dela. */
const NO_BRAND = /^(confy|bandeiras?|atacadao( s a)?|flv|direto do produtor|generico|sem marca|katz|produtor|hortifruti|diversos)$/;
const clean = (s: string) => plain(s).replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const realBrand = (b: string | null | undefined) => {
  const c = clean(b ?? "");
  return c && !NO_BRAND.test(c) ? c : null;
};

function profileOf(d: Described, product: string): Profile {
  let s = ` ${plain(d.name).replace(/['’]/g, "")} `;
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  // "A vácuo": no café é o pó; na carne é só a embalagem
  s = s.replace(/\ba vacuo\b/g, /^cafe\b/.test(plain(product)) ? " po " : " ");
  if (isProduce(product)) s = s.replace(/\binteir[ao]s?\b/g, " ");
  // Metros do papel: 12 rolos de 20 m não são 12 rolos de 30 m
  const meters = s.match(/\b(\d+)\s*(?:m|metros)\b/)?.[1] ?? null;
  const asked = new Set(words(fullName(product)));
  const has = (w: string) => asked.has(w) || asked.has(w.replace(/s$/, "")) || asked.has(`${w}s`);
  // A palavra como está escrita na loja, para mostrar com acento
  const written = new Map(d.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).map((w) => [plain(w), w]));
  const found = new Map<string, string>();
  for (const w of s.replace(/[^a-z0-9%]+/g, " ").split(" ")) {
    if (!w || NEUTRAL.has(w) || has(w)) continue;
    // Números soltos são tamanho ou código da linha; porcentagem é característica ("50% cacau")
    if (/^\d/.test(w) && !w.endsWith("%")) continue;
    const key = w.length > 4 ? w.replace(/s$/, "") : w;
    found.set(key, LABEL[w] ?? written.get(w) ?? w);
  }
  // "70g 3 unidades": não dá para saber se o peso é de uma ou das três; fica dito como diferença
  const pieces = plain(d.name).match(/\d\s*(?:g|ml)\b.*?\b(\d+)\s*(?:unidades|unid|un)\b/);
  if (pieces && Number(pieces[1]) > 1 && !/\baprox/.test(plain(d.name))) found.set("pecas", `${pieces[1]} unidades`);
  return { brand: realBrand(d.brand), words: found, kinds: kindsOf(d.name, product), meters, ...effectivePack(d, product) };
}

/** Comparador de um item da lista: guarda o que já leu de cada produto (a escolha compara todos com todos). */
export function matcher(product: string) {
  const cache = new Map<Described, Profile>();
  const profile = (d: Described) => {
    let p = cache.get(d);
    if (!p) cache.set(d, (p = profileOf(d, product)));
    return p;
  };
  const produce = isProduce(product);

  /** `other` comparado com a `base`. As diferenças são ditas do ponto de vista de `other`. */
  function compare(base: Described, other: Described): Match {
    const a = profile(base);
    const b = profile(other);
    const differences: Difference[] = [];
    let distance = 0;
    const add = (kind: Difference["kind"], text: string, weight: number) => {
      differences.push({ kind, text });
      distance += weight;
    };
    const incompatible = (kind: Difference["kind"], text: string): Match => ({ level: "incompatible", differences: [{ kind, text }], distance: Infinity });

    // Tamanho: sem ele nos dois lados, ou em medidas diferentes, não há conta justa
    if (!a.pack !== !b.pack) return incompatible("tamanho", "tamanho não informado");
    if (a.pack && b.pack && a.pack.unit !== b.pack.unit) return incompatible("tamanho", `vendido em outra medida (${packText(b.pack)})`);
    if (a.meters && b.meters && a.meters !== b.meters) return incompatible("tamanho", `rolo de ${b.meters} m em vez de ${a.meters} m`);

    const sameCode = !!base.ean && base.ean === other.ean;
    if (sameCode && !b.estimated) return { level: "identical", differences: [], distance: 0 };

    if (differentKind(a.kinds, b.kinds)) return incompatible("versao", "outro produto com nome parecido");

    // Marca
    const nameHas = (d: Described, brand: string) => ` ${clean(d.name)} `.includes(` ${brand} `);
    const sameBrand = !!a.brand && !!b.brand && (a.brand === b.brand || a.brand.replace(/ /g, "") === b.brand.replace(/ /g, "") || a.brand.startsWith(`${b.brand} `) || b.brand.startsWith(`${a.brand} `));
    const brandOk = sameBrand || (!!a.brand && nameHas(other, a.brand)) || (!!b.brand && nameHas(base, b.brand));
    if (!brandOk && !(produce && (!a.brand || !b.brand))) {
      if (a.brand && b.brand) add("marca", `marca ${other.brand} em vez de ${base.brand}`, 1);
      else add("marca", b.brand ? `marca ${other.brand}; a outra loja não informa` : "marca não informada", 1);
    }

    // Tamanho: o kg do hortifrúti e o vendido por peso valem em qualquer pacote
    if (a.pack && b.pack) {
      const ratio = Math.max(a.pack.qty, b.pack.qty) / Math.min(a.pack.qty, b.pack.qty);
      const byWeight = produce || [base, other].some((d) => d.byWeight || soldByKg(d.name));
      const bulkPack = [base, other].some((d) => !soldByKg(d.name) && profile(d).pack!.qty > MAX_WEIGHT_PACK);
      if (ratio > MAX_SIZE_RATIO && (!byWeight || bulkPack)) return incompatible("tamanho", `tamanho muito diferente: ${packText(b.pack)} em vez de ${packText(a.pack)}`);
      if (!byWeight && ratio > 1 + SAME_SIZE) add("tamanho", `${packText(b.pack)} em vez de ${packText(a.pack)}`, 0.5 + (ratio - 1));
    }
    if (a.estimated || b.estimated) add("estimado", `peso estimado${b.pack ? `, cerca de ${packText(b.pack)} cada` : ""}`, 1);

    // Características: o que só um dos dois diz
    const brandWords = new Set([...(a.brand ?? "").split(" "), ...(b.brand ?? "").split(" ")].flatMap((w) => [w, w.replace(/s$/, "")]));
    const only = (x: Profile, y: Profile) => [...x.words].filter(([w]) => !y.words.has(w) && !brandWords.has(w)).map(([, label]) => label);
    const mine = only(b, a);
    const theirs = only(a, b);
    const quote = (l: string[]) => l.slice(0, 4).join(" ");
    if (mine.length || theirs.length) {
      const text = mine.length && theirs.length ? `“${quote(mine)}” em vez de “${quote(theirs)}”` : mine.length ? `tem a mais “${quote(mine)}”` : `não informa “${quote(theirs)}”`;
      add("versao", text, Math.min(4, 0.6 * (mine.length + theirs.length)));
    }

    // Tudo igual na descrição, mas os códigos de barras existem e não batem
    if (!differences.length && base.ean && other.ean) add("codigo", "código de barras diferente; pode ser outra embalagem", 0.2);

    if (distance > MAX_DISTANCE) return { level: "incompatible", differences, distance };
    return differences.length ? { level: "similar", differences, distance } : { level: "identical", differences: [], distance: 0 };
  }

  /** Preço de `other` na mesma quantidade da `base`: R$ 6,00 por 500 g viram R$ 12,00 para uma base de 1 kg. */
  function priceAsBase(base: Described, other: Described, price: number): number {
    const a = profile(base).pack;
    const b = profile(other).pack;
    return a && b ? (price / b.qty) * a.qty : price;
  }

  /** Quantas palavras a mais o nome tem além do básico: "Ketchup Heinz" 0, "Ketchup Heinz Bacon e Cebola" 2. */
  function extras(d: Described): number {
    const p = profile(d);
    const brand = new Set((p.brand ?? "").split(" "));
    return [...p.words.keys()].filter((w) => !brand.has(w) && !PLAIN.has(w)).length;
  }

  return { compare, priceAsBase, extras, packOf: (d: Described) => profile(d).pack };
}

/** O produto serve para o item: é dele mesmo e não outra coisa com o mesmo nome. O tipo pedido ("doce") libera a palavra dele. */
export function fits(name: string, product: string, variety?: string | null, brand?: string | null): boolean {
  if (!matchesQuery(name, product, brand)) return false;
  if (!variety) return !isOtherProduct(name, product);
  // Tipo que é outro produto ("Batata" com tipo "doce") é exigido; tipo que é só característica ("integral") não
  return !isOtherProduct(name, `${product} ${variety}`) && !differentKind(kindsOf(`${product} ${variety}`, product), kindsOf(name, product));
}
