"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/** Painel que sobe de baixo no celular e vira diálogo central no computador. */
export function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={title}
      className="m-0 mt-auto w-full max-w-none rounded-t-3xl bg-surface p-0 text-foreground backdrop:bg-black/40 md:m-auto md:max-w-lg md:rounded-3xl"
    >
      <div className="pb-safe max-h-[85dvh] overflow-y-auto">
        <div className="sticky top-0 flex items-center gap-2 border-b border-border bg-surface px-4 py-2">
          <h2 className="flex-1 font-semibold">{title}</h2>
          <button onClick={onClose} className="btn-ghost size-11 px-0" aria-label="Fechar">
            <X className="size-5" />
          </button>
        </div>
        <div className="p-4">{open && children}</div>
      </div>
    </dialog>
  );
}
