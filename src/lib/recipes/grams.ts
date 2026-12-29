import { normText } from "./search";
import { words } from "./words";

/** Medidas caseiras brasileiras em ml. "Colher" sozinha, copo e xícara de café ficam de fora: o tamanho varia. */
export function unitMl(unit: string | null): number | null {
  switch (words(unit ?? "").join(" ")) {
    case "xicara":
    case "xicara cha":
      return 240;
    case "colher sopa":
      return 15;
    case "colher sobremesa":
      return 10;
    case "colher cha":
      return 5;
    default:
      return null;
  }
}

/**
 * Gramas em uma xícara de 240 ml, medida rasa. Base: tabela de pesos da King Arthur Baking (xícara de 237 ml, arredondada);
 * água, leite e óleos pela densidade física. Ficam de fora os que mudam demais com o jeito de medir ou em que as fontes
 * discordam: fubá, coco ralado, açúcar mascavo, farinha de mandioca e de rosca, queijos ralados, picados em geral.
 */
const PER_CUP: [number, string[]][] = [
  [120, ["farinha de trigo", "farinha de trigo branca"]],
  [115, ["farinha de trigo integral", "farinha integral"]],
  [96, ["farinha de amêndoas", "farinha de amêndoa"]],
  [115, ["amido de milho"]],
  [115, ["polvilho", "polvilho doce", "polvilho azedo", "fécula de mandioca"]],
  [165, ["semolina", "sêmola", "sêmola de trigo"]],
  [90, ["aveia", "aveia em flocos", "flocos de aveia", "aveia em flocos finos"]],
  [200, ["arroz", "arroz branco", "arroz agulhinha"]],
  [200, ["açúcar", "açúcar refinado", "açúcar cristal", "açúcar branco"]],
  [115, ["açúcar de confeiteiro", "açúcar impalpável"]],
  [340, ["mel"]],
  [315, ["glucose de milho", "xarope de milho", "karo"]],
  [85, ["cacau", "cacau em pó"]],
  [170, ["gotas de chocolate"]],
  [240, ["água"]],
  [245, ["leite", "leite integral", "leite desnatado", "leite semidesnatado"]],
  [100, ["leite em pó", "leite em pó integral"]],
  [315, ["leite condensado"]],
  [240, ["creme de leite", "creme de leite fresco", "nata"]],
  [240, ["iogurte", "iogurte natural", "iogurte natural integral"]],
  [230, ["manteiga", "manteiga com sal", "margarina", "cream cheese", "maionese"]],
  [220, ["óleo", "óleo vegetal", "óleo de soja", "óleo de girassol", "óleo de milho", "óleo de canola", "óleo de coco", "azeite", "azeite de oliva", "azeite de oliva extra virgem", "azeite extra virgem"]],
  [270, ["pasta de amendoim", "manteiga de amendoim"]],
  [288, ["sal", "sal refinado", "sal fino", "bicarbonato", "bicarbonato de sódio"]],
  [192, ["fermento químico", "fermento químico em pó", "fermento em pó"]],
  [144, ["fermento biológico seco", "fermento biológico seco instantâneo"]],
  [142, ["gergelim"]],
  [148, ["chia", "sementes de chia", "semente de chia"]],
  [140, ["linhaça", "sementes de linhaça", "semente de linhaça"]],
];
const key = (s: string) => words(s).join(" ");
const DENSITY = new Map(PER_CUP.flatMap(([g, names]) => names.map((n) => [key(n), g / 240] as const)));

/** Não mudam o peso da medida */
const NEUTRAL = /^(sem|gelad[oa]|morn[oa]|quente|fri[oa]|fervente|filtrad[oa]|ambiente|temperatura|tipo|1)$/;
/** Mudam quanto cabe na medida: melhor não converter */
const PACKING = /\b(chei[oa]s?|peneirad[oa]s?|apertad[oa]s?|compactad[oa]s?|prensad[oa]s?|generos[oa]s?)\b/;

/** "2 xícaras de farinha de trigo" → 240. Nulo quando a medida ou o peso do ingrediente não é conhecido. */
export function toGrams(q: number | null, unit: string | null, item: string, note: string | null = null): number | null {
  const ml = unitMl(unit);
  if (q == null || q <= 0 || ml == null || PACKING.test(normText(`${item} ${note ?? ""}`))) return null;
  const d = gramsPerMl(item);
  return d == null ? null : q * ml * d;
}

/** Quanto pesa 1 ml do ingrediente, ou nulo se não estiver na tabela. */
export function gramsPerMl(item: string): number | null {
  const name = words(item.replace(/\([^)]*\)/g, " "));
  // "manteiga sem sal" é manteiga; "sem" sozinho não basta para tirar outras palavras
  const plain = name.join(" ").replace(/\b(sem|com) sal\b/, " ").split(" ").filter((w) => w && !NEUTRAL.test(w)).join(" ");
  return DENSITY.get(plain) ?? null;
}

const LIQUID = /^(leite|oleo|azeite)\b/;

/** Xícaras e colheres viram g (ou ml, nos líquidos) para somar e calcular preço; o que não converte fica como está. */
export function measurable(l: { item: string; quantity: number | null; unit: string | null; note: string | null }): { quantity: number | null; unit: string | null } {
  const ml = unitMl(l.unit);
  if (l.quantity == null || ml == null) return { quantity: l.quantity, unit: l.unit };
  const name = words(l.item).join(" ");
  if (LIQUID.test(name) && !/ (condensado|po)\b/.test(name)) return { quantity: l.quantity * ml, unit: "ml" };
  const g = toGrams(l.quantity, l.unit, l.item, l.note);
  return g == null ? { quantity: l.quantity, unit: l.unit } : { quantity: g, unit: "g" };
}
