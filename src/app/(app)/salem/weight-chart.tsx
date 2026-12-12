"use client";

import { useState } from "react";
import { formatDay, formatShortDay } from "@/lib/dates";

type Point = { date: string; kg: number };
const kg = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} kg`;

/** Peso ao longo do tempo: uma linha, pontos, grade discreta e dica ao tocar. */
export function WeightChart({ points }: { points: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) {
    return <p className="text-sm text-muted">Registre o peso pelo menos duas vezes para ver o gráfico.</p>;
  }
  const W = 600;
  const H = 180;
  const pad = { l: 44, r: 16, t: 16, b: 28 };
  const t0 = Date.parse(points[0].date);
  const t1 = Date.parse(points[points.length - 1].date);
  const min = Math.min(...points.map((p) => p.kg));
  const max = Math.max(...points.map((p) => p.kg));
  const span = Math.max(0.5, max - min);
  const lo = Math.max(0, min - span * 0.25);
  const hi = max + span * 0.25;
  const x = (d: string) => pad.l + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ticks = [lo, (lo + hi) / 2, hi];
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join(" ");
  const h = hover != null ? points[hover] : null;

  return (
    <figure className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none select-none"
        role="img"
        aria-label={`Peso de ${kg(points[0].kg)} em ${formatDay(points[0].date)} para ${kg(points[points.length - 1].kg)} em ${formatDay(points[points.length - 1].date)}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          points.forEach((p, i) => {
            if (Math.abs(x(p.date) - px) < Math.abs(x(points[best].date) - px)) best = i;
          });
          setHover(best);
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">
              {t.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}
            </text>
          </g>
        ))}
        <text x={pad.l} y={H - 6} fontSize={12} fill="var(--muted)">{formatShortDay(points[0].date)}</text>
        <text x={W - pad.r} y={H - 6} fontSize={12} textAnchor="end" fill="var(--muted)">{formatShortDay(points[points.length - 1].date)}</text>
        {h && <line x1={x(h.date)} x2={x(h.date)} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeWidth={1} strokeDasharray="3 3" />}
        <path d={path} fill="none" stroke="var(--foreground)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={p.date + i} cx={x(p.date)} cy={y(p.kg)} r={hover === i ? 6 : 4} fill="var(--foreground)" stroke="var(--surface)" strokeWidth={2} />
        ))}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-xl bg-foreground px-2.5 py-1 text-xs text-background shadow"
          style={{ left: `${(x(h.date) / W) * 100}%` }}
          role="status"
        >
          {kg(h.kg)} · {formatDay(h.date)}
        </div>
      )}
      <table className="sr-only">
        <caption>Histórico de peso</caption>
        <thead><tr><th>Data</th><th>Peso</th></tr></thead>
        <tbody>{points.map((p, i) => <tr key={i}><td>{formatDay(p.date)}</td><td>{kg(p.kg)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
