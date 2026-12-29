import { createClient } from "../supabase/client";
import type { Recipe, RecipeIngredient } from "../types";
import { remapSteps } from "./parts";

export type IngredientDraft = { quantity: number | null; unit: string | null; item: string; note: string | null; section: string | null; used_in: number[]; uncertain?: boolean };
export type RecipeForm = Pick<Recipe, "title" | "source_url" | "source_platform" | "source_author" | "source_text" | "photo_path" | "servings" | "total_minutes" | "steps" | "tips" | "tags" | "category" | "periods" | "video_url"> & {
  ingredients: IngredientDraft[];
};

/** Cria ou atualiza a receita e troca a lista de ingredientes. */
export async function saveRecipe(householdId: string, form: RecipeForm, id?: string): Promise<string> {
  const supabase = createClient();
  const { ingredients, ...fields } = form;
  const row = {
    ...fields,
    title: fields.title.trim(),
    steps: fields.steps.map((s) => s.trim()).filter(Boolean),
    tips: fields.tips.map((s) => s.trim()).filter(Boolean),
    tags: [...new Set(fields.tags.map((s) => s.trim().toLowerCase()).filter(Boolean))].slice(0, 10),
  };
  // Passo em branco não é salvo: os números guardados nos ingredientes acompanham
  let kept = 0;
  const stepNumber = fields.steps.map((s) => (s.trim() ? ++kept : null));
  let recipeId = id;
  if (id) {
    const { error } = await supabase.from("recipes").update(row).eq("id", id);
    if (error) throw error;
    const { error: delErr } = await supabase.from("recipe_ingredients").delete().eq("recipe_id", id);
    if (delErr) throw delErr;
  } else {
    const { data, error } = await supabase.from("recipes").insert({ ...row, household_id: householdId }).select("id").single();
    if (error) throw error;
    recipeId = data.id as string;
  }
  const list = ingredients
    .filter((i) => i.item.trim())
    .map((i, position) => ({ recipe_id: recipeId, household_id: householdId, position, quantity: i.quantity, unit: i.unit?.trim() || null, item: i.item.trim(), note: i.note?.trim() || null, section: i.section?.trim().slice(0, 60) || null, used_in: remapSteps(i.used_in, (n) => stepNumber[n - 1] ?? null) }));
  if (list.length) {
    const { error } = await supabase.from("recipe_ingredients").insert(list);
    if (error) throw error;
  }
  return recipeId!;
}

export function toForm(recipe: Recipe, ingredients: RecipeIngredient[]): RecipeForm {
  return {
    title: recipe.title,
    source_url: recipe.source_url,
    source_platform: recipe.source_platform,
    source_author: recipe.source_author,
    source_text: recipe.source_text,
    photo_path: recipe.photo_path,
    servings: recipe.servings,
    total_minutes: recipe.total_minutes,
    steps: recipe.steps,
    tips: recipe.tips,
    tags: recipe.tags,
    category: recipe.category ?? null,
    periods: recipe.periods ?? [],
    video_url: recipe.video_url ?? null,
    ingredients: ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, item: i.item, note: i.note, section: i.section ?? null, used_in: i.used_in ?? [] })),
  };
}
