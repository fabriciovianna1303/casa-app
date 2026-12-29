"use client";

import { useEffect, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { attachmentUrl, uploadAttachment } from "@/lib/attachments";
import { ptError } from "@/lib/errors";

/** Mostra um anexo guardado (foto ou PDF) com link temporário. Dentro de outro link, use `link={false}`. */
export function AttachmentPreview({ path, className = "", alt = "", link = true }: { path: string; className?: string; alt?: string; link?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    attachmentUrl(path).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [path]);
  if (path.endsWith(".pdf")) {
    return (
      <a href={url ?? "#"} target="_blank" rel="noreferrer" className={`chip ${className}`}>
        <FileText className="size-4" aria-hidden /> Abrir PDF
      </a>
    );
  }
  if (!url) return <span className={`block animate-pulse rounded-2xl bg-surface-2 ${className}`} aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element -- link assinado e temporário do Storage
  const img = <img src={url} alt={alt} className={`rounded-2xl object-cover ${className}`} />;
  return link ? <a href={url} target="_blank" rel="noreferrer" className="block h-full shrink-0">{img}</a> : img;
}

/** Campo para escolher foto (câmera ou galeria) ou PDF. Envia na hora e devolve o caminho. */
export function AttachmentField({
  householdId,
  folder,
  value,
  onChange,
  label = "Foto ou PDF",
  accept = "image/*,application/pdf",
}: {
  householdId: string;
  folder: string;
  value: string | null;
  onChange: (path: string | null) => void;
  label?: string;
  accept?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <div>
      <p className="label">{label}</p>
      {value ? (
        <div className="flex items-center gap-3">
          <AttachmentPreview path={value} className="size-20" />
          <button type="button" className="btn-ghost min-h-10 text-sm" onClick={() => onChange(null)}>
            <X className="size-4" aria-hidden /> Remover
          </button>
        </div>
      ) : (
        <label className={`btn-secondary w-full cursor-pointer ${busy ? "opacity-60" : ""}`}>
          <Paperclip className="size-4" aria-hidden />
          {busy ? "Enviando…" : "Escolher arquivo"}
          <input
            type="file"
            accept={accept}
            className="sr-only"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setBusy(true);
              setMsg("");
              try {
                onChange(await uploadAttachment(householdId, folder, file));
              } catch (err) {
                setMsg(ptError(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
      )}
      {msg && <p role="alert" className="mt-1 text-sm text-danger">{msg}</p>}
    </div>
  );
}
