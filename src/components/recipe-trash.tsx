"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { removeAttachment } from "@/lib/attachments";
import type { Recipe } from "@/lib/types";
import { TOAST_ACTION_MS, useToast } from "./toast";

type Item = Pick<Recipe, "id" | "title" | "photo_path">;
const TrashContext = createContext<{ hidden: ReadonlySet<string>; remove: (r: Item) => void } | null>(null);

export function useRecipeTrash() {
  const ctx = useContext(TrashContext);
  if (!ctx) throw new Error("useRecipeTrash fora do RecipeTrashProvider");
  return ctx;
}

/**
 * Excluir receita com um toque. A receita some na hora, mas só sai do banco quando o "Desfazer" acaba:
 * apagar leva junto os ingredientes e o cardápio, e isso não teria volta.
 * Se o app fechar antes, a receita continua lá: o erro é sempre para o lado de não perder.
 */
export function RecipeTrashProvider({ children }: { children: React.ReactNode }) {
  const { show, hide } = useToast();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const waiting = useRef(new Map<string, { item: Item; timer: ReturnType<typeof setTimeout> }>());

  const restore = useCallback((id: string) => {
    setHidden((h) => new Set([...h].filter((x) => x !== id)));
  }, []);

  const commit = useCallback(async (id: string) => {
    const w = waiting.current.get(id);
    if (!w) return;
    clearTimeout(w.timer);
    waiting.current.delete(id);
    const { error } = await createClient().from("recipes").delete().eq("id", id);
    if (error) {
      restore(id);
      return show({ tone: "erro", text: `Não foi possível excluir “${w.item.title}”. ${ptError(error)}` });
    }
    if (w.item.photo_path) removeAttachment(w.item.photo_path);
  }, [restore, show]);

  const remove = useCallback((item: Item) => {
    if (waiting.current.has(item.id)) return;
    // O aviso mostra um "Desfazer" por vez: a anterior já sai de vez
    for (const id of [...waiting.current.keys()]) commit(id);
    setHidden((h) => new Set(h).add(item.id));
    waiting.current.set(item.id, { item, timer: setTimeout(() => commit(item.id), TOAST_ACTION_MS) });
    show({
      text: `“${item.title}” excluída`,
      action: {
        label: "Desfazer",
        run: () => {
          const w = waiting.current.get(item.id);
          if (!w) return;
          clearTimeout(w.timer);
          waiting.current.delete(item.id);
          restore(item.id);
        },
      },
    });
  }, [commit, restore, show]);

  // Saiu do app com o aviso na tela: exclui já, e o "Desfazer" some junto
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState !== "hidden" || !waiting.current.size) return;
      hide();
      for (const id of [...waiting.current.keys()]) commit(id);
    };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, [commit, hide]);

  const value = useMemo(() => ({ hidden, remove }), [hidden, remove]);
  return <TrashContext.Provider value={value}>{children}</TrashContext.Provider>;
}
