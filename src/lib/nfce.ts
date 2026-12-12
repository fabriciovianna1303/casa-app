// Cupom fiscal eletrônico (NFC-e): link do QR Code e leitura da página de consulta da Sefaz.
// A página segue o layout nacional (tabela #tabResult com .txtTit, .Rqtd, .RUN, .RvlUnit, .valor).

export type NfceItem = { name: string; code: string | null; quantity: number; unit: string; unitPrice: number; total: number };
export type Nfce = {
  store: string | null;
  cnpj: string | null;
  issuedAt: string | null; // yyyy-mm-dd
  total: number | null;
  accessKey: string | null;
  items: NfceItem[];
};

/** Só páginas de consulta das Secretarias de Fazenda (evita usar o servidor para acessar qualquer site). */
export function nfceUrl(raw: string): URL | null {
  const m = raw.trim().match(/https?:\/\/[^\s"'<>]+/i);
  if (!m) return null;
  try {
    const u = new URL(m[0]);
    if (u.protocol === "http:") u.protocol = "https:";
    if (!isSefazHost(u.hostname)) return null;
    if (u.username || u.password || (u.port && u.port !== "443")) return null;
    return u;
  } catch {
    return null;
  }
}

export function isSefazHost(host: string): boolean {
  const h = host.toLowerCase();
  return h.endsWith(".gov.br") && /(^|\.)(nfce|sefaz|fazenda|sef|sefa|sefin|set|sefanet|sefas|economia)\b/.test(h);
}

/** Chave de acesso (44 dígitos) do parâmetro p= do QR Code. */
export function accessKeyFrom(u: URL): string | null {
  const p = u.searchParams.get("p") ?? u.searchParams.get("chNFe") ?? "";
  const k = p.split("|")[0].replace(/\D/g, "");
  return k.length === 44 ? k : null;
}

const num = (s: string | undefined | null) => {
  if (!s) return NaN;
  const t = s.replace(/[^\d,.-]/g, "");
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
};

const ACCENT: Record<string, string> = { acute: "́", tilde: "̃", cedil: "̧", circ: "̂", grave: "̀", uml: "̈" };
function decode(s: string) {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-zA-Z])(acute|tilde|cedil|circ|grave|uml);/g, (_, l, k) => (l + ACCENT[k]).normalize("NFC"))
    .replace(/\s+/g, " ")
    .trim();
}

const spanText = (html: string, cls: string) => {
  const m = html.match(new RegExp(`<span[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>([\\s\\S]*?)</span>`, "i"));
  return m ? decode(m[1]) : null;
};
const afterLabel = (s: string | null) => (s ? s.replace(/^[^:]*:\s*/, "").trim() : null);

export function parseNfceHtml(html: string): Nfce {
  const items: NfceItem[] = [];
  const rows = html.split(/<tr[^>]*id="Item\s*\+?\s*\d+"[^>]*>/i).slice(1);
  for (const raw of rows) {
    const row = raw.split(/<\/tr>/i)[0];
    const name = spanText(row, "txtTit");
    if (!name) continue;
    const code = afterLabel(spanText(row, "RCod"))?.replace(/[()\s]/g, "") || null;
    const quantity = num(afterLabel(spanText(row, "Rqtd")));
    const unit = (afterLabel(spanText(row, "RUN")) || "UN").toUpperCase();
    const unitPrice = num(afterLabel(spanText(row, "RvlUnit")));
    const total = num(spanText(row, "valor"));
    if (!Number.isFinite(total)) continue;
    items.push({
      name,
      code,
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
      unit,
      unitPrice: Number.isFinite(unitPrice) && unitPrice > 0 ? unitPrice : Math.round((total / (quantity || 1)) * 100) / 100,
      total,
    });
  }
  if (!items.length) {
    if (/captcha/i.test(html)) throw new NfceError("A Sefaz pediu verificação (captcha). Abra o link no navegador e tente de novo mais tarde.");
    throw new NfceError("Não encontrei os itens do cupom nesta página.");
  }

  const store = (() => {
    const m = html.match(/<div[^>]*(?:id="u20"|class="[^"]*txtTopo[^"]*")[^>]*>([\s\S]*?)<\/div>/i);
    return m ? decode(m[1]) || null : null;
  })();
  const plain = decode(html);
  const cnpj = plain.match(/CNPJ:?\s*([\d./-]{14,18})/i)?.[1]?.replace(/\D/g, "") ?? null;
  const em = plain.match(/Emiss\S{1,2}o:?\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  const totalM = html.match(/class="[^"]*totalNumb[^"]*txtMax[^"]*"[^>]*>([^<]+)</i) ?? html.match(/Valor a pagar[\s\S]{0,200}?class="[^"]*totalNumb[^"]*"[^>]*>([^<]+)</i);
  const key = plain.match(/(\d{4}\s?){11}/)?.[0]?.replace(/\s/g, "") ?? null;
  const total = totalM ? num(totalM[1]) : NaN;
  return {
    store,
    cnpj: cnpj && cnpj.length === 14 ? cnpj : null,
    issuedAt: em ? `${em[3]}-${em[2]}-${em[1]}` : null,
    total: Number.isFinite(total) ? total : Math.round(items.reduce((s, i) => s + i.total, 0) * 100) / 100,
    accessKey: key && key.length === 44 ? key : null,
    items,
  };
}

export class NfceError extends Error {}

// ---------- Ligar itens do cupom aos itens da lista ----------

const ABBR: Record<string, string> = {
  acuc: "acucar", ach: "achocolatado", agua: "agua", alc: "alcool", amac: "amaciante", arr: "arroz", az: "azeite",
  bisc: "biscoito", bol: "bolacha", cafe: "cafe", cerv: "cerveja", cond: "condicionador", cr: "creme", deterg: "detergente", det: "detergente",
  desinf: "desinfetante", ext: "extrato", farin: "farinha", fei: "feijao", feij: "feijao", fil: "file", frgo: "frango", fgo: "frango",
  hig: "higienico", iog: "iogurte", leit: "leite", lte: "leite", marg: "margarina", maion: "maionese", mac: "macarrao", manteig: "manteiga",
  moz: "mussarela", muss: "mussarela", mus: "mussarela", oleo: "oleo", pap: "papel", pao: "pao", qjo: "queijo", qj: "queijo", refri: "refrigerante",
  refrig: "refrigerante", requeij: "requeijao", sab: "sabao", sabon: "sabonete", shamp: "shampoo", suc: "suco", tom: "tomate", tp: "tipo",
};

const STOP = new Set(["de", "da", "do", "com", "sem", "kg", "g", "gr", "ml", "l", "lt", "un", "und", "pct", "cx", "tp", "tipo", "c", "s", "pc"]);

export function tokens(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .map((t) => ABBR[t] ?? t)
    .filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+([a-z]{1,2})?$/.test(t));
}

/** Melhor item da lista para uma linha do cupom (pela semelhança das palavras), ou null. */
export function matchItem<T extends { id: string; name: string }>(receiptName: string, candidates: T[]): T | null {
  const r = tokens(receiptName);
  if (!r.length) return null;
  let best: { item: T; score: number } | null = null;
  for (const c of candidates) {
    const t = tokens(c.name);
    if (!t.length) continue;
    // Quantas palavras do item aparecem no cupom (aceita prefixo de abreviação: "MUSSAR" ~ "mussarela")
    const hits = t.filter((w) => r.some((x) => x === w || (x.length >= 3 && w.startsWith(x)) || (w.length >= 3 && x.startsWith(w)))).length;
    const score = hits / t.length + (hits && r[0] && t.some((w) => w.startsWith(r[0]) || r[0].startsWith(w)) ? 0.25 : 0);
    if (hits && score >= 0.5 && (!best || score > best.score)) best = { item: c, score };
  }
  return best?.item ?? null;
}

/** "SUPERMERCADOS TAUSTE LTDA" → id da loja do catálogo, quando a casa usa essa rede. */
export function matchStore<T extends { id: string; name: string }>(storeName: string | null, stores: T[]): T | null {
  if (!storeName) return null;
  const n = tokens(storeName);
  return stores.find((s) => tokens(s.name).some((w) => n.includes(w))) ?? null;
}
