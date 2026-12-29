/** Pílula deslizante dos menus: anda de um item ao outro e estica no meio do caminho. */
export const STRETCH = 0.55;
export const DURATION = 480;
const FRAMES = 30;

/** c: posição em itens (0 é o primeiro); s: quanto está esticada (0.55 = 55% mais comprida). */
export type Pose = { c: number; s: number };
/** Medidas ao longo do menu, na unidade dada: tamanho do item, distância entre itens e total. */
export type Track = { axis: "x" | "y"; unit: "%" | "rem"; size: number; step: number; total: number; radius: string };

/** Pose no instante t (0 a 1). Partindo do meio de outro movimento, aproveita o esticado que já havia. */
export function poseAt(from: Pose, to: number, t: number): Pose {
  const p = 1 - (1 - t) ** 3;
  return { c: from.c + (to - from.c) * p, s: Math.max(STRETCH * Math.sin(Math.PI * p), from.s * (1 - p)) };
}

/** Recorte que deixa à mostra só a pílula; por ser recorte, os cantos não deformam ao esticar. */
export function pillClip({ axis, unit, size, step, total, radius }: Track, { c, s }: Pose) {
  const middle = c * step + size / 2;
  const half = (size * (1 + s)) / 2;
  const start = `${Math.max(0, middle - half).toFixed(3)}${unit}`;
  const end = `${Math.max(0, total - middle - half).toFixed(3)}${unit}`;
  return axis === "x" ? `inset(0 ${end} 0 ${start} round ${radius})` : `inset(${start} 0 ${end} 0 round ${radius})`;
}

export const pillFrames = (track: Track, from: Pose, to: number) =>
  Array.from({ length: FRAMES + 1 }, (_, i) => ({ clipPath: pillClip(track, poseAt(from, to, i / FRAMES)) }));
