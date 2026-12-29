"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { MatchTag } from "@/components/match-tag";
import { Sheet } from "@/components/sheet";
import { formatBRL } from "@/lib/format";
import { basketWithout, compareBasket, type BasketLine } from "@/lib/market-compare";

/** Menos itens em comum que isto: o resultado diz pouco sobre a compra toda. */
const FEW_LINES = 5;
/** Preço conferido há mais dias que isto ganha aviso. */
const OLD_DAYS = 3;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const daysSince = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);

/** Ranking dos mercados pela mesma cesta: só entram na soma os itens que todos os comparados têm. */
export function BasketCompare({ lines, storeName }: { lines: BasketLine[]; storeName: (id: string) => string }) {
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [onlyIdentical, setOnlyIdentical] = useState(false);
  const [panel, setPanel] = useState<"items" | "left" | null>(null);

  const basket = useMemo(() => compareBasket(lines, { choice, onlyIdentical }), [lines, choice, onlyIdentical]);
  // Quem mais encolhe a cesta: tirar este mercado aumentaria bem os itens em comum
  const shrinker = useMemo(() => {
    if (basket.stores.length < 3) return null;
    const [best] = basket.stores
      .map((s) => ({ storeId: s.storeId, lines: basketWithout(lines, s.storeId, { choice, onlyIdentical }) }))
      .sort((a, b) => b.lines - a.lines);
    return best.lines - basket.lines.length >= Math.max(2, basket.lines.length * 0.2) ? best : null;
  }, [basket, lines, choice, onlyIdentical]);

  const { stores, out, winner } = basket;
  if (stores.length + out.length < 2) return null;

  const n = basket.lines.length;
  const [first, second] = stores;
  const top = Math.max(...stores.map((s) => s.total), 1);
  const include = (storeId: string, on: boolean) => setChoice((c) => ({ ...c, [storeId]: on }));
  const all = [...stores.map((s) => s.storeId), ...out.map((o) => o.storeId)].sort((a, b) => storeName(a).localeCompare(storeName(b)));
  const oldest = (storeId: string) => {
    const dates = basket.lines.map((l) => l.offers.get(storeId)?.checkedAt).filter((d): d is string => !!d);
    return dates.length ? Math.max(...dates.map(daysSince)) : 0;
  };

  const headline =
    stores.length < 2
      ? "Escolha pelo menos dois mercados"
      : !n
        ? onlyIdentical
          ? "Nenhum item idêntico em todos"
          : "Nenhum item em comum"
        : winner
          ? `${storeName(winner)} sai ${formatBRL(second.total - first.total)} mais barato`
          : `${storeName(first.storeId)} e ${storeName(second.storeId)} empatam`;

  return (
    <div className="space-y-3 border-t border-foreground/10 pt-4" data-testid="store-compare">
      <div>
        <p className="text-sm text-foreground/75">Mesma cesta em todos os mercados</p>
        <p className="headline mt-1 text-2xl md:text-3xl" data-testid="compare-headline">{headline}</p>
        <p className="mt-1.5 text-xs text-foreground/75" data-testid="compare-coverage">
          {n} de {plural(lines.length, "item comparado", "itens comparados")}
          {n > 0 && winner && ` · ${storeName(second.storeId)} em segundo`}
          {n > 0 && !winner && stores.length > 1 && " · diferença menor que 1%"}
        </p>
        {n > 0 && n < FEW_LINES && stores.length > 1 && <p className="mt-1 text-xs font-medium">Poucos itens em comum: o resultado pode não valer para a lista toda.</p>}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Quais produtos entram">
        {[false, true].map((only) => (
          <button key={String(only)} type="button" aria-pressed={onlyIdentical === only} onClick={() => setOnlyIdentical(only)} className={`chip min-h-11 ${onlyIdentical === only ? "border-transparent bg-accent text-accent-fg" : ""}`}>
            {onlyIdentical === only && <Check className="size-3.5" aria-hidden />}
            {only ? "Só idênticos" : "Com similares"}
          </button>
        ))}
      </div>

      {n > 0 && stores.length > 1 && (
        <ol className="divide-y divide-foreground/10" aria-label="Mercados, do menor para o maior total">
          {stores.map((s, i) => {
            const days = oldest(s.storeId);
            return (
              <li key={s.storeId} className="py-2.5" data-testid="compare-store">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 font-medium">
                    {storeName(s.storeId)}
                    {s.storeId === winner && <span className="ml-2 rounded-full bg-foreground px-2 py-0.5 text-xs whitespace-nowrap text-background">menor total</span>}
                  </span>
                  <span className="text-lg font-medium tabular-nums">{formatBRL(s.total)}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-foreground/15" aria-hidden>
                  <div className="h-full rounded-full bg-foreground" style={{ width: `${(s.total / top) * 100}%` }} />
                </div>
                <div className="mt-1.5 flex justify-between gap-3 text-xs text-foreground/75">
                  <span>
                    {s.similar ? `≈ ${plural(s.similar, "similar", "similares")} na conta` : "= só idênticos"}
                    {days > OLD_DAYS && ` · preço de até ${days} dias atrás`}
                  </span>
                  {i > 0 && <span className="shrink-0 tabular-nums">+ {formatBRL(s.total - first.total)}</span>}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {out.some((o) => o.reason === "few") && (
        <ul className="space-y-1.5 rounded-2xl bg-surface-2 p-3 text-sm" data-testid="compare-out">
          {out
            .filter((o) => o.reason === "few")
            .map((o) => (
              <li key={o.storeId} className="flex items-center justify-between gap-3">
                <span>
                  {storeName(o.storeId)} ficou fora: tem só {plural(o.covered, "item", "itens")}, menos da metade do mercado mais completo.
                </span>
                <button type="button" className="btn-secondary shrink-0 px-4" onClick={() => include(o.storeId, true)} aria-label={`Incluir ${storeName(o.storeId)} na comparação`}>
                  Incluir
                </button>
              </li>
            ))}
        </ul>
      )}
      {shrinker && (
        <p className="text-xs text-foreground/75">
          Sem o {storeName(shrinker.storeId)}, seriam {shrinker.lines} itens em comum.
        </p>
      )}

      <p className="text-sm text-foreground/75" id="compare-stores">Mercados comparados: toque para tirar ou incluir</p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="compare-stores">
        {all.map((id) => {
          const on = stores.some((s) => s.storeId === id);
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => include(id, !on)} className={`chip min-h-11 ${on ? "" : "border-dashed text-foreground/75 line-through"}`}>
              {on && <Check className="size-3.5" aria-hidden />}
              {storeName(id)}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        {n > 0 && (
          <button type="button" className="btn-secondary px-4" onClick={() => setPanel("items")} data-testid="compare-items">
            {n === 1 ? "Ver o item comparado" : `Ver os ${n} itens`}
          </button>
        )}
        {basket.left.length > 0 && (
          <button type="button" className="btn-ghost px-4" onClick={() => setPanel("left")} data-testid="compare-left">
            {plural(basket.left.length, "item ficou fora", "itens ficaram fora")}
          </button>
        )}
      </div>
      <p className="text-xs text-foreground/75">Valores para comparar: tamanhos diferentes são convertidos para a mesma quantidade. No caixa, você paga a embalagem inteira.</p>

      <Sheet open={panel === "items"} title="Itens comparados" onClose={() => setPanel(null)}>
        <ul className="divide-y divide-border">
          {basket.lines.map((l) => (
            <li key={l.id}>
              <LineOffers line={l} stores={stores.map((s) => s.storeId)} storeName={storeName} />
            </li>
          ))}
        </ul>
      </Sheet>
      <Sheet open={panel === "left"} title="Fora da comparação" onClose={() => setPanel(null)}>
        <p className="mb-2 text-sm text-muted">Só entra na soma o item que todos os mercados comparados têm.</p>
        <ul className="divide-y divide-border">
          {basket.left.map(({ line, missingIn }) => (
            <li key={line.id} className="py-3 text-sm">
              <p className="font-medium">{line.name}</p>
              <p className="text-muted">
                {!line.offers.size
                  ? "Sem preço em nenhum mercado"
                  : missingIn.length
                    ? `Sem produto equivalente em: ${missingIn.map(storeName).join(", ")}`
                    : "Só há similar em algum mercado"}
              </p>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}

/** Um item da cesta: fechado mostra o menor preço; aberto, cada mercado e o que muda no produto. */
function LineOffers({ line, stores, storeName }: { line: BasketLine; stores: string[]; storeName: (id: string) => string }) {
  const offers = stores.map((id) => ({ id, ...line.offers.get(id)! })).sort((a, b) => a.cost - b.cost);
  const similar = offers.filter((o) => o.differences.length).length;
  return (
    <details className="group" data-testid="compare-line">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm">
        <span className="min-w-0">
          <span className="block font-medium">{line.name}</span>
          <span className="block text-xs text-muted">{similar ? `≈ similar em ${similar} de ${offers.length} mercados` : "= idêntico em todos"}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 tabular-nums">
          {formatBRL(offers[0].cost)}
          <ChevronDown className="size-4 text-muted transition group-open:rotate-180" aria-hidden />
        </span>
      </summary>
      {line.wanted && <p className="text-xs">Sua referência: <span className="font-medium">{line.wanted}</span></p>}
      {line.base && <p className="pb-1 text-xs text-muted">Base da comparação: {line.base}</p>}
      <ul className="space-y-3 pt-1 pb-4 text-sm">
        {offers.map((o) => (
          <li key={o.id} className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{storeName(o.id)}</span>
                <MatchTag similar={o.differences.length > 0} />
              </p>
              {o.product && <p className="text-xs break-words text-muted">{o.product}</p>}
              {o.differences.length > 0 && <p className="text-xs">O que muda: {o.differences.join("; ")}</p>}
            </div>
            <div className="shrink-0 text-right">
              <p className="font-medium tabular-nums">{formatBRL(o.cost)}</p>
              {o.unit && (
                <p className="text-xs text-muted tabular-nums">
                  {formatBRL(o.unit.value)}/{o.unit.per}
                </p>
              )}
              {o.shelfPrice != null && Math.abs(o.shelfPrice - o.cost) > 0.01 && <p className="text-xs text-muted tabular-nums">na loja {formatBRL(o.shelfPrice)}</p>}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
