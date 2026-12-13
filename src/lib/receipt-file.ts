// Acha o QR Code da nota fiscal num arquivo: foto do QR, foto do cupom inteiro ou PDF recebido por e-mail.
// Só roda no navegador (canvas). O PDF é aberto pelo pdf.js, carregado sob demanda.
import jsQR from "jsqr";

const MAX_PDF_BYTES = 15 * 1024 * 1024;

/** Texto do QR Code (o link da Sefaz) ou null. */
export async function qrFromFile(file: File): Promise<string | null> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (isPdf) return qrFromPdf(file);
  const bmp = await createImageBitmap(file);
  try {
    return scanSource(bmp, bmp.width, bmp.height);
  } finally {
    bmp.close?.();
  }
}

type Source = CanvasImageSource;

/** Tenta a imagem inteira em alguns tamanhos e depois por partes (o QR fica no fim de um cupom comprido). */
function scanSource(src: Source, width: number, height: number): string | null {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const tryRegion = (sx: number, sy: number, sw: number, sh: number, max: number, invert = false) => {
    const scale = Math.min(1, max / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: invert ? "attemptBoth" : "dontInvert" });
    return code?.data ?? null;
  };

  for (const max of [1600, 1000, 2400]) {
    const found = tryRegion(0, 0, width, height, max, true);
    if (found) return found;
  }
  // Cupom inteiro na foto: o QR é pequeno perto do papel. Corta em faixas (de baixo para cima) e em quadrados.
  const tall = height > width * 1.3;
  const regions: [number, number, number, number][] = [];
  if (tall) {
    for (const frac of [0.45, 0.3]) {
      const h = Math.round(height * frac);
      for (let y = height - h; y >= 0; y -= Math.round(h / 2)) regions.push([0, y, width, h]);
    }
  }
  const side = Math.round(Math.min(width, height) * 0.6);
  for (let y = height - side; y >= 0; y -= Math.round(side / 2)) {
    for (let x = 0; x + side <= width; x += Math.max(1, Math.round(side / 2))) regions.push([x, y, side, side]);
    if (width > side) regions.push([width - side, y, side, side]);
  }
  for (const [x, y, w, h] of regions) {
    const found = tryRegion(x, y, w, h, 1400);
    if (found) return found;
  }
  return null;
}

async function qrFromPdf(file: File): Promise<string | null> {
  if (file.size > MAX_PDF_BYTES) throw new Error("PDF grande demais (máximo 15 MB).");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdf.js no próprio navegador, sem worker separado (o cupom tem uma ou duas páginas)
  const g = globalThis as { pdfjsWorker?: unknown };
  if (!g.pdfjsWorker) g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const pages = Math.min(doc.numPages, 4);
    for (let n = 1; n <= pages; n++) {
      const page = await doc.getPage(n);
      // 1) Link da Sefaz no próprio PDF (texto ou link clicável)
      const annots = (await page.getAnnotations().catch(() => [])) as { url?: string }[];
      const linked = annots.map((a) => a.url).find((u) => !!u && /gov\.br/i.test(u) && /[?&](p|chNFe)=/i.test(u));
      if (linked) return linked;
      const text = await page.getTextContent().catch(() => null);
      const joined = text ? (text.items as { str?: string }[]).map((i) => i.str ?? "").join("") : "";
      const inText = joined.match(/https?:\/\/[^\s"'<>]*gov\.br[^\s"'<>]*[?&]p=[^\s"'<>]+/i)?.[0];
      if (inText) return inText;
      // 2) Desenha a página e procura o QR Code
      for (const scale of [3, 2, 4]) {
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const found = scanSource(canvas, canvas.width, canvas.height);
        if (found) return found;
      }
    }
    return null;
  } finally {
    await doc.destroy();
  }
}
