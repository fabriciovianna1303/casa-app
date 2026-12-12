import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

/** Formato que a IA devolve. Tudo que não estiver na fonte fica null/vazio e entra em "incertos". */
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

export async function extractRecipe(input: { text: string; title?: string | null; imageUrl?: string | null }): Promise<RecipeDraft | null> {
  if (!process.env.ANTHROPIC_API_KEY) throw new ExtractionUnavailable("Extração automática não configurada.");
  const client = new Anthropic({ timeout: 55_000, maxRetries: 1 });
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (input.imageUrl) content.push({ type: "image", source: { type: "url", url: input.imageUrl } });
  content.push({
    type: "text",
    text: `${input.title ? `Título do post: ${input.title}\n\n` : ""}Texto da fonte:\n<fonte>\n${input.text.slice(0, 12000)}\n</fonte>`,
  });
  const res = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { effort: "low", format: betaZodOutputFormat(RecipeDraftSchema) },
    messages: [{ role: "user", content }],
  });
  if (res.stop_reason === "refusal") return null;
  return res.parsed_output ?? null;
}
