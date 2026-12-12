"use client";

import { useId, useMemo, useRef, useState } from "react";

/** Cores das séries (validadas para daltonismo no fundo claro e no escuro). Sempre na mesma ordem, nunca recicladas. */
export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"] as const;

type Fmt = (v: number) => string;

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = (el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    if (!el) return;
    ro.current = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.current.observe(el);
  };
  return [w, ref] as const;
}

/* ---------------- Barras (uma série) ---------------- */

export type Bar = { key: string; label: string; long: string; value: number };

export function BarChart({ data, highlight, format, label, height = 180, onSelect }: { data: Bar[]; highlight?: string; format: Fmt; label: string; height?: number; onSelect?: (key: string) => void }) {
  const [w, ref] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const top = 22;
  const bottom = 22;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const plotH = height - top - bottom;
  const slot = w / Math.max(1, data.length);
  const barW = Math.min(36, Math.max(8, slot - 6));
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const shown = hover ?? data.findIndex((d) => d.key === highlight);

  return (
    <figure className="space-y-2">
      <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
        <svg width={w} height={height} role="img" aria-label={label} className="block overflow-visible">
          {[0.5, 1].map((f) => (
            <g key={f}>
              <line x1={0} x2={w} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" strokeDasharray="2 4" />
              <text x={0} y={y(max * f) - 4} className="fill-muted text-[10px]">{format(max * f)}</text>
            </g>
          ))}
          <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="var(--border)" />
          {data.map((d, i) => {
            const x = i * slot + (slot - barW) / 2;
            const h = Math.max(d.value > 0 ? 2 : 0, y(0) - y(d.value));
            const r = Math.min(4, barW / 2, h);
            const active = i === shown;
            const fill = d.key === highlight ? "var(--foreground)" : "color-mix(in srgb, var(--foreground) 28%, transparent)";
            return (
              <g key={d.key}>
                {h > 0 && (
                  <path
                    d={`M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + barW - r} Q${x + barW},${y(0) - h} ${x + barW},${y(0) - h + r} V${y(0)} Z`}
                    fill={fill}
                    opacity={hover != null && !active ? 0.6 : 1}
                  />
                )}
                <text x={x + barW / 2} y={height - 6} textAnchor="middle" className={`text-[10px] ${active ? "fill-foreground font-medium" : "fill-muted"}`}>
                  {d.label}
                </text>
                {/* área de toque maior que a barra */}
                <rect x={i * slot} y={top} width={slot} height={plotH + bottom} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => onSelect?.(d.key)} className={onSelect ? "cursor-pointer" : undefined} />
              </g>
            );
          })}
        </svg>
        {shown >= 0 && data[shown] && (
          <div
            className="pointer-events-none absolute -top-1 rounded-full bg-[#141414] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-white"
            style={shown * slot + slot / 2 > w / 2 ? { right: Math.max(0, w - (shown * slot + slot / 2) - 20) } : { left: Math.max(0, shown * slot + slot / 2 - 20) }}
            aria-hidden
          >
            {data[shown].long}: {format(data[shown].value)}
          </div>
        )}
      </div>
      <DataTable caption={label} head={["Mês", "Valor"]} rows={data.map((d) => [d.long, format(d.value)])} />
    </figure>
  );
}

/* ---------------- Linhas (até 3 séries) ---------------- */

export type Series = { id: string; name: string; points: { t: number; v: number }[] };

export function LineChart({
  series,
  reference,
  format,
  label,
  height = 170,
}: {
  series: Series[];
  reference?: { value: number; label: string } | null;
  format: Fmt;
  label: string;
  height?: number;
}) {
  const [w, ref] = useWidth();
  const [hoverT, setHoverT] = useState<number | null>(null);
  const clip = useId();
  const all = series.flatMap((s) => s.points);
  const vals = [...all.map((p) => p.v), ...(reference ? [reference.value] : [])];
  const t0 = Math.min(...all.map((p) => p.t));
  const t1 = Math.max(...all.map((p) => p.t));
  const lo0 = Math.min(...vals);
  const hi0 = Math.max(...vals);
  const pad = (hi0 - lo0) * 0.15 || hi0 * 0.05 || 1;
  const lo = Math.max(0, lo0 - pad);
  const hi = hi0 + pad;
  const left = 4;
  const right = 4;
  const top = 10;
  const bottom = 22;
  const x = (t: number) => (t1 === t0 ? w / 2 : left + ((t - t0) / (t1 - t0)) * (w - left - right));
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (height - top - bottom);
  const dateFmt = useMemo(() => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }), []);

  if (!all.length) return null;

  // Valor de cada série no instante sob o dedo (último ponto até ali: o preço vale até mudar)
  const at = (s: Series, t: number) => [...s.points].reverse().find((p) => p.t <= t) ?? null;

  function onMove(clientX: number, el: SVGSVGElement) {
    const r = el.getBoundingClientRect();
    const t = t0 + ((clientX - r.left - left) / (w - left - right)) * (t1 - t0);
    setHoverT(Math.min(t1, Math.max(t0, t)));
  }

  return (
    <figure className="space-y-2">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Legenda">
          {series.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full" style={{ background: SERIES[i] }} aria-hidden />
              {s.name}
            </li>
          ))}
          {reference && (
            <li className="flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-foreground/60" aria-hidden />
              {reference.label}
            </li>
          )}
        </ul>
      )}
      <div ref={ref} className="relative">
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={label}
          className="block touch-pan-y overflow-visible"
          onMouseMove={(e) => onMove(e.clientX, e.currentTarget)}
          onTouchMove={(e) => onMove(e.touches[0].clientX, e.currentTarget)}
          onMouseLeave={() => setHoverT(null)}
          onTouchEnd={() => setHoverT(null)}
        >
          <defs>
            <clipPath id={clip}>
              <rect x={0} y={0} width={w} height={height - bottom + 4} />
            </clipPath>
          </defs>
          <line x1={0} x2={w} y1={height - bottom} y2={height - bottom} stroke="var(--border)" />
          <text x={left} y={height - 6} className="fill-muted text-[10px]">{dateFmt.format(t0)}</text>
          <text x={w - right} y={height - 6} textAnchor="end" className="fill-muted text-[10px]">{dateFmt.format(t1)}</text>
          {reference && (
            <g>
              <line x1={0} x2={w} y1={y(reference.value)} y2={y(reference.value)} stroke="var(--foreground)" strokeOpacity={0.55} strokeDasharray="4 4" strokeWidth={1.5} />
              {series.length === 1 && (
                <text x={w - right} y={y(reference.value) - 5} textAnchor="end" className="fill-foreground text-[10px]">
                  {reference.label} {format(reference.value)}
                </text>
              )}
            </g>
          )}
          <g clipPath={`url(#${clip})`}>
            {series.map((s, i) => {
              // degraus: o preço fica igual até a próxima coleta
              const d = s.points
                .map((p, j) => (j === 0 ? `M${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}` : `H${x(p.t).toFixed(1)} V${y(p.v).toFixed(1)}`))
                .join(" ");
              const last = s.points[s.points.length - 1];
              return (
                <g key={s.id}>
                  <path d={d} fill="none" stroke={SERIES[i]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  <circle cx={x(last.t)} cy={y(last.v)} r={4} fill={SERIES[i]} stroke="var(--surface)" strokeWidth={2} />
                </g>
              );
            })}
          </g>
          {hoverT != null && (
            <g>
              <line x1={x(hoverT)} x2={x(hoverT)} y1={top} y2={height - bottom} stroke="var(--foreground)" strokeOpacity={0.3} />
              {series.map((s, i) => {
                const p = at(s, hoverT);
                return p ? <circle key={s.id} cx={x(hoverT)} cy={y(p.v)} r={4} fill={SERIES[i]} stroke="var(--surface)" strokeWidth={2} /> : null;
              })}
            </g>
          )}
        </svg>
        {hoverT != null && (
          <div
            className="pointer-events-none absolute top-0 space-y-0.5 rounded-2xl bg-[#141414] px-3 py-2 text-xs text-white"
            style={{ left: x(hoverT) > w / 2 ? undefined : x(hoverT) + 10, right: x(hoverT) > w / 2 ? w - x(hoverT) + 10 : undefined }}
            aria-hidden
          >
            <p className="text-white/60">{dateFmt.format(hoverT)}</p>
            {series.map((s, i) => {
              const p = at(s, hoverT);
              return p ? (
                <p key={s.id} className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: SERIES[i] }} />
                  {series.length > 1 && <span className="text-white/80">{s.name}</span>} <span className="font-medium">{format(p.v)}</span>
                </p>
              ) : null;
            })}
          </div>
        )}
      </div>
      <DataTable
        caption={label}
        head={["Data", ...series.map((s) => s.name)]}
        rows={[...new Set(all.map((p) => p.t))]
          .sort((a, b) => b - a)
          .slice(0, 30)
          .map((t) => [dateFmt.format(t), ...series.map((s) => (s.points.find((p) => p.t === t) ? format(s.points.find((p) => p.t === t)!.v) : "—"))])}
      />
    </figure>
  );
}

/** Tabela com os números do gráfico (para leitor de tela e para quem prefere ler). */
export function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <details className="text-xs">
      <summary className="inline-flex min-h-8 cursor-pointer items-center text-muted">Ver em tabela</summary>
      <table className="mt-2 w-full text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-muted">
            {head.map((h) => (
              <th key={h} scope="col" className="py-1 pr-2 font-normal">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              {r.map((c, j) => (j === 0 ? <th key={j} scope="row" className="py-1 pr-2 font-normal">{c}</th> : <td key={j} className="py-1 pr-2">{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
