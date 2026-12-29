"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Botões em uma linha só. No toque, desliza; no computador, as setas aparecem quando há mais para o lado. */
export function ScrollRow({ children, ...group }: { children: React.ReactNode } & Pick<React.ComponentProps<"div">, "aria-label" | "aria-labelledby"> & { "data-testid"?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);
  // Sem lista de dependências: os botões mudam com os filtros e com a referência
  useEffect(measure);
  useEffect(() => {
    const watch = new ResizeObserver(measure);
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, [measure]);
  const move = (dir: 1 | -1) => box.current?.scrollBy({ left: dir * box.current.clientWidth * 0.7, behavior: "smooth" });
  const arrow = "absolute inset-y-0 hidden w-16 items-center md:flex";
  return (
    <div className="relative -mx-4 md:mx-0">
      <div ref={box} onScroll={measure} role="group" className="flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:px-0" {...group}>
        {children}
      </div>
      {/* O teclado já percorre os botões; as setas são só para o mouse */}
      {more.left && (
        <div className={`${arrow} left-0 bg-linear-to-r from-background from-60% to-transparent`} aria-hidden>
          <button type="button" tabIndex={-1} onClick={() => move(-1)} className="btn-ghost size-11 px-0"><ChevronLeft className="size-5" /></button>
        </div>
      )}
      {more.right && (
        <div className={`${arrow} right-0 justify-end bg-linear-to-l from-background from-60% to-transparent`} aria-hidden>
          <button type="button" tabIndex={-1} onClick={() => move(1)} className="btn-ghost size-11 px-0"><ChevronRight className="size-5" /></button>
        </div>
      )}
    </div>
  );
}
