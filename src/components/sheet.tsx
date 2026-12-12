"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

const DISCARD = "Descartar o que você digitou?";

/** Painel que sobe de baixo no celular e vira diálogo central no computador.
 *  Se a pessoa já digitou algo, tocar fora, Esc ou X perguntam antes de descartar. */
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
  const dirty = useRef(false);
  // O toque só fecha se começou E terminou no fundo (selecionar texto e soltar fora não conta)
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    dirty.current = false;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const askClose = () => {
    if (dirty.current && !window.confirm(DISCARD)) return;
    onClose();
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        // Esc: com texto digitado, pede confirmação
        if (dirty.current && !window.confirm(DISCARD)) e.preventDefault();
      }}
      onInput={() => (dirty.current = true)}
      onChange={() => (dirty.current = true)}
      onMouseDown={(e) => (pressedBackdrop.current = e.target === ref.current)}
      onClick={(e) => {
        if (e.target === ref.current && pressedBackdrop.current) askClose();
        pressedBackdrop.current = false;
      }}
      aria-label={title}
      className="m-0 mt-auto w-full max-w-none rounded-t-[28px] bg-surface p-0 text-foreground backdrop:bg-black/30 backdrop:backdrop-blur-sm md:m-auto md:max-w-lg md:rounded-[28px]"
    >
      <div className="pb-safe max-h-[85dvh] overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center gap-2 bg-surface px-5 pt-4 pb-2">
          <h2 className="flex-1 text-xl font-medium tracking-[-0.03em]">{title}</h2>
          <button onClick={askClose} className="btn-ghost size-11 px-0" aria-label="Fechar">
            <X className="size-5" />
          </button>
        </div>
        <div className="px-5 pt-2 pb-5">{open && children}</div>
      </div>
    </dialog>
  );
}
