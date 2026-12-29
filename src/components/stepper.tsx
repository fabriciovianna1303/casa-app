"use client";

import { useEffect, useRef } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";

/** O botão tem 32 de altura; a área que responde ao dedo passa dele e chega a 44. */
const TOUCH = "relative before:absolute before:-inset-y-1.5";

/** Pílula verde-limão que põe o produto; do mesmo tamanho do Stepper, para nada pular na tela. */
export function AddButton({ label, onClick, type = "button" }: { label: string; onClick?: () => void; type?: "button" | "submit" }) {
  return <button type={type} onClick={onClick} aria-label={label} className={`h-8 w-22 shrink-0 rounded-full bg-lime text-[13px] font-semibold text-foreground ${TOUCH} before:inset-x-0`}>ADD</button>;
}

/**
 * Quantidade no padrão do app: ADD quando é zero; depois, − número +.
 * trash: no último passo o − vira lixeira. min/max: o botão apaga no limite.
 */
export function Stepper({ name, value, text, add, trash, min = 0, max = Infinity, lessLabel, moreLabel, onStep }: {
  name: string;
  value: number;
  /** O que aparece no meio, com a unidade; sem ele, o número. */
  text?: string;
  /** Nome do botão ADD. Sem ele, a pílula preta aparece sempre. */
  add?: string;
  /** Nome da lixeira; use quando o próximo − tira o item. */
  trash?: string;
  min?: number;
  max?: number;
  lessLabel?: string;
  moreLabel?: string;
  onStep: (dir: 1 | -1) => void;
}) {
  const root = useRef<HTMLSpanElement>(null);
  const used = useRef(false);
  const zero = !!add && value <= 0;
  const before = useRef(zero);
  useEffect(() => {
    // O botão tocado saiu da tela: o foco do teclado segue no que ficou no lugar
    if (used.current && before.current !== zero) [...(root.current?.querySelectorAll("button") ?? [])].at(-1)?.focus({ preventScroll: true });
    used.current = false;
    before.current = zero;
  });
  const step = (dir: 1 | -1) => {
    used.current = true;
    onStep(dir);
  };
  const button = `flex h-8 w-7 shrink-0 items-center justify-center rounded-full disabled:opacity-40 ${TOUCH}`;
  return (
    <span ref={root} className="inline-flex shrink-0">
      {zero ? (
        <AddButton label={add} onClick={() => step(1)} />
      ) : (
        <span role="group" aria-label={name} className="inline-flex h-8 min-w-22 items-center justify-between rounded-full bg-accent text-accent-fg">
          <button type="button" className={`${button} before:-left-3 before:-right-1`} disabled={value <= min} onClick={() => step(-1)} aria-label={trash ?? lessLabel ?? `Diminuir ${name}`}>
            {trash ? <Trash2 className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
          </button>
          <span className="flex-1 text-center text-sm font-semibold whitespace-nowrap tabular-nums" aria-live="polite">{text ?? value}</span>
          <button type="button" className={`${button} before:-left-1 before:-right-3`} disabled={value >= max} onClick={() => step(1)} aria-label={moreLabel ?? `Aumentar ${name}`}><Plus className="size-3.5" aria-hidden /></button>
        </span>
      )}
    </span>
  );
}

/** Porções de receita: mínimo 1, sem ADD. */
export function Portions({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return <Stepper name="Porções" value={value} text={`${value} ${value === 1 ? "porção" : "porções"}`} min={1} max={100} lessLabel="Menos porções" moreLabel="Mais porções" onStep={(dir) => onChange(value + dir)} />;
}
