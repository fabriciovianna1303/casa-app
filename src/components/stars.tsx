"use client";

import { useRef, useState } from "react";
import { Star } from "lucide-react";
import { ratingAt, ratingText, starsText } from "@/lib/recipes/rating";

/** Fileira de cinco estrelas, com meia estrela. Todas as células têm a mesma largura, para o toque cair na estrela certa. */
function Row({ value, size, pad }: { value: number; size: string; pad: string }) {
  return (
    <span className="flex" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className={pad}>
          <span className={`relative block ${size}`}>
            <Star className="size-full text-foreground/35" strokeWidth={1.5} />
            <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${Math.max(0, Math.min(1, value - i)) * 100}%` }}>
              <Star className={`max-w-none fill-star text-star ${size}`} strokeWidth={1.5} />
            </span>
          </span>
        </span>
      ))}
    </span>
  );
}

/** Nota só para leitura (cartões da lista) */
export function Stars({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-1.5" role="img" aria-label={`Nota: ${starsText(value)}`}>
      <Row value={value} size="size-4" pad="pr-0.5" />
      <span className="text-sm font-medium tabular-nums" aria-hidden>{ratingText(value)}</span>
    </span>
  );
}

/** Nota editável: toque ou arraste; no teclado, as setas mudam de meia em meia estrela. */
export function StarInput({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const at = (x: number) => {
    const r = ref.current!.getBoundingClientRect();
    return ratingAt((x - r.left) / r.width);
  };
  const shown = drag ?? value ?? 0;
  const keys: Record<string, number> = { ArrowRight: shown + 0.5, ArrowUp: shown + 0.5, ArrowLeft: shown - 0.5, ArrowDown: shown - 0.5, Home: 0, End: 5 };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label="Nota da receita"
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={shown}
        aria-valuetext={value == null && drag == null ? "Sem avaliação" : starsText(shown)}
        className="-ml-1 cursor-pointer touch-pan-y rounded-xl py-1.5 select-none"
        data-testid="star-input"
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(at(e.clientX));
        }}
        onPointerMove={(e) => drag != null && setDrag(at(e.clientX))}
        onPointerUp={(e) => {
          if (drag == null) return;
          setDrag(null);
          onChange(at(e.clientX));
        }}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(e) => {
          if (!(e.key in keys)) return;
          e.preventDefault();
          onChange(Math.max(0, Math.min(5, keys[e.key])));
        }}
      >
        <Row value={shown} size="size-7" pad="px-1" />
      </div>
      <span className="text-sm tabular-nums" aria-hidden>{value == null && drag == null ? "Sem avaliação" : `${ratingText(shown)} de 5`}</span>
      {value == null ? (
        <button type="button" className="min-h-9 text-sm text-foreground/70 underline underline-offset-4" onClick={() => onChange(0)}>Dar nota 0</button>
      ) : (
        <button type="button" className="min-h-9 text-sm text-foreground/70 underline underline-offset-4" onClick={() => onChange(null)}>Tirar nota</button>
      )}
    </div>
  );
}
