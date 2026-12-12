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
      className="m-0 mt-auto w-full max-w-none rounded-t-[28px] bg-surface p-0 text-foreground backdrop:bg-black/30 backdrop:backdrop-blur-sm md:m-auto md:max-w-lg md:rounded-[28px]"
    >
      <div className="pb-safe max-h-[85dvh] overflow-y-auto">
        <div className="sticky top-0 flex items-center gap-2 bg-surface px-5 pt-4 pb-2">
          <h2 className="flex-1 text-xl font-medium tracking-[-0.03em]">{title}</h2>
          <button onClick={onClose} className="btn-ghost size-11 px-0" aria-label="Fechar">
            <X className="size-5" />
          </button>
        </div>
        <div className="px-5 pt-2 pb-5">{open && children}</div>
      </div>
    </dialog>
  );
}
