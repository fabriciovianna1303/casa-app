import "server-only";
import { z } from "zod";
import { CATEGORY_IDS } from "./categories";

/** Formato que a IA (Gemini) devolve. Tudo que não estiver na fonte fica null/vazio e entra em "incertos". */
export const RecipeDraftSchema = z.object({
  is_recipe: z.boolean().describe("true se o texto/imagem contém uma receita com ingredientes ou modo de preparo"),
  title: z.string().describe("Título curto da receita em português"),
  servings: z.number().int().nullable().describe("Porções, se informado"),
  total_minutes: z.number().int().nullable().describe("Tempo total em minutos, se informado"),
  ingredients: z.array(
    z.object({
      quantity: z.number().nullable().describe("Quantidade numérica: 0.5 para meia, 1.5 para uma e meia; null para 'a gosto'"),
      unit: z.string().nullable().describe("Unidade em português: g, kg, ml, l, xícara, colher de sopa, colher de chá, un, dente, pitada, lata, maço"),
      item: z.string().describe("Ingrediente, sem a quantidade. Ex.: farinha de trigo"),
      note: z.string().nullable().describe("Detalhe: 'picada', 'em temperatura ambiente', 'a gosto'"),
      uncertain: z.boolean().describe("true se a quantidade ou o item foi deduzido e não está claro na fonte"),
    }),
  ),
  steps: z.array(z.string()).describe("Modo de preparo em passos curtos, na ordem"),
  tips: z.array(z.string()).describe("Dicas que aparecem na fonte"),
  tags: z.array(z.string()).describe("Até 5 tags em minúsculas: doce, salgado, jantar, sem glúten, airfryer..."),
  category: z.enum(CATEGORY_IDS).nullable().describe("Tipo da receita: doces, bolos, paes, cafe (café da manhã), salgados, massas, carnes, aves, peixes, saladas, sopas, acompanhamentos, bebidas ou outros"),
  uncertain_fields: z.array(z.enum(["title", "servings", "total_minutes", "ingredients", "steps"])).describe("Campos em que você não tem certeza"),
});
export type RecipeDraft = z.infer<typeof RecipeDraftSchema>;

const SYSTEM = `Você transforma a legenda ou o texto de um vídeo de receita (Instagram, TikTok, YouTube) numa receita estruturada em português do Brasil.
Regras:
- Use só o que está na fonte (texto e imagem). Não invente ingredientes, quantidades nem passos. Se algo não estiver claro, deixe null e marque como incerto.
- Ignore hashtags, chamadas para seguir/curtir, cupons e propaganda.
- Converta frações para número (1/2 → 0.5). Mantenha as medidas caseiras como estão (xícara, colher de sopa).
- Passos curtos e no imperativo ("Misture...", "Leve ao forno...").
- Se o texto não for uma receita, responda is_recipe=false e listas vazias.`;

export class ExtractionUnavailable extends Error {}
/** Todos os modelos grátis ocupados ou sem cota agora. */
export class ExtractionBusy extends Error {}

/** Modelos do Gemini na ordem de tentativa; o primeiro pode ser trocado com GEMINI_MODEL.
 *  Quando um está sobrecarregado (503) ou sem cota (429), tenta o próximo. */
const MODELS = [...new Set([process.env.GEMINI_MODEL || "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"])];
const BUSY = new Set([429, 500, 503, 504]);
const BASE = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/$/, "");
const SCHEMA = z.toJSONSchema(RecipeDraftSchema, { target: "draft-2020-12" });
const MAX_IMAGE = 4 * 1024 * 1024;

/** Capa do post em base64 (o Gemini não busca URLs de imagem por conta própria). */
async function inlineImage(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const type = r.headers.get("content-type")?.split(";")[0].trim() ?? "";
  if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) throw new Error(`capa indisponível (${r.status})`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.byteLength > MAX_IMAGE) throw new Error("capa grande demais");
  return { inlineData: { mimeType: type, data: buf.toString("base64") } };
}

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
};

export async function extractRecipe(input: { text: string; title?: string | null; imageUrl?: string | null }): Promise<RecipeDraft | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ExtractionUnavailable("Extração automática não configurada.");
  const parts: Record<string, unknown>[] = [];
  if (input.imageUrl) parts.push(await inlineImage(input.imageUrl));
  parts.push({
    text: `${input.title ? `Título do post: ${input.title}\n\n` : ""}Texto da fonte:\n<fonte>\n${input.text.slice(0, 12000)}\n</fonte>`,
  });
  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: "user", parts }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: SCHEMA, maxOutputTokens: 8000 },
  });
  let body: GeminiResponse = {};
  let lastError = "";
  let busy = false;
  for (const model of MODELS) {
    const res = await fetch(`${BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: payload,
      signal: AbortSignal.timeout(40_000),
    }).catch((e: Error) => ({ ok: false, status: 504, json: async () => ({ error: { message: e.message } }) }) as const);
    body = (await res.json().catch(() => ({}))) as GeminiResponse;
    if (res.ok) {
      lastError = "";
      break;
    }
    lastError = `Gemini ${res.status} (${model}): ${body.error?.message ?? "sem detalhe"}`;
    busy = BUSY.has(res.status);
    if (!busy) break;
  }
  if (lastError) throw busy ? new ExtractionBusy(lastError) : new Error(lastError);
  if (body.promptFeedback?.blockReason) return null;
  const cand = body.candidates?.[0];
  if (!cand || cand.finishReason === "SAFETY" || cand.finishReason === "PROHIBITED_CONTENT") return null;
  const text = (cand.content?.parts ?? []).filter((p) => !p.thought && p.text).map((p) => p.text).join("");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Gemini devolveu JSON inválido (${cand.finishReason ?? "?"})`);
  }
  // Tipo de receita é opcional: sem ele, o app adivinha pelo título
  const parsed = RecipeDraftSchema.safeParse({ category: null, ...(json as object) });
  if (!parsed.success) throw new Error("Gemini devolveu receita fora do formato");
  return parsed.data;
}
