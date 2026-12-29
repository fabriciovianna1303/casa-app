import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { askAssistant, MAX_MESSAGES, MAX_QUESTION, recipeText, type ChatMessage } from "@/lib/recipes/assistant";
import { ExtractionBusy, ExtractionUnavailable } from "@/lib/recipes/extract";
import type { Recipe, RecipeIngredient } from "@/lib/types";

export const maxDuration = 60;

/** Perguntas por casa a cada 24 h (controle de custo da IA), separadas das leituras de receita. */
const DAILY_LIMIT = 40;

type Body = { recipeId?: unknown; servings?: unknown; messages?: unknown };

function readMessages(raw: unknown): ChatMessage[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_MESSAGES || raw.length % 2 === 0) return null;
  const out: ChatMessage[] = [];
  for (const [n, m] of raw.entries()) {
    const role = n % 2 ? "assistant" : "user";
    const text = typeof m?.text === "string" ? m.text.trim() : "";
    if (m?.role !== role || !text || text.length > (role === "user" ? MAX_QUESTION : 4000)) return null;
    out.push({ role, text });
  }
  return out;
}

const fail = (message: string, status: number) => NextResponse.json({ message }, { status });

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  const messages = readMessages(body?.messages);
  if (typeof body?.recipeId !== "string" || !messages) return fail("Pedido inválido.", 400);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("Faça login.", 401);
  // As regras do banco só devolvem receitas das casas da pessoa
  const { data: recipe } = await supabase.from("recipes").select("*").eq("id", body.recipeId).maybeSingle<Recipe>();
  if (!recipe) return fail("Receita não encontrada.", 404);

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const [used, ing] = await Promise.all([
    supabase.from("recipe_extractions").select("id", { count: "exact", head: true }).eq("household_id", recipe.household_id).eq("kind", "assistente").gte("created_at", since),
    supabase.from("recipe_ingredients").select("*").eq("recipe_id", recipe.id).order("position"),
  ]);
  // Sem conseguir contar, não gasta: o limite é o que segura o custo
  if (used.error || ing.error) return fail("Não foi possível abrir o assistente. Tente de novo.", 503);
  if ((used.count ?? 0) >= DAILY_LIMIT) return fail(`Limite de ${DAILY_LIMIT} perguntas por dia atingido. Volte amanhã.`, 429);

  const servings = Number.isInteger(body.servings) && Number(body.servings) >= 1 && Number(body.servings) <= 100 ? Number(body.servings) : null;
  const log = (ok: boolean) => supabase.from("recipe_extractions").insert({ household_id: recipe.household_id, ok, kind: "assistente" });
  try {
    const answer = await askAssistant(recipeText(recipe, (ing.data ?? []) as RecipeIngredient[], servings), messages);
    await log(!!answer);
    return NextResponse.json({ answer: answer ?? "Não consegui responder a isso. Tente perguntar de outro jeito." });
  } catch (err) {
    if (err instanceof ExtractionUnavailable) return fail("O assistente ainda não está ligado.", 503);
    console.error("assistente da receita falhou", err);
    if (err instanceof ExtractionBusy) return fail("O assistente está sobrecarregado agora. Tente de novo em alguns minutos.", 503);
    await log(false);
    return fail("O assistente falhou. Tente de novo.", 502);
  }
}
