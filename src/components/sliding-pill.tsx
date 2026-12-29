"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { DURATION, pillClip, pillFrames, poseAt, type Pose, type Track } from "@/lib/sliding-pill";

/**
 * Cópia do menu nas cores do item ativo, recortada no formato da pílula: o ícone clareia só onde ela passa.
 * Fica por cima dos links de verdade, sem receber toque nem ser lida em voz alta. active -1 esconde.
 */
export function SlidingPill({ track, active, className = "", children }: { track: Track; active: number; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const last = useRef(active);
  const move = useRef<{ animation: Animation; from: Pose; to: number } | null>(null);

  useLayoutEffect(() => {
    const previous = last.current;
    if (previous === active) return;
    last.current = active;
    const running = move.current?.animation.playState === "running" ? move.current : null;
    const from = running ? poseAt(running.from, running.to, Math.min(1, Number(running.animation.currentTime ?? 0) / DURATION)) : { c: previous, s: 0 };
    move.current?.animation.cancel();
    move.current = null;
    if (!ref.current || previous < 0 || active < 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    move.current = { animation: ref.current.animate(pillFrames(track, from, active), { duration: DURATION }), from, to: active };
  }, [active, track]);

  return (
    <ul
      ref={ref}
      aria-hidden
      data-pill
      className={`pointer-events-none absolute inset-0 bg-accent text-accent-fg ${active < 0 ? "invisible" : ""} ${className}`}
      style={{ clipPath: pillClip(track, { c: Math.max(0, active), s: 0 }) }}
    >
      {children}
    </ul>
  );
}
