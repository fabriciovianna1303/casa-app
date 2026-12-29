import { describe, expect, it } from "vitest";
import { imageType, photoSlices } from "@/lib/recipes/photos";

describe("fotos de receita", () => {
  it("foto e print comuns ficam inteiros", () => {
    expect(photoSlices(3024, 4032)).toEqual([{ y: 0, h: 4032 }]);
    expect(photoSlices(1170, 2532)).toEqual([{ y: 0, h: 2532 }]);
  });
  it("print comprido vira pedaços que cobrem tudo, com sobra entre eles", () => {
    const s = photoSlices(1170, 9000);
    expect(s).toHaveLength(4);
    expect(s[0].y).toBe(0);
    expect(s[3].y + s[3].h).toBe(9000);
    for (let i = 1; i < s.length; i++) expect(s[i].y).toBeLessThan(s[i - 1].y + s[i - 1].h);
  });
  it("respeita as vagas que restam", () => {
    expect(photoSlices(1170, 9000, 2)).toHaveLength(2);
    expect(photoSlices(1170, 9000, 1)).toHaveLength(1);
  });
  it("reconhece a imagem pelo conteúdo", () => {
    const of = (s: string) => imageType(Uint8Array.from(s, (c) => c.charCodeAt(0)));
    expect([of("\xff\xd8\xff\xe0"), of("\x89PNG"), of("RIFF1234WEBP"), of("<svg>"), of("")]).toEqual(["image/jpeg", "image/png", "image/webp", null, null]);
  });
});
