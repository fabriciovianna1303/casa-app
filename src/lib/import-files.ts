// Extrai o texto de arquivos para importar na lista de compras, sem bibliotecas:
// .txt .md .csv .tsv .rtf .html .docx .odt .pages(não) .doc (melhor esforço).

export const IMPORT_ACCEPT =
  ".txt,.text,.md,.markdown,.csv,.tsv,.rtf,.html,.htm,.docx,.odt,.doc,.json,text/plain,text/markdown,text/csv,text/html,application/rtf," +
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/msword";

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export class ImportFileError extends Error {}

export async function fileToText(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_BYTES) throw new ImportFileError("Arquivo grande demais (máximo 5 MB).");
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  return bytesToText(bytes, ext, file.type);
}

export async function bytesToText(bytes: Uint8Array, ext: string, mime = ""): Promise<string> {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (ext === "docx" || (isZip && mime.includes("wordprocessingml"))) return docxText(await unzipEntry(bytes, "word/document.xml"));
  if (ext === "odt" || (isZip && mime.includes("opendocument"))) return odtText(await unzipEntry(bytes, "content.xml"));
  if (ext === "pages") throw new ImportFileError("Arquivos do Pages não abrem aqui. No Pages, exporte como Word (.docx) ou texto.");
  if (ext === "pdf") throw new ImportFileError("PDF não é suportado. Copie o texto e cole no campo acima.");
  if (isZip) throw new ImportFileError("Formato não reconhecido. Use .docx, .odt, .txt, .rtf ou cole o texto.");
  if (ext === "doc" || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) return legacyDocText(bytes);
  const text = decodeText(bytes);
  if (ext === "rtf" || text.startsWith("{\\rtf")) return rtfText(text);
  if (ext === "html" || ext === "htm" || /^\s*<(!doctype html|html|body|div|p|ul)\b/i.test(text)) return htmlText(text);
  if (ext === "json") return jsonText(text);
  return text;
}

/** UTF-8 (com ou sem BOM), UTF-16 com BOM, ou Windows-1252 quando não é UTF-8 válido. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

// ---------- ZIP (docx/odt) ----------

async function unzipEntry(bytes: Uint8Array, name: string): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Fim do diretório central
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ImportFileError("Arquivo corrompido ou incompleto.");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const entry = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (entry === name) {
      const lNameLen = view.getUint16(local + 26, true);
      const lExtraLen = view.getUint16(local + 28, true);
      const start = local + 30 + lNameLen + lExtraLen;
      const data = bytes.subarray(start, start + compSize);
      if (method === 0) return dec.decode(data);
      if (method === 8) return dec.decode(await inflateRaw(data));
      throw new ImportFileError("Compressão do arquivo não suportada.");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new ImportFileError("Não encontrei o texto dentro do arquivo.");
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") throw new ImportFileError("Este navegador não abre .docx. Atualize o sistema ou cole o texto.");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function xmlDecode(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

export function docxText(xml: string): string {
  return xmlDecode(
    xml
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\t+\n/g, "\n");
}

export function odtText(xml: string): string {
  return xmlDecode(
    xml
      .replace(/<text:tab\/>/g, "\t")
      .replace(/<text:line-break\/>/g, "\n")
      .replace(/<text:s(?: text:c="(\d+)")?\/>/g, (_, c) => " ".repeat(Number(c ?? 1)))
      .replace(/<\/table:table-cell>/g, "\t")
      .replace(/<\/text:(p|h)>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  ).replace(/\t+\n/g, "\n");
}

// ---------- RTF ----------

export function rtfText(rtf: string): string {
  let out = "";
  let depth = 0;
  const skipAt: number[] = [];
  let ucSkip = 1;
  let i = 0;
  const skipping = () => skipAt.length > 0 && depth >= skipAt[skipAt.length - 1];
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === "{") {
      depth++;
      i++;
      continue;
    }
    if (c === "}") {
      if (skipAt.length && depth === skipAt[skipAt.length - 1]) skipAt.pop();
      depth--;
      i++;
      continue;
    }
    if (c === "\\") {
      const next = rtf[i + 1];
      if (next === "\\" || next === "{" || next === "}") {
        if (!skipping()) out += next;
        i += 2;
        continue;
      }
      if (next === "'") {
        const code = parseInt(rtf.substr(i + 2, 2), 16);
        if (!skipping()) out += new TextDecoder("windows-1252").decode(new Uint8Array([code]));
        i += 4;
        continue;
      }
      if (next === "*") {
        skipAt.push(depth);
        i += 2;
        continue;
      }
      const m = rtf.slice(i).match(/^\\([a-zA-Z]+)(-?\d+)? ?/);
      if (!m) {
        i += 2;
        continue;
      }
      const [all, word, arg] = m;
      i += all.length;
      if (["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "listtable", "listoverridetable", "generator"].includes(word)) {
        skipAt.push(depth);
        continue;
      }
      if (skipping()) continue;
      if (word === "par" || word === "line" || word === "row") out += "\n";
      else if (word === "tab" || word === "cell") out += "\t";
      else if (word === "uc") ucSkip = Number(arg ?? 1);
      else if (word === "u") {
        let code = Number(arg);
        if (code < 0) code += 65536;
        out += String.fromCharCode(code);
        // pula o caractere alternativo
        for (let k = 0; k < ucSkip && i < rtf.length; k++) {
          if (rtf[i] === "\\" && rtf[i + 1] === "'") i += 4;
          else i++;
        }
      } else if (word === "bullet") out += "•";
      continue;
    }
    if (c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (!skipping()) out += c;
    i++;
  }
  return out;
}

// ---------- HTML / JSON ----------

export function htmlText(html: string): string {
  const body = html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "");
  return xmlDecode(body.replace(/&nbsp;/g, " "));
}

function jsonText(text: string): string {
  try {
    const data = JSON.parse(text);
    const lines: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") lines.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        const name = o.name ?? o.nome ?? o.item ?? o.produto ?? o.title;
        if (typeof name === "string") lines.push([o.quantity ?? o.quantidade ?? o.qtd, o.unit ?? o.unidade, name].filter((x) => x != null && x !== "").join(" "));
        else Object.values(o).forEach(walk);
      }
    };
    walk(data);
    return lines.join("\n");
  } catch {
    return text;
  }
}

// ---------- Word 97-2003 (.doc), melhor esforço ----------

/** Pega trechos de texto legível do .doc antigo (UTF-16 ou Windows-1252). */
export function legacyDocText(bytes: Uint8Array): string {
  const runs16: string[] = [];
  let cur = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = bytes[i] | (bytes[i + 1] << 8);
    if (code === 13 || code === 11) {
      if (cur.trim()) runs16.push(cur);
      cur = "";
    } else if ((code >= 32 && code < 0x2500 && code !== 0xfffd) || code === 9) cur += String.fromCharCode(code);
    else {
      if (cur.trim().length >= 3) runs16.push(cur);
      cur = "";
    }
  }
  if (cur.trim().length >= 3) runs16.push(cur);
  const runs8: string[] = [];
  cur = "";
  const cp = new TextDecoder("windows-1252");
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 13 || b === 11) {
      if (cur.trim()) runs8.push(cur);
      cur = "";
    } else if ((b >= 32 && b < 127) || b >= 0xc0 || b === 9) cur += cp.decode(bytes.subarray(i, i + 1));
    else {
      if (cur.trim().length >= 3) runs8.push(cur);
      cur = "";
    }
  }
  const score = (runs: string[]) => runs.filter((r) => /\p{L}{3,}/u.test(r) && !/[A-Z]{2,}\d|Times New Roman|Microsoft|Normal|Default/.test(r)).join("\n");
  const a = score(runs16);
  const b = score(runs8);
  const text = a.length >= b.length ? a : b;
  if (!text.trim()) throw new ImportFileError("Não consegui ler este .doc. Salve como .docx ou copie e cole o texto.");
  return text;
}
