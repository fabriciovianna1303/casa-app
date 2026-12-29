"use client";

import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { X } from "lucide-react";

const DISCARD = "Descartar o que você digitou?";

/**
 * Partes do painel com botão Salvar próprio (marcadas com data-sheet-own) avisam aqui se têm algo não salvo,
 * em vez de qualquer digitação nelas contar como "não salvo" até o painel fechar.
 */
const SheetDirty = createContext<((key: string, dirty: boolean) => void) | null>(null);

export function useSheetDirty(key: string, dirty: boolean) {
  const set = useContext(SheetDirty);
  useEffect(() => {
    set?.(key, dirty);
    return () => set?.(key, false);
  }, [set, key, dirty]);
}

const fromOwnSave = (e: React.SyntheticEvent) => e.target instanceof Element && !!e.target.closest("[data-sheet-own]");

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
  const typed = useRef(false);
  const parts = useRef(new Map<string, boolean>());
  const dirty = { get current() { return typed.current || [...parts.current.values()].some(Boolean); } };
  const setPart = useCallback((key: string, v: boolean) => {
    parts.current.set(key, v);
  }, []);
  // O toque só fecha se começou E terminou no fundo (selecionar texto e soltar fora não conta)
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    typed.current = false;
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
      // Um painel aberto por cima deste (ex.: uma pergunta) avisa aqui ao fechar: só vale o próprio
      onClose={(e) => e.target === e.currentTarget && onClose()}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        // Esc: com texto digitado, pede confirmação
        if (dirty.current && !window.confirm(DISCARD)) e.preventDefault();
      }}
      onInput={(e) => !fromOwnSave(e) && (typed.current = true)}
      onChange={(e) => !fromOwnSave(e) && (typed.current = true)}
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
        <div className="px-5 pt-2 pb-5">
          <SheetDirty.Provider value={setPart}>{open && children}</SheetDirty.Provider>
        </div>
      </div>
    </dialog>
  );
}
