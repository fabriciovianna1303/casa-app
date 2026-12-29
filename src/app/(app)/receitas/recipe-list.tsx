"use client";

import { readScreen, writeScreen } from "@/lib/screen-cache";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChefHat, Clock, Heart, Play, Plus, Search, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { searchRecipes, topTags } from "@/lib/recipes/search";
import type { Recipe } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { AttachmentPreview } from "@/components/attachment-field";
import { RECIPE_CATEGORIES, guessCategory } from "@/lib/recipes/categories";
import { VideoShelf } from "./video-shelf";
import { hasVideo, recipeVideo } from "@/lib/recipes/video";
import { RATING_FILTERS, filterByRating } from "@/lib/recipes/rating";
import { Stars } from "@/components/stars";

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
  const [stars, setStars] = useState("");
  const [view, setView] = useState<"receitas" | "videos">("receitas");

  useEffect(() => {
    // Abre com a última cópia no aparelho e atualiza por trás
    const key = `receitas:${household.id}`;
    const snap = readScreen<{ recipes: Recipe[]; ingredients: [string, string[]][] }>(key);
    if (snap) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
      setRecipes(snap.recipes);
      setIngredients(new Map(snap.ingredients));
      setLoading(false);
    }
    const supabase = createClient();
    Promise.all([
      supabase.from("recipes").select("*").eq("household_id", household.id).order("created_at", { ascending: false }),
      supabase.from("recipe_ingredients").select("recipe_id, item").eq("household_id", household.id),
    ]).then(([r, i]) => {
      if (r.error || i.error) {
        if (!snap) setError(ptError(r.error ?? i.error));
        setLoading(false);
        return;
      }
      const list = (r.data ?? []) as Recipe[];
      setRecipes(list);
      const map = new Map<string, string[]>();
      for (const row of (i.data ?? []) as { recipe_id: string; item: string }[]) map.set(row.recipe_id, [...(map.get(row.recipe_id) ?? []), row.item]);
      setIngredients(map);
      setLoading(false);
      writeScreen(key, { recipes: list, ingredients: [...map] });
    });
  }, [household.id]);

  const tags = useMemo(() => topTags(recipes), [recipes]);
  const catOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of recipes) m.set(r.id, r.category ?? guessCategory(r.title, r.tags, ingredients.get(r.id) ?? []));
    return m;
  }, [recipes, ingredients]);
  const cats = useMemo(() => RECIPE_CATEGORIES.filter((c) => recipes.some((r) => catOf.get(r.id) === c.id)), [recipes, catOf]);
  const visible = useMemo(() => {
    const base =
      filter === "todas" ? recipes
      : filter === "favoritas" ? recipes.filter((r) => r.favorite)
      : filter.startsWith("tipo:") ? recipes.filter((r) => catOf.get(r.id) === filter.slice(5))
      : recipes.filter((r) => r.tags.includes(filter));
    return searchRecipes(filterByRating(base, stars), ingredients, query);
  }, [recipes, ingredients, query, filter, stars, catOf]);
  const videoCount = recipes.filter(hasVideo).length;
  const shown = view === "videos" ? visible.filter(hasVideo).length : visible.length;

  async function toggleFavorite(r: Recipe) {
    setRecipes((list) => list.map((x) => (x.id === r.id ? { ...x, favorite: !x.favorite } : x)));
    const { error } = await createClient().from("recipes").update({ favorite: !r.favorite }).eq("id", r.id);
    if (error) setError(ptError(error));
  }

  return (
    <>
      <PageHeader title="Receitas">
        <Link href="/receitas/semana" className="btn-secondary min-h-11"><CalendarDays className="size-4" aria-hidden /> Semana</Link>
        <Link href="/receitas/nova" className="btn-primary size-11 px-0" aria-label="Nova receita">
          <Plus className="size-5" />
        </Link>
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
            <div className="inline-flex rounded-full bg-surface p-1" role="group" aria-label="Ver">
              {([["receitas", `Receitas · ${recipes.length}`], ["videos", `Vídeos salvos · ${videoCount}`]] as const).map(([v, label]) => (
                <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`min-h-10 rounded-full px-4 text-sm ${view === v ? "bg-accent text-accent-fg" : ""}`}>
                  {label}
                </button>
              ))}
            </div>
            <label className="relative block">
              <span className="sr-only">Buscar receitas</span>
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input className="input bg-surface pl-11" type="search" placeholder="Buscar por nome, ingrediente ou tag" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" aria-label="Filtrar receitas">
              {["todas", "favoritas", ...cats.map((c) => `tipo:${c.id}`), ...tags].map((t) => {
                const cat = t.startsWith("tipo:") ? RECIPE_CATEGORIES.find((c) => c.id === t.slice(5)) : null;
                return (
                  <button key={t} onClick={() => setFilter(t)} aria-pressed={filter === t} className={`chip min-h-10 shrink-0 ${filter === t ? "border-transparent bg-accent text-accent-fg" : "bg-surface"}`}>
                    {t === "todas" ? "Todas" : t === "favoritas" ? "Favoritas" : cat ? `${cat.icon} ${cat.label}` : t}
                  </button>
                );
              })}
            </nav>
            <div className="flex items-center justify-between gap-3 px-1">
              <p className="text-sm text-muted" aria-live="polite">{shown} {view === "videos" ? (shown === 1 ? "vídeo" : "vídeos") : shown === 1 ? "receita" : "receitas"}</p>
              <select className="chip min-h-10 bg-surface" value={stars} onChange={(e) => setStars(e.target.value)} aria-label="Filtrar por estrelas">
                {RATING_FILTERS.map((f) => <option key={f.id} value={f.id}>★ {f.label}</option>)}
              </select>
            </div>
            {view === "videos" ? (
              <VideoShelf recipes={visible} ingredients={ingredients} />
            ) : visible.length === 0 ? (
              <p className="px-1 text-sm text-muted">Nenhuma receita encontrada.</p>
            ) : (
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {visible.map((r, idx) => (
                  <li key={r.id} className={`card relative overflow-hidden ${["bg-peach", "bg-sage", "bg-lilac", "bg-lime", "bg-sky"][idx % 5]}`}>
                    <Link href={`/receitas/${r.id}`} className="flex h-full flex-col">
                      {r.photo_path ? (
                        <AttachmentPreview path={r.photo_path} link={false} className="h-40 w-full rounded-none" alt="" />
                      ) : (
                        <span className="flex h-24 items-center justify-center" aria-hidden><ChefHat className="size-8 opacity-40" /></span>
                      )}
                      <span className="flex flex-1 flex-col gap-2 p-5">
                        <span className="text-xl leading-tight font-medium tracking-[-0.02em] break-words text-foreground">{r.title}</span>
                        <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground/70">
                          {r.total_minutes && <span className="flex items-center gap-1"><Clock className="size-3.5" aria-hidden /> {r.total_minutes} min</span>}
                          {r.servings && <span className="flex items-center gap-1"><Users className="size-3.5" aria-hidden /> {r.servings} {r.servings === 1 ? "porção" : "porções"}</span>}
                          {recipeVideo(r) && <span className="flex items-center gap-1"><Play className="size-3.5" aria-hidden /> Vídeo</span>}
                        </span>
                        {r.rating != null && <span className="mt-auto pt-1"><Stars value={Number(r.rating)} /></span>}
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
