/** Tipos de receita do acervo. A leitura automática escolhe um; a pessoa pode trocar no editor. */
export const RECIPE_CATEGORIES = [
  { id: "doces", label: "Doces e sobremesas", icon: "🍰" },
  { id: "bolos", label: "Bolos e tortas", icon: "🎂" },
  { id: "paes", label: "Pães e massas de forno", icon: "🍞" },
  { id: "cafe", label: "Café da manhã", icon: "🥞" },
  { id: "salgados", label: "Salgados e lanches", icon: "🥪" },
  { id: "massas", label: "Massas e risotos", icon: "🍝" },
  { id: "carnes", label: "Carnes", icon: "🥩" },
  { id: "aves", label: "Frango e aves", icon: "🍗" },
  { id: "peixes", label: "Peixes e frutos do mar", icon: "🐟" },
  { id: "saladas", label: "Saladas e legumes", icon: "🥗" },
  { id: "sopas", label: "Sopas e caldos", icon: "🍲" },
  { id: "acompanhamentos", label: "Acompanhamentos", icon: "🍚" },
  { id: "bebidas", label: "Bebidas", icon: "🥤" },
  { id: "outros", label: "Outros", icon: "🍽️" },
] as const;

export type RecipeCategory = (typeof RECIPE_CATEGORIES)[number]["id"];
export const CATEGORY_IDS = RECIPE_CATEGORIES.map((c) => c.id) as [RecipeCategory, ...RecipeCategory[]];
export const categoryOf = (id: string | null | undefined) => RECIPE_CATEGORIES.find((c) => c.id === id) ?? RECIPE_CATEGORIES[RECIPE_CATEGORIES.length - 1];

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Palavras na ordem de prioridade: o primeiro grupo que aparecer no título/tags decide. */
const RULES: [RecipeCategory, RegExp][] = [
  ["bebidas", /\b(suco|drink|drinque|smoothie|vitamina|limonada|cafe gelado|cha |coquetel|caipirinha|milkshake)\b/],
  ["bolos", /\b(bolo|torta doce|cheesecake|cuca|rocambole|cupcake)\b/],
  ["doces", /\b(doce|brigadeiro|pudim|mousse|sobremesa|sorvete|brownie|cookie|biscoito|banoffee|pave|chocolate|beijinho|trufa|geleia|creme de leite ninho)\b/],
  ["paes", /\b(pao|paes|focaccia|brioche|fermentacao|levain|baguete|pizza)\b/],
  ["cafe", /\b(panqueca|tapioca|crepioca|cuscuz|omelete|ovos? mexidos?|granola|cafe da manha|waffle)\b/],
  ["sopas", /\b(sopa|caldo|creme de (abobora|mandioquinha|ervilha|legumes)|canja)\b/],
  ["massas", /\b(macarrao|massa|lasanha|espaguete|nhoque|risoto|penne|talharim|ravioli)\b/],
  ["peixes", /\b(peixe|salmao|tilapia|bacalhau|camarao|atum|lula|frutos do mar|sardinha)\b/],
  ["aves", /\b(frango|galinha|peru|chester|coxa|sobrecoxa|asinha)\b/],
  ["carnes", /\b(carne|bife|picanha|costela|file mignon|alcatra|patinho|cupim|porco|lombo|bacon|linguica|hamburguer|almondega|cordeiro|maminha)\b/],
  ["saladas", /\b(salada|legumes|vegano|vegetariano|berinjela|abobrinha|brocolis)\b/],
  ["acompanhamentos", /\b(arroz|feijao|farofa|pure|batata|molho|vinagrete|polenta|maionese)\b/],
  ["salgados", /\b(salgado|coxinha|empada|esfiha|pastel|quiche|torta salgada|sanduiche|lanche|wrap|pao de queijo|petisco)\b/],
];

/** Palpite pelo título, tags e ingredientes, para receitas sem tipo escolhido. */
export function guessCategory(title: string, tags: string[] = [], ingredients: string[] = []): RecipeCategory {
  const head = ` ${norm([title, ...tags].join(" "))} `;
  for (const [id, re] of RULES) if (re.test(head)) return id;
  const body = ` ${norm(ingredients.join(" "))} `;
  if (/\b(acucar|leite condensado|chocolate)\b/.test(body) && !/\b(sal|alho|cebola)\b/.test(body)) return "doces";
  return "outros";
}
