"use client";

import { readScreen, writeScreen } from "@/lib/screen-cache";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, CalendarPlus, ChefHat, Clock, Heart, Play, Plus, Search, SlidersHorizontal, Star, Trash2, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { searchRecipes, topTags } from "@/lib/recipes/search";
import { RECIPE_PERIODS, filterByPeriod, periodsLabel, type PeriodFilter } from "@/lib/recipes/periods";
import { fetchAll } from "@/lib/fetch-all";
import type { Recipe, RecipePeriod } from "@/lib/types";
import { Choice } from "@/components/choice";
import { useRecipeTrash } from "@/components/recipe-trash";
import { Sheet } from "@/components/sheet";
import { useToast } from "@/components/toast";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { AttachmentPreview } from "@/components/attachment-field";
import { RECIPE_CATEGORIES, guessCategory } from "@/lib/recipes/categories";
import { PeriodPicker } from "./period-picker";
import { VideoShelf } from "./video-shelf";
import { hasVideo, recipeVideo } from "@/lib/recipes/video";
import { RATING_FILTERS, filterByRating } from "@/lib/recipes/rating";

type Filters = { view: "receitas" | "videos"; favorites: boolean; category: string; tag: string; stars: string };
const NO_FILTERS: Filters = { view: "receitas", favorites: false, category: "", tag: "", stars: "" };

export function RecipeList() {
  const { household } = useHousehold();
  return <RecipeListInner key={household.id} />;
}

function RecipeListInner() {
  const { household } = useHousehold();
  const [all, setAll] = useState<Recipe[]>([]);
  const [ingredients, setIngredients] = useState(new Map<string, string[]>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState<PeriodFilter>("todas");
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const [choosing, setChoosing] = useState<Recipe | null>(null);
  const { hidden, remove } = useRecipeTrash();
  const { show } = useToast();
  const { view } = f;

  useEffect(() => {
    // Abre com a última cópia no aparelho e atualiza por trás
    const key = `receitas:${household.id}`;
    const snap = readScreen<{ recipes: Recipe[]; ingredients: [string, string[]][] }>(key);
    if (snap) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage antes da rede
      setAll(snap.recipes);
      setIngredients(new Map(snap.ingredients));
      setLoading(false);
    }
    const supabase = createClient();
    Promise.all([
      fetchAll<Recipe>((from, to) => supabase.from("recipes").select("*").eq("household_id", household.id).order("created_at", { ascending: false }).order("id").range(from, to)),
      fetchAll<{ recipe_id: string; item: string }>((from, to) => supabase.from("recipe_ingredients").select("recipe_id, item").eq("household_id", household.id).order("id").range(from, to)),
    ])
      .then(([list, items]) => {
        setAll(list);
        const map = new Map<string, string[]>();
        for (const row of items) map.set(row.recipe_id, [...(map.get(row.recipe_id) ?? []), row.item]);
        setIngredients(map);
        writeScreen(key, { recipes: list, ingredients: [...map] });
      })
      .catch((e) => {
        if (!snap) setError(ptError(e));
      })
      .finally(() => setLoading(false));
  }, [household.id]);

  // Excluída some na hora, mesmo antes de sair do banco
  const recipes = useMemo(() => all.filter((r) => !hidden.has(r.id)), [all, hidden]);
  const tags = useMemo(() => topTags(recipes), [recipes]);
  const catOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of recipes) m.set(r.id, r.category ?? guessCategory(r.title, r.tags, ingredients.get(r.id) ?? []));
    return m;
  }, [recipes, ingredients]);
  const cats = useMemo(() => RECIPE_CATEGORIES.filter((c) => recipes.some((r) => catOf.get(r.id) === c.id)), [recipes, catOf]);
  const visible = useMemo(() => {
    const base = recipes.filter((r) => (!f.favorites || r.favorite) && (!f.category || catOf.get(r.id) === f.category) && (!f.tag || r.tags.includes(f.tag)));
    return searchRecipes(filterByRating(filterByPeriod(base, period), f.stars), ingredients, query);
  }, [recipes, ingredients, query, period, f, catOf]);
  const videoCount = recipes.filter(hasVideo).length;
  const shown = view === "videos" ? visible.filter(hasVideo).length : visible.length;
  const without = filterByPeriod(recipes, "sem").length;
  const active = [f.favorites, f.category, f.tag, f.stars, view === "videos"].filter(Boolean).length;

  async function toggleFavorite(r: Recipe) {
    const mark = (favorite: boolean) => setAll((list) => list.map((x) => (x.id === r.id ? { ...x, favorite } : x)));
    mark(!r.favorite);
    const { error } = await createClient().from("recipes").update({ favorite: !r.favorite }).eq("id", r.id);
    if (error) {
      mark(r.favorite);
      show({ tone: "erro", text: ptError(error) });
    }
  }

  async function savePeriods(r: Recipe, periods: RecipePeriod[]) {
    const { error } = await createClient().from("recipes").update({ periods }).eq("id", r.id);
    if (error) return ptError(error);
    setAll((list) => list.map((x) => (x.id === r.id ? { ...x, periods } : x)));
    setChoosing(null);
    show(periods.length ? `“${r.title}” está em ${periodsLabel(periods)}` : `“${r.title}” ficou sem período`);
    return null;
  }

  return (
    <>
      <PageHeader title="Receitas">
        <Link href="/receitas/semana" className="btn-secondary max-md:size-11 max-md:bg-transparent max-md:px-0" aria-label="Semana"><CalendarDays className="size-5 md:size-4.5" aria-hidden /> <span className="max-md:hidden">Semana</span></Link>
        <Link href="/receitas/nova" className="btn-primary max-md:hidden"><Plus className="size-4.5" aria-hidden /> Nova receita</Link>
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        {error && <p role="alert" className="alert-error">{error}</p>}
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
            <div className="flex gap-2">
              <label className="relative block min-w-0 flex-1">
                <span className="sr-only">Buscar receitas por nome, ingrediente ou tag</span>
                <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" aria-hidden />
                <input className="input border-transparent bg-surface pl-12" type="search" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <button type="button" className="pill min-h-12 shrink-0" onClick={() => setFiltering(true)} aria-label={active ? `Filtros, ${active} ${active === 1 ? "ligado" : "ligados"}` : "Filtros"}>
                <SlidersHorizontal className="size-5" aria-hidden /> <span className="max-sm:hidden">Filtros</span>
                {active > 0 && <span className="grid size-6 place-items-center rounded-full bg-accent text-xs text-accent-fg" aria-hidden>{active}</span>}
              </button>
            </div>
            <div role="group" aria-label="Filtrar receitas por período" className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
              {([{ id: "todas", label: "Todas" }, ...RECIPE_PERIODS] as { id: PeriodFilter; label: string }[]).map((p) => (
                <button key={p.id} type="button" aria-pressed={period === p.id} onClick={() => setPeriod(p.id)} className={`pill px-1.5 leading-tight max-sm:text-[13px] max-sm:tracking-tight sm:px-4 ${period === p.id ? "pill-on" : ""}`}>{p.label}</button>
              ))}
            </div>
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 px-1 text-sm">
              <p className="text-muted" aria-live="polite">{period === "sem" && "Sem período: "}{shown} {view === "videos" ? (shown === 1 ? "vídeo" : "vídeos") : shown === 1 ? "receita" : "receitas"}</p>
              {period === "sem" ? (
                <button type="button" className="min-h-11 font-medium underline underline-offset-4" onClick={() => setPeriod("todas")}>Ver todas</button>
              ) : without > 0 && (
                <button type="button" className="min-h-11 font-medium underline underline-offset-4" onClick={() => setPeriod("sem")}>{without} sem período</button>
              )}
            </div>
            {view === "videos" ? (
              <VideoShelf recipes={visible} ingredients={ingredients} />
            ) : visible.length === 0 ? (
              <div className="card p-5 md:p-6">
                <p className="card-title">Nenhuma receita aqui</p>
                <p className="mt-1 text-muted">{period !== "todas" && !query && !active ? "Abra uma receita e marque quando servir, ou veja todas." : "Tente outra busca ou limpe os filtros."}</p>
                <button type="button" className="btn-secondary mt-4" onClick={() => { setQuery(""); setPeriod("todas"); setF(NO_FILTERS); }}>Ver todas</button>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
                {visible.map((r, idx) => (
                  <li key={r.id} className="card flex min-w-0 items-center gap-1 overflow-hidden p-3 pr-1.5 sm:flex-col sm:items-stretch sm:gap-0 sm:p-0">
                    <Link href={`/receitas/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3 sm:flex-col sm:items-stretch sm:gap-0">
                      <span className={`grid size-20 shrink-0 place-items-center overflow-hidden rounded-[18px] text-[#141414] sm:h-36 sm:w-full sm:rounded-none ${["bg-peach", "bg-sage", "bg-lilac", "bg-lime", "bg-sky"][idx % 5]}`}>
                        {r.photo_path ? <AttachmentPreview path={r.photo_path} link={false} className="size-full rounded-none" alt="" /> : <ChefHat className="size-7 text-foreground opacity-50" aria-hidden />}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1 sm:gap-2 sm:px-5 sm:pt-4">
                        <span className="line-clamp-2 leading-snug font-medium tracking-[-0.01em] break-words sm:text-lg">{r.title}</span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                          {r.total_minutes && <span className="flex items-center gap-1"><Clock className="size-3.5" aria-hidden /> {r.total_minutes} min</span>}
                          {r.servings && <span className="flex items-center gap-1"><Users className="size-3.5" aria-hidden /> {r.servings}<span className="sr-only"> {r.servings === 1 ? "porção" : "porções"}</span></span>}
                          {recipeVideo(r) && <span className="flex items-center gap-1"><Play className="size-3.5" aria-hidden /> Vídeo</span>}
                          {r.rating != null && <span className="flex items-center gap-1"><Star className="size-3.5 fill-current" aria-hidden /> <span className="sr-only">nota </span>{Number(r.rating).toLocaleString("pt-BR")}</span>}
                        </span>
                        {!!r.periods?.length && <span className="text-sm text-muted sm:hidden">{periodsLabel(r.periods)}</span>}
                      </span>
                    </Link>
                    <div className="flex shrink-0 flex-col min-[375px]:flex-row sm:mt-auto sm:items-center sm:justify-end sm:py-2 sm:pr-3 sm:pl-5">
                      {period !== "sem" && <span className="mr-auto min-w-0 text-sm text-muted max-sm:hidden">{periodsLabel(r.periods)}</span>}
                      {period === "sem" && <button type="button" className="btn-secondary mr-auto px-4 max-sm:hidden" onClick={() => setChoosing(r)}>Escolher período</button>}
                      {period === "sem" && <button type="button" className="btn-icon sm:hidden" aria-label={`Escolher período de ${r.title}`} onClick={() => setChoosing(r)}><CalendarPlus className="size-5" aria-hidden /></button>}
                      {period !== "sem" && (
                        <button type="button" onClick={() => toggleFavorite(r)} className="btn-icon" aria-pressed={r.favorite} aria-label={r.favorite ? `Tirar ${r.title} das favoritas` : `Favoritar ${r.title}`}>
                          <Heart className={`size-5 ${r.favorite ? "fill-current" : ""}`} aria-hidden />
                        </button>
                      )}
                      <button type="button" onClick={() => remove(r)} className="btn-icon text-danger" aria-label={`Excluir ${r.title}`}><Trash2 className="size-5" aria-hidden /></button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <Sheet open={filtering} title="Filtros" onClose={() => setFiltering(false)}>
        <div className="space-y-5">
          <Choice label="Ver" value={view} onChange={(v) => setF({ ...f, view: v as Filters["view"] })} options={[{ value: "receitas", label: `Receitas (${recipes.length})` }, { value: "videos", label: `Vídeos salvos (${videoCount})` }]} />
          <Choice label="Favoritas" value={f.favorites ? "sim" : ""} onChange={(v) => setF({ ...f, favorites: v === "sim" })} options={[{ value: "", label: "Todas" }, { value: "sim", label: "Só favoritas" }]} />
          {cats.length > 0 && (
            <label className="block"><span className="label">Tipo</span>
              <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                <option value="">Todos</option>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
              </select>
            </label>
          )}
          {tags.length > 0 && (
            <label className="block"><span className="label">Tag</span>
              <select className="input" value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })}>
                <option value="">Todas</option>
                {tags.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          <label className="block"><span className="label">Estrelas</span>
            <select className="input" value={f.stars} onChange={(e) => setF({ ...f, stars: e.target.value })}>
              {RATING_FILTERS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <div className="sheet-actions">
            {active > 0 && <button type="button" className="btn-secondary min-h-12" onClick={() => setF(NO_FILTERS)}>Limpar</button>}
            <button type="button" className="btn-primary min-h-12 flex-1" onClick={() => setFiltering(false)}>Ver {shown} {view === "videos" ? (shown === 1 ? "vídeo" : "vídeos") : shown === 1 ? "receita" : "receitas"}</button>
          </div>
        </div>
      </Sheet>
      <Sheet open={!!choosing} title="Quando servir" onClose={() => setChoosing(null)}>
        {choosing && <ChoosePeriod recipe={choosing} onSave={savePeriods} />}
      </Sheet>
    </>
  );
}

function ChoosePeriod({ recipe, onSave }: { recipe: Recipe; onSave: (r: Recipe, p: RecipePeriod[]) => Promise<string | null> }) {
  const [periods, setPeriods] = useState<RecipePeriod[]>(recipe.periods ?? []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setMsg((await onSave(recipe, periods)) ?? ""); setBusy(false); }}>
      <p className="text-muted">{recipe.title}. Dá para marcar mais de um.</p>
      <PeriodPicker value={periods} onChange={setPeriods} />
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <button className="btn-primary min-h-12 w-full" disabled={busy || !periods.length}>{busy ? "Salvando…" : "Salvar"}</button>
    </form>
  );
}
