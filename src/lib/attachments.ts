import { createClient } from "./supabase/client";

const BUCKET = "anexos";
const MAX = 10 * 1024 * 1024;

/** Envia foto ou PDF para a pasta da casa. Fotos grandes são reduzidas antes. */
export async function uploadAttachment(householdId: string, folder: string, file: File): Promise<string> {
  if (file.size > MAX && !file.type.startsWith("image/")) throw new Error("Arquivo maior que 10 MB.");
  const body = file.type.startsWith("image/") && file.type !== "image/heic" ? await shrinkImage(file) : file;
  if (body.size > MAX) throw new Error("Arquivo maior que 10 MB.");
  const ext = body.type === "application/pdf" ? "pdf" : body.type === "image/png" ? "png" : body.type.startsWith("image/heic") ? "heic" : "jpg";
  const path = `${householdId}/${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await createClient().storage.from(BUCKET).upload(path, body, { contentType: body.type, upsert: false });
  if (error) throw error;
  return path;
}

export async function attachmentUrl(path: string): Promise<string | null> {
  const { data } = await createClient().storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

export async function removeAttachment(path: string) {
  await createClient().storage.from(BUCKET).remove([path]);
}

async function shrinkImage(file: File, maxSide = 1600): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res) => canvas.toBlob((b) => res(b ?? file), "image/jpeg", 0.85));
  } catch {
    return file;
  }
}
