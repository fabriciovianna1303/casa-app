import type { GroceryItem, GrocerySection } from "./types";

export const UNITS: Record<string, string> = {
  un: "un", und: "un", unid: "un", unidade: "un", unidades: "un",
  kg: "kg", quilo: "kg", quilos: "kg", g: "g", gr: "g", grama: "g", gramas: "g",
  l: "L", lt: "L", litro: "L", litros: "L", ml: "ml",
  pct: "pct", pacote: "pct", pacotes: "pct", cx: "cx", caixa: "cx", caixas: "cx",
  dz: "dz", duzia: "dz", dúzia: "dz", duzias: "dz", dúzias: "dz", lata: "lata", latas: "lata",
  garrafa: "garrafa", garrafas: "garrafa", maco: "maço", maço: "maço", maços: "maço", bandeja: "bandeja",
};

export type QuickAdd = { name: string; quantity: number | null; unit: string | null };

/**
 * Lê entradas como "2 kg arroz", "arroz 2kg", "3 leite", "1,5 L de suco".
 */
export function parseQuickAdd(raw: string): QuickAdd {
  const text = raw.trim().replace(/\s+/g, " ");
  const num = "(\\d+(?:[.,]\\d+)?)";
  const unit = "([a-zA-Zçúã]+)?";
  const toNum = (s: string) => Number(s.replace(",", "."));
  const unitOf = (u?: string) => (u ? UNITS[u.toLowerCase()] : undefined);

  // Quantidade no começo: "2 kg de arroz", "2kg arroz", "3 leite"
  let m = text.match(new RegExp(`^${num}\\s*${unit}\\s+(?:de\\s+)?(.+)$`, "i"));
  if (m) {
    const u = unitOf(m[2]);
    if (u) return { name: m[3].trim(), quantity: toNum(m[1]), unit: u };
    const name = (m[2] ? `${m[2]} ${m[3]}` : m[3]).trim();
    return { name, quantity: toNum(m[1]), unit: null };
  }
  // Quantidade no fim: "arroz 2kg", "leite 3"
  m = text.match(new RegExp(`^(.+?)\\s+${num}\\s*${unit}$`, "i"));
  if (m) {
    const u = unitOf(m[3]);
    const label = /\b(tipo|n[º°o]?|numero|número|nr)$/i.test(m[1]);
    if (u || (!m[3] && !label)) return { name: m[1].trim(), quantity: toNum(m[2]), unit: u ?? null };
  }
  return { name: text, quantity: null, unit: null };
}

function norm(s: string) {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

// Palavras-chave por setor padrão (o nome do setor precisa começar com a chave).
const KEYWORDS: [string, string[]][] = [
  ["hortifruti", ["banana", "maca", "laranja", "limao", "mamao", "uva", "morango", "abacaxi", "melancia", "manga", "pera", "abacate", "tomate", "cebola", "alho", "batata", "cenoura", "alface", "rucula", "couve", "brocolis", "abobrinha", "pepino", "pimentao", "chuchu", "mandioca", "beterraba", "cheiro verde", "salsinha", "cebolinha", "coentro", "ovo", "ovos", "gengibre", "repolho", "espinafre", "fruta", "legume", "verdura"]],
  ["padaria", ["pao", "paes", "bisnaguinha", "baguete", "bolo", "torrada", "sonho", "croissant"]],
  ["acougue", ["carne", "frango", "peito", "coxa", "sobrecoxa", "patinho", "alcatra", "picanha", "contra file", "acem", "musculo", "costela", "linguica", "bacon", "porco", "lombo", "bisteca", "peixe", "tilapia", "salmao", "camarao", "file", "moida", "pernil", "cupim", "fraldinha"]],
  ["frios", ["queijo", "mussarela", "muçarela", "presunto", "peito de peru", "salame", "requeijao", "iogurte", "manteiga", "margarina", "leite fermentado", "creme de leite fresco", "cream cheese", "ricota", "parmesao", "nata", "coalhada", "mortadela"]],
  ["mercearia", ["arroz", "feijao", "macarrao", "massa", "espaguete", "molho", "extrato", "azeite", "oleo", "sal", "acucar", "farinha", "fuba", "trigo", "aveia", "milho", "ervilha", "atum", "sardinha", "tempero", "pimenta", "oregano", "vinagre", "maionese", "ketchup", "mostarda", "lentilha", "grao de bico", "creme de leite", "leite condensado", "fermento", "amido", "farofa", "azeitona", "palmito", "caldo"]],
  ["matinais", ["cafe", "cereal", "granola", "achocolatado", "nescau", "toddy", "geleia", "biscoito", "bolacha", "cha", "mel", "leite"]],
  ["bebidas", ["agua", "refrigerante", "coca", "guarana", "suco", "cerveja", "vinho", "energetico", "isotonico", "kombucha", "agua de coco"]],
  ["limpeza", ["detergente", "sabao", "amaciante", "desinfetante", "agua sanitaria", "candida", "multiuso", "esponja", "alcool", "limpador", "lustra", "veja", "pano", "vassoura", "saco de lixo", "lava roupa", "tira manchas", "lysoform"]],
  ["higiene", ["shampoo", "xampu", "condicionador", "sabonete", "pasta de dente", "creme dental", "escova de dente", "fio dental", "desodorante", "papel higienico", "absorvente", "fralda", "algodao", "cotonete", "hidratante", "protetor solar", "barbeador", "lamina"]],
  ["pet", ["racao", "areia", "sache", "petisco", "arranhador", "gato", "cachorro", "salem"]],
  ["bazar", ["pilha", "papel aluminio", "papel filme", "guardanapo", "papel toalha", "vela", "lampada", "fosforo", "isqueiro", "copo descartavel", "prato descartavel", "saco", "filtro de cafe", "palito"]],
  ["congelados", ["sorvete", "congelado", "lasanha", "pizza", "nuggets", "hamburguer", "batata frita", "polpa", "pao de queijo", "gelo", "acai"]],
];

/** Sugere um setor pelo nome do item. Devolve o id do setor ou null. */
export function guessSection(name: string, sections: GrocerySection[]): string | null {
  const n = ` ${norm(name)} `;
  let best: { key: string; len: number } | null = null;
  for (const [key, words] of KEYWORDS) {
    for (const w of words) {
      const nw = norm(w);
      if (new RegExp(`[^a-z]${nw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?[^a-z]`).test(n) && (!best || nw.length > best.len)) {
        best = { key, len: nw.length };
      }
    }
  }
  if (!best) return null;
  const section = sections.find((s) => norm(s.name).startsWith(best.key));
  return section?.id ?? null;
}

/** Agrupa os itens da lista por setor, na ordem do percurso; comprados vão para o fim do setor. */
export function groupBySection(items: GroceryItem[], sections: GrocerySection[]) {
  const sorted = [...sections].sort((a, b) => a.position - b.position);
  const groups = sorted.map((section) => ({ section, items: [] as GroceryItem[] }));
  const other = { section: null as GrocerySection | null, items: [] as GroceryItem[] };
  const byId = new Map(groups.map((g) => [g.section.id, g]));
  for (const it of items) {
    if (!it.on_list) continue;
    (it.section_id && byId.get(it.section_id) ? byId.get(it.section_id)! : other).items.push(it);
  }
  const order = (a: GroceryItem, b: GroceryItem) =>
    Number(a.checked) - Number(b.checked) ||
    (a.checked ? (a.checked_at ?? "").localeCompare(b.checked_at ?? "") : a.name.localeCompare(b.name, "pt-BR"));
  const all = [...groups, other].filter((g) => g.items.length > 0);
  all.forEach((g) => g.items.sort(order));
  return all;
}

/** Tons pastel da base de design, em ordem de percurso (o setor usa o tom pela posição). */
const TONES = [
  { fill: "#d9e6c9", dot: "#7f9a63" }, // sálvia
  { fill: "#f2c3a1", dot: "#c97a45" }, // pêssego
  { fill: "#ddd9f1", dot: "#7c72b8" }, // lilás
  { fill: "#e3f58a", dot: "#8aa01c" }, // limão
  { fill: "#dbe7f5", dot: "#5b7fae" }, // céu
  { fill: "#e8ddd0", dot: "#9a7d5c" }, // areia
];

export function sectionTone(position: number | null | undefined) {
  if (position == null) return { fill: "#e0e0dc", dot: "#8a8a8f" };
  return TONES[(Math.max(position, 1) - 1) % TONES.length];
}
