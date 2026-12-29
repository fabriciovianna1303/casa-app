import { formatBRL } from "@/lib/format";

/** Preço em destaque no fim da linha de um produto. Padrão das telas do Mercado: ação, foto, nome, preço. */
export function RowPrice({ value, muted = false }: { value: number; muted?: boolean }) {
  return (
    <span className={`block shrink-0 text-right text-lg leading-tight font-medium tracking-[-0.02em] whitespace-nowrap tabular-nums ${muted ? "text-muted" : ""}`} data-testid="row-price">
      {formatBRL(value)}
    </span>
  );
}
