/** Fotos e prints de receita: reduzidos no aparelho e enviados direto para a leitura (não ficam guardados). */
export const MAX_PHOTOS = 6;
/** O servidor aceita pedidos de até 4,5 MB: 6 imagens deste tamanho cabem com folga. */
export const MAX_PHOTO_BYTES = 650 * 1024;
/** Área que mantém letra miúda legível sem pesar */
const MAX_AREA = 3_200_000;
/** Print rolado, muito comprido: vira pedaços, senão a letra some ao reduzir */
const MAX_RATIO = 2.6;

/** Cortes de cima para baixo, com sobra entre eles para não partir uma linha ao meio. */
export function photoSlices(width: number, height: number, max = MAX_PHOTOS): { y: number; h: number }[] {
  if (height / width <= MAX_RATIO) return [{ y: 0, h: height }];
  const n = Math.min(max, Math.ceil(height / (width * 2)));
  if (n < 2) return [{ y: 0, h: height }];
  const overlap = Math.round(width * 0.12);
  const step = height / n;
  return Array.from({ length: n }, (_, i) => {
    const y = Math.max(0, Math.round(i * step) - (i ? overlap : 0));
    return { y, h: Math.min(height, Math.round((i + 1) * step)) - y };
  });
}

/** Tipo pela assinatura do arquivo: o nome e o tipo informado podem mentir. */
export function imageType(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file);
  } catch {
    // Alguns navegadores só abrem HEIC (foto do iPhone) por <img>
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } catch {
      throw new Error("Não deu para abrir essa imagem. Tire um print dela ou salve como JPG e envie de novo.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Prepara uma imagem escolhida: JPEG leve, em pé, em pedaços quando é um print comprido. */
export async function preparePhoto(file: File, room = MAX_PHOTOS): Promise<Blob[]> {
  const img = await decode(file);
  const width = "naturalWidth" in img ? img.naturalWidth : img.width;
  const height = "naturalHeight" in img ? img.naturalHeight : img.height;
  const out: Blob[] = [];
  for (const { y, h } of photoSlices(width, height, room)) {
    let scale = Math.min(1, Math.sqrt(MAX_AREA / (width * h)));
    let blob: Blob | null = null;
    for (let i = 0; i < 6; i++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d")!;
      // Print com fundo transparente viraria texto preto em fundo preto
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, y, width, h, 0, 0, canvas.width, canvas.height);
      blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", i ? 0.72 : 0.85));
      if (blob && blob.size <= MAX_PHOTO_BYTES) break;
      if (i) scale *= 0.82;
    }
    if (!blob || blob.size > MAX_PHOTO_BYTES) throw new Error("Não deu para preparar essa imagem. Tente uma foto menor.");
    out.push(blob);
  }
  if ("close" in img) img.close();
  return out;
}
