"use client";

import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";

/** Largura do botão Excluir quando a linha para aberta. */
const OPEN = 96;
/** Abaixo disso ainda pode ser um toque. */
const SLOP = 8;

/**
 * Linha que desliza para a esquerda: um pouco mostra Excluir; passar da metade exclui direto.
 * Quem não desliza precisa de outro caminho na própria linha (no carrinho, o − até zero).
 */
export function SwipeRow({ label, open, onOpenChange, onDelete, children }: {
  /** Nome do botão, como "Excluir Café do carrinho". */
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  children: React.ReactNode;
}) {
  const drag = useRef<{ x: number; y: number; base: number; width: number; dx: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const [dx, setDx] = useState<number | null>(null);
  const shown = dx ?? (open ? -OPEN : 0);

  function end(finished: boolean) {
    const d = drag.current;
    drag.current = null;
    setDx(null);
    if (!d?.moved) return;
    if (finished && d.dx <= -d.width / 2) return onDelete();
    onOpenChange(finished && d.dx <= -OPEN / 2);
  }

  return (
    <div className="relative overflow-hidden">
      {/* Só a largura descoberta: atrás da linha inteira, o vermelho vazava um fio na borda */}
      <div style={{ width: Math.max(OPEN, -shown) }} className={`absolute inset-y-0 right-0 rounded-r-2xl bg-danger ${shown ? "" : "invisible"}`}>
        <button type="button" onClick={onDelete} aria-label={label} style={{ width: OPEN }} className="absolute inset-y-0 right-0 flex items-center justify-center gap-1.5 text-sm font-medium text-surface">
          <Trash2 className="size-4" aria-hidden /> Excluir
        </button>
      </div>
      <div
        className={`relative touch-pan-y bg-surface select-none ${dx == null ? "transition-transform duration-200 motion-reduce:transition-none" : ""}`}
        style={{ transform: `translateX(${shown}px)` }}
        onPointerDown={(e) => {
          swallowClick.current = false;
          if (!e.isPrimary || e.button) return;
          drag.current = { x: e.clientX, y: e.clientY, base: shown, width: e.currentTarget.offsetWidth, dx: shown, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const by = e.clientX - d.x;
          if (!d.moved) {
            if (Math.abs(by) < SLOP || Math.abs(by) < Math.abs(e.clientY - d.y)) return;
            d.moved = swallowClick.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          d.dx = Math.max(-d.width, Math.min(0, d.base + by));
          setDx(d.dx);
        }}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
        onPointerLeave={() => !drag.current?.moved && (drag.current = null)}
        // Deslizar começando em cima do − ou do + não muda a quantidade
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {children}
      </div>
    </div>
  );
}
