import { normText } from "./search";
import { words } from "./words";

/**
 * Ingrediente citado num passo; `also` são os outros passos (a partir de 0) em que ele aparece.
 * `repeated`: o mesmo ingrediente está em mais de uma linha da receita (óleo do refogado e da massa); o texto não diz qual é a do passo.
 */
export type StepIngredient = { index: number; also: number[]; repeated: boolean };

/** Nomes de mais de uma palavra que não são a primeira palavra: "leite condensado" não é leite */
const COMPOUNDS = [
  "leite condensado", "leite de coco", "leite em pó", "creme de leite", "doce de leite", "água de coco", "farinha de rosca", "farinha de mandioca",
  "farinha de milho", "açúcar mascavo", "açúcar de confeiteiro", "açúcar de baunilha", "molho de tomate", "extrato de tomate", "massa de tomate", "molho inglês", "molho de soja",
  "molho shoyu", "caldo de galinha", "caldo de carne", "caldo de legumes", "noz-moscada", "pimenta-do-reino", "amido de milho", "óleo de coco",
  "manteiga de amendoim", "pasta de amendoim", "cheiro-verde", "batata-doce", "cream cheese", "cacau em pó",
].map((c) => words(c));
/** Palavras que também nomeiam o que se está preparando ("despeje a massa", "até virar um creme") */
const GENERIC = new Set("creme massa molho caldo mistura doce pasta recheio cobertura calda tempero base agua".split(" "));
const CONTAINER = new Set("dente folha ramo talo lata pacote caixa caixinha maco cubo tablete fio pitada punhado xicara colher copo".split(" "));
/** Segunda palavra que, sozinha no passo, costuma ser outra coisa */
const WEAK = new Set("passa branco branca preto preta vermelho vermelha verde roxo roxa amarelo amarela azedo azeda natural po sal gosto".split(" "));
export const DESCRIPTOR = /^(medi[oa]|grande|pequen[oa]|picad[oa]|picadinh[oa]|ralad[oa]|fatiad[oa]|cortad[oa]|cozid[oa]|fresc[oa]|madur[oa]|inteir[oa]|batid[oa]|peneirad[oa]|derretid[oa]|amolecid[oa]|gelad[oa]|morn[oa]|quente|fervente|ambiente|temperatura|quimic[oa]|biologic[oa]|descascad[oa]|amassad[oa]|espremid[oa]|desfiad[oa]|chei[oa]|ras[oa]|bem|gosto|\d+)$/;

const same = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i]);
const starts = (long: string[], short: string[]) => short.every((w, i) => long[i] === w);

/** "sal e pimenta-do-reino (a gosto)" → [["sal"], ["pimenta", "reino"]] */
function phrases(item: string): string[][] {
  return normText(item)
    .replace(/\([^)]*\)/g, " ")
    .split(/,|\bpara\b|\bsem\b/)[0]
    .split(/\s(?:e|ou)\s|\//)
    .map((part) => {
      const w = words(part).filter((x) => !DESCRIPTOR.test(x));
      return w.length > 1 && CONTAINER.has(w[0]) ? w.slice(1) : w;
    })
    .filter((w) => w.length);
}

/** Quanto o trecho do passo aponta para o ingrediente: 3 nome igual, 2 começo do nome, 1 outra palavra do nome, 0 nada */
function score(seg: string[], p: string[]): number {
  if (same(seg, p)) return 3;
  if (seg.length > 1) return p.length > seg.length && starts(p, seg) ? 2 : 0;
  const [w] = seg;
  if (GENERIC.has(w)) return 0;
  if (p[0] === w) return 2;
  return p.includes(w) && !WEAK.has(w) && !COMPOUNDS.some((c) => starts(p, c)) ? 1 : 0;
}

function mentioned(step: string, items: string[][][], known: string[][]): Set<number> {
  const tokens = words(step);
  const hasOwn = (w: string) => items.some((ps) => ps.some((p) => p.includes(w)));
  const out = new Set<number>();
  for (let i = 0; i < tokens.length; ) {
    let seg = known.find((k) => k.every((w, n) => tokens[i + n] === w)) ?? [tokens[i]];
    i += seg.length;
    if (seg.length === 1 && (seg[0] === "clara" || seg[0] === "gema") && !hasOwn(seg[0])) seg = ["ovo"];
    const scores = items.map((ps) => Math.max(0, ...ps.map((p) => score(seg, p))));
    const best = Math.max(0, ...scores);
    if (best) scores.forEach((s, n) => s === best && out.add(n));
  }
  return out;
}

/**
 * Quais ingredientes cada passo usa: os citados no texto e os ligados ao passo na receita (`usedIn`, a partir de 1).
 * Na dúvida entre dois (duas farinhas), mostra os dois. Ingrediente em duas linhas só deixa de ser dúvida quando todas têm passo.
 */
export function stepIngredients(steps: string[], ingredients: string[], usedIn: number[][] = []): StepIngredient[][] {
  const items = ingredients.map(phrases);
  const known = [...COMPOUNDS, ...items.flat().filter((p) => p.length > 1)].sort((a, b) => b.length - a.length);
  const found = steps.map((s) => mentioned(s, items, known));
  const named = new Set(found.flatMap((s) => [...s]));
  const names = items.map((ps) => ps.map((p) => p.join(" ")).join("|"));
  const repeated = names.map((n) => !!n && names.filter((x) => x === n).length > 1);
  steps.forEach((s, n) => {
    const text = normText(s);
    if (/\btodos os ingredientes\b(?! (d[oa]s?|sec|liquid|molhad))/.test(text)) ingredients.forEach((_, i) => found[n].add(i));
    // "os demais ingredientes": os que nenhum passo cita pelo nome, e os repetidos, porque uma das linhas pode ser daqui
    else if (/\b(demais|outros|restante dos|resto dos) ingredientes\b/.test(text)) ingredients.forEach((_, i) => (!named.has(i) || repeated[i]) && found[n].add(i));
  });
  const linked = (i: number, n: number) => usedIn[i]?.includes(n + 1) ?? false;
  const settled = names.map((n, i) => repeated[i] && names.every((x, k) => x !== n || !!usedIn[k]?.length));
  found.forEach((set, n) => {
    ingredients.forEach((_, i) => linked(i, n) && set.add(i));
    // Uma das linhas é a deste passo: as outras saem
    for (const i of [...set]) if (settled[i] && !linked(i, n) && names.some((x, k) => x === names[i] && linked(k, n))) set.delete(i);
  });
  return found.map((set, n) =>
    [...set].sort((a, b) => a - b).map((index) => ({ index, repeated: repeated[index] && !(settled[index] && linked(index, n)), also: found.flatMap((s, k) => (k !== n && s.has(index) ? [k] : [])) })),
  );
}

/**
 * Passos que a IA ligou a cada ingrediente, só os que o texto confirma: se algum passo cita o ingrediente, vale apenas
 * passo que o cita. Ingrediente que nenhum passo cita ("misture os secos") fica como veio. Na dúvida, vazio.
 */
export function checkUsedIn(steps: string[], ingredients: string[], usedIn: number[][]): number[][] {
  const cited = stepIngredients(steps, ingredients).map((s) => new Set(s.map((x) => x.index)));
  return usedIn.map((used, i) => {
    const known = cited.some((s) => s.has(i));
    return [...new Set(used)].filter((n) => n >= 1 && n <= steps.length && (!known || cited[n - 1].has(i))).sort((a, b) => a - b);
  });
}
