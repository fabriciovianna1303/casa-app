// Código puro (sem "server-only"), para poder testar.

/** Tipo real da imagem pelos primeiros bytes (CDN que responde application/octet-stream, como a da Tok&Stok). */
export function sniffImage(body: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return "image/jpeg";
  if (body.length >= 8 && body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47) return "image/png";
  if (body.length >= 12 && String.fromCharCode(...body.subarray(0, 4)) === "RIFF" && String.fromCharCode(...body.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}
