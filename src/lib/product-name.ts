/**
 * Nome de produto de loja → marca + modelo curto.
 * "Geladeira Brastemp Frost Free Inox 385L: Capacidade e Eficiência…" → { brand: "Brastemp", model: "Geladeira Frost Free Inox 385L" }
 * Código puro.
 */

/** Marcas comuns em casa e eletro, para quando a página não diz a marca. */
const BRANDS = [
  "Brastemp", "Consul", "Electrolux", "Samsung", "LG", "Philips", "Philco", "Mondial", "Arno", "Britânia", "Oster", "Tramontina",
  "Midea", "Panasonic", "Sony", "Apple", "Xiaomi", "Motorola", "Dell", "Lenovo", "Positivo", "Multilaser", "Black+Decker",
  "Bosch", "Fischer", "Cadence", "Walita", "Nespresso", "Dolce Gusto", "Tok&Stok", "Etna", "Mobly", "Esmaltec", "Continental",
  "Fogatti", "Atlas", "Dako", "Suggar", "Elgin", "Springer", "Gree", "Agratto", "WAP", "Karcher", "Kärcher", "Makita",
  "Vonder", "Stanley", "Rayovac", "Intelbras", "TCL", "Hisense", "AOC", "JBL", "Ventisol", "Lenoxx", "Cuisinart", "KitchenAid",
  "Rochedo", "Clock", "Polishop", "Ortobom", "Castor", "Copel", "Madesa", "Kappesberg", "Itatiaia", "Euro", "Imaginarium",
];

const MAX_MODEL = 60;

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Corta descrição de marketing: o que vem depois de ":", " | ", " - ", ", " ou "(". */
function firstSegment(name: string): string {
  const s = name.replace(/\s+/g, " ").trim();
  const cut = s.split(/\s*[:|–—]\s*|\s+-\s+|,\s+|\s*\(/)[0]?.trim();
  return cut && cut.length >= 3 ? cut : s;
}

/** Limita no fim de uma palavra. */
function clip(s: string, max = MAX_MODEL): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const at = cut.lastIndexOf(" ");
  return (at > max * 0.5 ? cut.slice(0, at) : s.slice(0, max)).replace(/[\s,;:-]+$/, "");
}

/** Marca citada no nome, pela lista ou pelo nome da loja (site da própria marca, ex.: brastemp.com.br). */
function findBrand(name: string, host: string | null): string | null {
  const n = ` ${norm(name)} `;
  const known = BRANDS.find((b) => n.includes(` ${norm(b)} `));
  if (known) return known;
  const site = host?.replace(/^www\./, "").split(".")[0];
  if (site && site.length >= 3 && n.includes(` ${norm(site)} `)) {
    const word = name.split(/\s+/).find((w) => norm(w) === norm(site));
    return word ?? null;
  }
  return null;
}

export function splitProductName(fullName: string | null, brandHint: string | null, host: string | null = null): { brand: string | null; model: string | null } {
  if (!fullName?.trim()) return { brand: brandHint?.trim() || null, model: null };
  const seg = firstSegment(fullName);
  const hint = brandHint?.trim().replace(/^marca:\s*/i, "") || null;
  // A marca da página só vale se for curta (algumas lojas põem o vendedor ou uma frase)
  const brand = (hint && hint.length <= 30 ? hint : null) ?? findBrand(seg, host);
  let model = seg;
  if (brand) {
    model = model.replace(new RegExp(`(^|\\s)${escape(brand)}(?=\\s|$)`, "i"), " ").replace(/\s+/g, " ").trim();
    if (model.length < 3) model = seg;
  }
  return { brand: brand ? clip(brand, 40) : null, model: clip(model) };
}
