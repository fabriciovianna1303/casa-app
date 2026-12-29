import { describe, expect, it } from "vitest";
import { pillClip, pillFrames, poseAt, type Track } from "./sliding-pill";

const bar: Track = { axis: "x", unit: "%", size: 20, step: 20, total: 100, radius: "22px" };
const side: Track = { axis: "y", unit: "rem", size: 2.75, step: 3, total: 14.75, radius: "1.375rem" };

describe("pílula deslizante", () => {
  it("parada, cobre exatamente o item", () => {
    expect(pillClip(bar, { c: 1, s: 0 })).toBe("inset(0 60.000% 0 20.000% round 22px)");
    expect(pillClip(side, { c: 4, s: 0 })).toBe("inset(12.000rem 0 0.000rem 0 round 1.375rem)");
  });

  it("estica até 55% e termina no tamanho normal", () => {
    const poses = Array.from({ length: 1001 }, (_, i) => poseAt({ c: 0, s: 0 }, 1, i / 1000));
    expect(Math.max(...poses.map((p) => p.s))).toBeCloseTo(0.55, 3);
    expect(poses[1000].c).toBe(1);
    expect(poses[1000].s).toBeCloseTo(0, 6);
  });

  it("interrompida, recomeça de onde estava", () => {
    const now = poseAt({ c: 0, s: 0 }, 4, 0.25);
    expect(pillFrames(bar, now, 0)[0].clipPath).toBe(pillClip(bar, now));
  });
});
