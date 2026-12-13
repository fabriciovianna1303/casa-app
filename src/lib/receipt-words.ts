// Vocabulário dos cupons fiscais: o nome vem abreviado e em maiúsculas ("SALS.HOT DOG PERD.kg", "BISC.BAUD.MAIZENA 170g").
// Um lugar só para abreviações, marcas, linhas de produto e palavras de tipo, usado para ligar o item à lista
// (nfce.ts) e para separar produto, marca, tipo e tamanho (nfce-product.ts). Código puro.

/** Sem acento e em minúsculas. */
export const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Abreviações de duas palavras (aplicadas antes de separar as palavras). */
const PHRASES: [RegExp, string][] = [
  [/\bf\.?\s?inf\b/g, " formula infantil "],
  [/\bpap\.?\s?hig\b/g, " papel higienico "],
  [/\bcr\.?\s?d(ent)?\b\.?/g, " creme dental "],
  [/\bcr\.?\s?(de\s)?leite\b/g, " creme de leite "],
  [/\blte\.?\s?cond\b/g, " leite condensado "],
  [/\bextr?\.?\s?tom\b/g, " extrato de tomate "],
  [/\blg\.?\s?tp\b/g, " linguica tipo "],
  [/\bz\/l(?=\d|\b)/g, " zero lactose "],
  [/\bs\/lac(tose)?\b/g, " zero lactose "],
  [/\bhot\s?dog\b/g, " hotdog "],
];

/** Abreviação → palavra inteira (sem acento). */
export const ABBR: Record<string, string> = {
  acuc: "acucar", achoc: "achocolatado", ach: "achocolatado", agulh: "agulhinha", alc: "alcool", amac: "amaciante", arr: "arroz",
  az: "azeite", azeit: "azeitona", band: "bandeja", bco: "branco", bisc: "biscoito", bol: "bolacha", calab: "calabresa", carioc: "carioca",
  cerv: "cerveja", choc: "chocolate", conc: "concentrado", cond: "condicionador", cr: "creme", crist: "cristal", def: "defumada",
  desinf: "desinfetante", desn: "desnatado", det: "detergente", deterg: "detergente", ext: "extrato", extr: "extrato", extraf: "extrafino",
  farin: "farinha", fat: "fatiada", fei: "feijao", feij: "feijao", fgo: "frango", fil: "file", frgo: "frango", gorg: "gorgonzola",
  hig: "higienico", integ: "integral", int: "integral", iog: "iogurte", lav: "lavanda", leit: "leite", lg: "linguica", ling: "linguica",
  liq: "liquido", lte: "leite", mac: "macarrao", maion: "maionese", manteig: "manteiga", marg: "margarina", morang: "morango",
  moz: "mussarela", mus: "mussarela", muss: "mussarela", neut: "neutro", pap: "papel", parb: "parboilizado", pres: "presunto", pto: "preto",
  qj: "queijo", qjo: "queijo", rech: "recheado", ref: "refinado", refinad: "refinado", refri: "refrigerante", refrig: "refrigerante",
  requeij: "requeijao", sab: "sabao", sabon: "sabonete", salg: "salgadinho", sals: "salsicha", semid: "semidesnatado", shamp: "shampoo",
  sobrem: "sobremesa", suc: "suco", temp: "tempero", tilap: "tilapia", tom: "tomate", tot: "total", trad: "tradicional", tradic: "tradicional",
  vd: "verde", vde: "verde",
};

/** Palavra (sem acento) → como mostrar. */
export const DISPLAY: Record<string, string> = {
  acucar: "açúcar", agua: "água", alcool: "álcool", cafe: "café", feijao: "feijão", file: "filé", formula: "fórmula", higienico: "higiênico",
  hotdog: "hot dog", limao: "limão", linguica: "linguiça", liquido: "líquido", maca: "maçã", macarrao: "macarrão", mamao: "mamão", oleo: "óleo",
  pao: "pão", paprica: "páprica", peca: "peça", po: "pó", requeijao: "requeijão", sabao: "sabão", suino: "suíno", tilapia: "tilápia", uht: "UHT",
  pure: "purê", pessego: "pêssego", maracuja: "maracujá", parmesao: "parmesão", organico: "orgânico", organica: "orgânica",
};

/** Embalagem, medida e ruído: não descrevem o produto. */
export const NOISE = new Set([
  "de", "da", "do", "das", "dos", "com", "e", "c", "s", "p", "pr", "kg", "g", "gr", "ml", "l", "lt", "un", "und", "unid", "pct", "pc", "cx",
  "lata", "sc", "sache", "fd", "fardo", "emb", "embal", "gf", "garrafa", "pote", "bdj", "bandeja", "sl", "cj", "kit", "lv", "pg", "leve",
  "pague", "peca", "pet", "loc", "tp", "tipo", "refil", "vidro", "pacote", "caixa", "frasco",
]);

/** Palavras de tipo/variação: nunca são marca. */
export const DESCRIPTORS = new Set(
  ("integral desnatado semidesnatado zero lactose light diet tradicional extra virgem crespa lisa americana roxa grape cereja italiano italiana " +
    "carioca preto preta branco branca parboilizado agulhinha flocos fino finos grosso grossos laranja uva morango chocolate baunilha limao " +
    "maracuja abacaxi manga pessego original perfumes lavanda neutro concentrado liquido po hotdog fatiada fatiado verde defumada defumado doce " +
    "picante total prata nanica maca suino bovino frango peito coxa sobrecoxa file moida moido ralado mussarela prato coalho minas gorgonzola " +
    "parmesao temperado pura puro natural sal acucar organico organica congelado congelada resfriado resfriada inteiro inteira cozido cozida " +
    "presunto queijo cebola bacon alho ervas pimenta tomate leite coco mel amendoim calabresa toscana mista misto sabor sabores tradicionais " +
    "cristal refinado extrafino demerara mascavo uht fresco fresca hidroponica hidroponico pronto pronta instantaneo instantanea soluvel " +
    "tilapia maionese sobremesa recheado recheada salgado salgada amanteigado maizena maisena cream cracker agua gas sem com chantilly morna " +
    "azul vermelho vermelha amarelo amarela rosa").split(" "),
);

/** Linha de produto → marca ("SALG.FANDANGOS" é da Elma Chips). A linha fica como tipo. */
export const LINE_BRANDS: Record<string, string> = {
  fandangos: "Elma Chips", ruffles: "Elma Chips", doritos: "Elma Chips", cheetos: "Elma Chips", baconzitos: "Elma Chips", lays: "Elma Chips",
  danette: "Danone", danoninho: "Danone", activia: "Danone", trakinas: "Mondelez", oreo: "Mondelez",
};

/** Marca que já diz o produto (quando o cupom só traz a marca). */
export const BRAND_PRODUCT: Record<string, string> = {
  fanta: "Refrigerante", "coca cola": "Refrigerante", "guarana antarctica": "Refrigerante", pepsi: "Refrigerante", sprite: "Refrigerante",
  kuat: "Refrigerante", veja: "Limpador", nescau: "Achocolatado", toddy: "Achocolatado", danette: "Sobremesa", danoninho: "Iogurte",
};

/** Marcas comuns; as da casa (lista e lojas) entram antes destas. */
export const COMMON_BRANDS = [
  "Tio João", "Camil", "Prato Fino", "Kicaldo", "Namorado", "Broto Legal", "Urbano", "Blue Ville",
  "Pilão", "Melitta", "3 Corações", "Café do Ponto", "Santa Clara", "Pelé", "Caboclo", "Nescafé", "Nestlé", "Ninho", "Molico",
  "Italac", "Piracanjuba", "Parmalat", "Elegê", "Batavo", "Tirolez", "Vigor", "Itambé", "Aviação", "Qualy", "Doriana", "Becel",
  "Sadia", "Perdigão", "Seara", "Aurora", "Swift", "Friboi", "Rezende", "Copacol", "Quatá", "Polenghi", "Président", "Catupiry", "Philadelphia",
  "Coca Cola", "Guaraná Antarctica", "Pepsi", "Fanta", "Sprite", "Kuat", "Del Valle", "Ades", "Tang", "Maguary", "Prats", "Natural One",
  "Omo", "Ariel", "Brilhante", "Tixan", "Ypê", "Comfort", "Downy", "Minuano", "Limpol", "Veja", "Pinho Sol", "Harpic", "Pato", "Ajax", "Bombril",
  "Assolan", "Scotch Brite", "Sanol", "Qboa", "Neve", "Personal", "Scott", "Sublime", "Mili", "Dove", "Lux", "Protex", "Palmolive", "Rexona",
  "Colgate", "Oral B", "Sorriso", "Close Up", "Pantene", "Seda", "Elseve", "Tresemmé", "Nivea",
  "Lacta", "Garoto", "Bauducco", "Marilan", "Piraquê", "Adria", "Renata", "Barilla", "Dona Benta", "Santa Amália", "Petybon",
  "Pullman", "Visconti", "Wickbold", "Seven Boys", "Plus Vita",
  "Liza", "Soya", "Gallo", "Andorinha", "Borges", "União", "Da Barra", "Guarani", "Caravelas", "Cisne", "Lebre", "Rivoli", "La Violetera",
  "Hellmann's", "Heinz", "Hemmer", "Quero", "Fugini", "Pomarola", "Elefante", "Knorr", "Maggi", "Sazón", "Kitano", "Yoki", "Hikari", "Arisco",
  "Bombay", "Fleischmann", "Royal", "Dr. Oetker",
  "Toddy", "Nescau", "Danone", "Activia", "Yakult", "Kelloggs", "Quaker", "Mãe Terra", "Elma Chips",
  "Skol", "Brahma", "Heineken", "Amstel", "Budweiser", "Stella Artois", "Itaipava", "Spaten", "Corona", "Minalba", "Bonafont", "São Lourenço",
  "Pedigree", "Whiskas", "Purina", "Golden", "Premier", "Friskies", "Glade", "Bom Ar", "SBP", "Raid", "Baygon",
  "Always", "Intimus", "Pampers", "Huggies", "Johnson's", "Qualitá", "Taeq", "Great Value", "Mosquini",
  "Nan", "Nestogeno", "Aptamil", "Milnutri", "Mucilon", "Neston", "Leite Moça",
];

/** Taxas e sacolas: entram no total, mas não são produto para lista nem comparativo. */
export { isFee } from "../../supabase/functions/_shared/prices/compare";

/**
 * Palavras do nome do cupom: separa nos pontos e barras ("SALS.HOT" → sals, hot), junta as abreviações de duas palavras
 * e mantém a vírgula decimal ("1,5L").
 */
export function receiptWords(name: string): string[] {
  let s = ` ${plain(name)} `;
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  return s.split(/[^a-z0-9,]+|,(?!\d)|(?<!\d),/).filter(Boolean);
}

/** Palavra conhecida (produto, tipo ou ruído): não serve de palpite de marca. */
export const knownWord = (w: string) =>
  NOISE.has(w) || DESCRIPTORS.has(w) || w in ABBR || w in DISPLAY || Object.values(ABBR).includes(w) || w in LINE_BRANDS;

export const expandWord = (w: string) => ABBR[w] ?? w;
export const showWord = (w: string) => DISPLAY[w] ?? w;
