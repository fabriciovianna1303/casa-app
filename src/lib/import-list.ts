import { guessSection, parseQuickAdd } from "./grocery";
import type { GroceryItem, GrocerySection } from "./types";

export type ImportLine = {
  key: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  sectionId: string | null;
  /** Item que a casa já tem cadastrado com o mesmo nome. */
  existingId: string | null;
  alreadyOnList: boolean;
  /** Vinha marcado como feito na nota ("- [x] leite"). */
  done: boolean;
};

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

const HEADER_WORDS = /^((minha |nossa )?lista( d[aeo]s?)?( (compras?|mercado|supermercado|feira|semana))?( d[aeo] (mercado|semana|mes))?|compras( do mes| da semana)?|mercado|supermercado|feira|itens|item|produtos?|nome|quantidade|qtd|unidade|para comprar)$/;

/**
 * Transforma um texto livre (nota, documento, planilha) em itens de lista.
 * Aceita marcadores de lista, caixas de seleção, numeração, itens separados por vírgula
 * ou ponto e vírgula, colunas de CSV e títulos de setor ("Hortifrúti:").
 */
export function parseImportText(text: string, sections: GrocerySection[], items: GroceryItem[] = []): ImportLine[] {
  const sectionByName = new Map(sections.map((s) => [norm(s.name), s.id]));
  const findSection = (title: string) => {
    const t = norm(title);
    if (!t) return null;
    for (const [name, id] of sectionByName) {
      if (name === t || name.startsWith(t) || (t.length >= 4 && name.split(/\s+/).some((w) => w.startsWith(t)))) return id;
    }
    return null;
  };
  const byName = new Map(items.map((i) => [norm(i.name), i]));

  const out = new Map<string, ImportLine>();
  let currentSection: string | null = null;
  const rawLines = text.replace(/\r\n?/g, "\n").replace(/\u2028|\u2029/g, "\n").split("\n");
  const csv = csvDelimiter(rawLines);

  for (const raw of rawLines) {
    let line = raw.replace(/ /g, " ").replace(/\t/g, csv ? "\t" : " ").trim();
    if (!line) continue;

    // Título de setor: "Hortifrúti:", "## Limpeza", "LIMPEZA"
    const heading = line.match(/^#{1,6}\s*(.+?)\s*:?$/) ?? line.match(/^([^\d,;:]{2,40}):$/);
    if (heading) {
      const s = findSection(heading[1]);
      if (s || /:$/.test(line) || /^#/.test(line)) {
        currentSection = s;
        continue;
      }
    }

    let done = false;
    // Caixas de seleção e marcadores
    const box = line.match(/^(?:[-*+•◦▪‣·]\s*)?\[( |x|X)\]\s*/);
    if (box) {
      done = box[1].toLowerCase() === "x";
      line = line.slice(box[0].length);
    }
    if (/^[☑✅✔✓]/.test(line)) done = true;
    line = line
      .replace(/^[☐☑✅✔✓□■▢◻◼○●◯⬜]\s*/u, "")
      .replace(/^[-*+•◦▪‣·–—]\s+/, "")
      .replace(/^\(?\d{1,3}[.)]\s+/, "")
      .trim();
    if (!line) continue;

    let parts: string[];
    if (csv) {
      const cells = csvCells(line, csv);
      if (cells.every((c) => HEADER_WORDS.test(norm(c)))) continue;
      parts = [cells.join(" ")];
    } else parts = splitItems(line);
    for (const part of parts) {
      const cleaned = part.replace(/[.;,]+$/, "").replace(/\s+/g, " ").trim();
      if (!cleaned || cleaned.length > 80 || !/\p{L}/u.test(cleaned)) continue;
      if (HEADER_WORDS.test(norm(cleaned))) continue;
      const parsed = parseQuickAdd(cleaned);
      const name = capitalize(parsed.name.replace(/^de\s+/i, ""));
      if (!name || !/\p{L}/u.test(name)) continue;
      const key = norm(name);
      const prev = out.get(key);
      if (prev) {
        // Mesmo item duas vezes: soma quando a unidade bate
        if (parsed.quantity != null && prev.quantity != null && parsed.unit === prev.unit) prev.quantity += parsed.quantity;
        else if (prev.quantity == null) {
          prev.quantity = parsed.quantity;
          prev.unit = parsed.unit;
        }
        continue;
      }
      const existing = byName.get(key) ?? null;
      out.set(key, {
        key,
        name: existing?.name ?? name,
        quantity: parsed.quantity,
        unit: parsed.unit,
        sectionId: currentSection ?? existing?.section_id ?? guessSection(name, sections),
        existingId: existing?.id ?? null,
        alreadyOnList: !!existing?.on_list,
        done,
      });
    }
  }
  return [...out.values()];
}

/** "arroz, feijão; leite" vira três itens. Não quebra "1,5 kg". */
function splitItems(line: string): string[] {
  if (!/[;,]/.test(line)) return [line];
  return line.split(/\s*;\s*|,(?!\d)\s*/).filter(Boolean);
}

/** Planilha exportada: quase toda linha tem o mesmo número de colunas. */
function csvDelimiter(lines: string[]): string | null {
  const filled = lines.filter((l) => l.trim());
  if (filled.length < 2) return null;
  for (const d of ["\t", ";", ","]) {
    const counts = filled.map((l) => l.split(d).length - 1);
    const same = counts.filter((c) => c >= 1 && c === counts[counts.length - 1]).length;
    if (same / filled.length >= 0.8 && (d !== "," || filled.every((l) => !/,\s/.test(l)))) return d;
  }
  return null;
}

/** Linha de planilha: "Arroz;2;kg" → ["Arroz", "2", "kg"]. Respeita aspas. */
function csvCells(line: string, d: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === d && !quoted) {
      cells.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  cells.push(cur.trim());
  return cells.filter(Boolean);
}
function capitalize(s: string) {
  const t = s.trim();
  if (t === t.toUpperCase() && t.length > 3) return t.charAt(0) + t.slice(1).toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
