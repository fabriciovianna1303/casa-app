"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChefHat, Clock, Heart, Plus, Search, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { searchRecipes, topTags } from "@/lib/recipes/search";
import type { Recipe } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { AttachmentPreview } from "@/components/attachment-field";

export function RecipeList() {
  const { household } = useHousehold();
  return <RecipeListInner key={household.id} />;
}

function RecipeListInner() {
  const { household } = useHousehold();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [ingredients, setIngredients] = useState(new Map<string, string[]>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("todas");

  useEffect(() => {
    const supabase = createClient();
    Promise.all([
      supabase.from("recipes").select("*").eq("household_id", household.id).order("created_at", { ascending: false }),
      supabase.from("recipe_ingredients").select("recipe_id, item").eq("household_id", household.id),
    ]).then(([r, i]) => {
      if (r.error || i.error) setError(ptError(r.error ?? i.error));
      setRecipes((r.data ?? []) as Recipe[]);
      const map = new Map<string, string[]>();
      for (const row of (i.data ?? []) as { recipe_id: string; item: string }[]) map.set(row.recipe_id, [...(map.get(row.recipe_id) ?? []), row.item]);
      setIngredients(map);
      setLoading(false);
    });
  }, [household.id]);

  const tags = useMemo(() => topTags(recipes), [recipes]);
  const visible = useMemo(() => {
    const base = filter === "todas" ? recipes : filter === "favoritas" ? recipes.filter((r) => r.favorite) : recipes.filter((r) => r.tags.includes(filter));
    return searchRecipes(base, ingredients, query);
  }, [recipes, ingredients, query, filter]);

  async function toggleFavorite(r: Recipe) {
    setRecipes((list) => list.map((x) => (x.id === r.id ? { ...x, favorite: !x.favorite } : x)));
    const { error } = await createClient().from("recipes").update({ favorite: !r.favorite }).eq("id", r.id);
    if (error) setError(ptError(error));
  }

  return (
    <>
      <PageHeader title="Receitas">
        <Link href="/receitas/nova" className="btn-primary size-11 px-0" aria-label="Nova receita">
          <Plus className="size-5" />
        </Link>
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-3 px-4 pb-6 md:px-6">
        {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-56 animate-pulse rounded-[28px] bg-surface" />)}
          </div>
        ) : recipes.length === 0 ? (
          <div className="card flex min-h-72 flex-col justify-between gap-6 bg-peach p-6 md:p-8">
            <p className="flex items-center gap-2 text-sm"><ChefHat className="size-4" aria-hidden /> Receitas</p>
            <div className="space-y-4">
              <p className="headline text-4xl md:text-5xl">
                Cole um link de receita<span className="text-foreground/55"> do Instagram, TikTok ou YouTube. A legenda vira ingredientes e passos.</span>
              </p>
              <Link href="/receitas/nova" className="btn-primary">Adicionar receita</Link>
            </div>
          </div>
        ) : (
          <>
            <label className="relative block">
              <span className="sr-only">Buscar receitas</span>
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input className="input bg-surface pl-11" type="search" placeholder="Buscar por nome, ingrediente ou tag" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" aria-label="Filtrar receitas">
              {["todas", "favoritas", ...tags].map((t) => (
                <button key={t} onClick={() => setFilter(t)} aria-pressed={filter === t} className={`chip min-h-10 shrink-0 ${filter === t ? "border-transparent bg-accent text-accent-fg" : "bg-surface"}`}>
                  {t === "todas" ? "Todas" : t === "favoritas" ? "Favoritas" : t}
                </button>
              ))}
            </nav>
            {visible.length === 0 ? (
              <p className="px-1 text-sm text-muted">Nenhuma receita encontrada.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visible.map((r, idx) => (
                  <li key={r.id} className={`card relative overflow-hidden ${["bg-peach", "bg-sage", "bg-lilac", "bg-lime", "bg-sky"][idx % 5]}`}>
                    <Link href={`/receitas/${r.id}`} className="flex h-full flex-col">
                      {r.photo_path ? (
                        <AttachmentPreview path={r.photo_path} className="pointer-events-none h-40 w-full rounded-none" alt="" />
                      ) : (
                        <span className="flex h-24 items-center justify-center" aria-hidden><ChefHat className="size-8 opacity-40" /></span>
                      )}
                      <span className="flex flex-1 flex-col gap-2 p-5">
                        <span className="text-xl leading-tight font-medium tracking-[-0.02em] text-foreground dark:text-foreground">{r.title}</span>
                        <span className="flex flex-wrap gap-3 text-xs text-foreground/70">
                          {r.total_minutes && <span className="flex items-center gap-1"><Clock className="size-3.5" aria-hidden /> {r.total_minutes} min</span>}
                          {r.servings && <span className="flex items-center gap-1"><Users className="size-3.5" aria-hidden /> {r.servings} porções</span>}
                        </span>
                      </span>
                    </Link>
                    <button
                      onClick={() => toggleFavorite(r)}
                      className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full bg-surface/90"
                      aria-pressed={r.favorite}
                      aria-label={r.favorite ? `Tirar ${r.title} das favoritas` : `Favoritar ${r.title}`}
                    >
                      <Heart className={`size-4 ${r.favorite ? "fill-current" : ""}`} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </>
  );
}
