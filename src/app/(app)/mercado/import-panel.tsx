"use client";

import { useMemo, useRef, useState } from "react";
import { ClipboardPaste, FileUp } from "lucide-react";
import { formatQty } from "@/lib/format";
import { parseImportText, type ImportLine } from "@/lib/import-list";
import { fileToText, IMPORT_ACCEPT, ImportFileError } from "@/lib/import-files";
import type { GroceryItem, GrocerySection } from "@/lib/types";

/** Importa uma lista de texto colado ou de arquivo (Notas, Word, planilha...). */
export function ImportPanel({
  items,
  sections,
  onImport,
}: {
  items: GroceryItem[];
  sections: GrocerySection[];
  onImport: (lines: ImportLine[]) => void;
}) {
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<ImportLine[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => (text.trim() ? parseImportText(text, sections, items) : []), [text, sections, items]);

  function review(next: ImportLine[]) {
    setLines(next);
    setPicked(new Set(next.filter((l) => !l.done && !l.alreadyOnList).map((l) => l.key)));
  }

  async function pasteFromClipboard() {
    setError("");
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) setError("A área de transferência está vazia. Copie a lista primeiro.");
      else {
        setText(t);
        setSource("");
      }
    } catch {
      setError("O navegador não deixou colar daqui. Toque no campo e use Colar.");
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      const t = await fileToText(file);
      if (!t.trim()) throw new ImportFileError("O arquivo não tem texto.");
      setText(t);
      setSource(file.name);
    } catch (e) {
      setError(e instanceof ImportFileError ? e.message : "Não consegui ler o arquivo.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  if (lines) {
    const count = picked.size;
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted">
          {lines.length} {lines.length === 1 ? "item encontrado" : "itens encontrados"}. Confira o setor e desmarque o que não quer.
        </p>
        <ul className="space-y-1" aria-label="Itens para importar">
          {lines.map((l) => (
            <li key={l.key} className="flex min-h-12 items-center gap-3 rounded-xl px-2 hover:bg-surface-2">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-[var(--foreground)]"
                checked={picked.has(l.key)}
                aria-label={l.name}
                onChange={() =>
                  setPicked((p) => {
                    const n = new Set(p);
                    if (n.has(l.key)) n.delete(l.key);
                    else n.add(l.key);
                    return n;
                  })
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{l.name}</span>
                {(l.alreadyOnList || l.done) && (
                  <span className="text-xs text-muted">{l.alreadyOnList ? "já está na lista" : "já riscado na nota"}</span>
                )}
              </span>
              {(l.quantity != null || l.unit) && (
                <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-0.5 text-sm text-muted">{formatQty(l.quantity, l.unit)}</span>
              )}
              <select
                className="chip w-32 shrink-0 bg-transparent pr-2 text-xs"
                value={l.sectionId ?? ""}
                aria-label={`Setor de ${l.name}`}
                onChange={(e) => setLines((all) => all!.map((x) => (x.key === l.key ? { ...x, sectionId: e.target.value || null } : x)))}
              >
                <option value="">Sem setor</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.icon} {s.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <button onClick={() => setLines(null)} className="btn-secondary flex-1">
            Voltar
          </button>
          <button onClick={() => onImport(lines.filter((l) => picked.has(l.key)))} disabled={count === 0} className="btn-primary flex-[2]">
            Adicionar {count} {count === 1 ? "item" : "itens"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Cole a lista ou escolha um arquivo. Um item por linha, ou separados por vírgula. Títulos como “Limpeza:” definem o setor.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={pasteFromClipboard} className="btn-secondary gap-2">
          <ClipboardPaste className="size-4" aria-hidden /> Colar
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary gap-2" disabled={busy}>
          <FileUp className="size-4" aria-hidden /> {busy ? "Lendo…" : "Arquivo"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={IMPORT_ACCEPT}
          className="sr-only"
          aria-label="Escolher arquivo da lista"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
      </div>
      <label className="block space-y-1.5">
        <span className="label">Lista {source && <span className="font-normal text-muted">· {source}</span>}</span>
        <textarea
          className="input min-h-44 py-3 leading-relaxed"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSource("");
          }}
          aria-label="Texto da lista"
        />
        <span className="help">Um item por linha. Para separar por setor, escreva o nome dele com dois pontos, como “Limpeza:”.</span>
      </label>
      {error && (
        <p role="alert" className="alert-error">
          {error}
        </p>
      )}
      <details className="text-sm text-muted">
        <summary className="cursor-pointer py-1">Como trazer do app Notas e de outros apps</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Notas do iPhone: abra a nota, toque e segure no texto, Selecionar tudo, Copiar. Depois toque em Colar aqui.</li>
          <li>Arquivos aceitos: Word (.docx e .doc), .odt, .rtf, .txt, .md, .csv e .html.</li>
          <li>Pages ou PDF: exporte como Word ou copie o texto.</li>
          <li>Planilha: copie as linhas (nome, quantidade, unidade) e cole, ou salve como .csv.</li>
        </ul>
      </details>
      <button onClick={() => review(preview)} disabled={preview.length === 0} className="btn-primary w-full">
        {preview.length ? `Revisar ${preview.length} ${preview.length === 1 ? "item" : "itens"}` : "Revisar itens"}
      </button>
    </div>
  );
}
