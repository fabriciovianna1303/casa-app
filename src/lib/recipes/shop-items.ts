import { createClient } from "../supabase/client";
import { guessSection } from "../grocery";
import type { GrocerySection } from "../types";
import type { ShopItem } from "./shopping";

/** Nomes que a casa já usa no Mercado e um jeito de pôr o setor nos itens novos. */
export async function loadCatalog(householdId: string) {
  const supabase = createClient();
  const [s, g] = await Promise.all([
    supabase.from("grocery_sections").select("*").eq("household_id", householdId),
    supabase.from("grocery_items").select("name").eq("household_id", householdId),
  ]);
  const sections = (s.data ?? []) as GrocerySection[];
  const names = ((g.data ?? []) as { name: string }[]).map((x) => x.name);
  const known = new Set(names.map((n) => n.toLowerCase()));
  return {
    names,
    withSection: (items: ShopItem[]) =>
      items.map(({ name, quantity, unit }) => ({ name, quantity, unit, section: known.has(name.toLowerCase()) ? null : guessSection(name, sections) })),
  };
}
