"use client";

import { Fragment, useSyncExternalStore, type ReactNode } from "react";

const QUERY = "(min-width: 1024px)";
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/** Duas colunas no computador: cada bloco vai para a coluna mais curta, na ordem da lista, sem buracos entre eles. */
export function Masonry<T>({
  items,
  weight,
  render,
  getKey,
  className = "",
}: {
  items: T[];
  /** Altura aproximada do bloco (ex.: número de linhas). */
  weight: (item: T) => number;
  render: (item: T) => ReactNode;
  getKey: (item: T) => string;
  className?: string;
}) {
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
  if (!wide || items.length < 2) {
    return (
      <div className={`flex flex-col gap-4 ${className}`}>
        {items.map((it) => (
          <Fragment key={getKey(it)}>{render(it)}</Fragment>
        ))}
      </div>
    );
  }
  const cols: T[][] = [[], []];
  const h = [0, 0];
  for (const it of items) {
    const c = h[0] <= h[1] ? 0 : 1;
    cols[c].push(it);
    h[c] += weight(it);
  }
  return (
    <div className={`grid grid-cols-2 items-start gap-4 ${className}`}>
      {cols.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-col gap-4">
          {col.map((it) => (
            <Fragment key={getKey(it)}>{render(it)}</Fragment>
          ))}
        </div>
      ))}
    </div>
  );
}
