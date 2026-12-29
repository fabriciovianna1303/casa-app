import { readScreen, removeScreen, writeScreen } from "../screen-cache";
import type { KitchenTimer } from "./timers";

/** Onde a pessoa parou no modo cozinha. Fica só no aparelho, por 12 h, para voltar depois de recarregar ou sair sem querer. */
export type CookSession = { step: number; servings: number | null; timers: KitchenTimer[]; savedAt: number };

const KEEP = 12 * 3600 * 1000;
const key = (recipeId: string) => `cozinha:${recipeId}`;

export function readCook(recipeId: string, steps: number, now = Date.now()): CookSession | null {
  const s = readScreen<CookSession>(key(recipeId));
  if (!s || !Array.isArray(s.timers)) return null;
  // Um cronômetro longo (massa na geladeira) segura a sessão até tocar
  const until = Math.max(s.savedAt, ...s.timers.map((t) => t.endsAt ?? 0)) + KEEP;
  if (!steps || now > until) {
    removeScreen(key(recipeId));
    return null;
  }
  return { ...s, step: Math.min(Math.max(0, s.step), steps - 1) };
}

export const writeCook = (recipeId: string, s: Omit<CookSession, "savedAt">) => writeScreen(key(recipeId), { ...s, savedAt: Date.now() });
export const clearCook = (recipeId: string) => removeScreen(key(recipeId));
