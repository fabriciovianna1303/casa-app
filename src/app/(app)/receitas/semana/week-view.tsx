"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, ShoppingCart, Undo2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { addDays, formatShortDay, todaySP } from "@/lib/dates";
import { byMeal, mealLabel, weekDays, weekdayName, weekItems, weekStart, type WeekItem } from "@/lib/recipes/week";
import { loadCatalog } from "@/lib/recipes/shop-items";
import { undoMessage, type SendUndo } from "@/lib/recipes/parts";
import { shopMessage, type ShopResult } from "@/lib/recipes/shopping";
import type { Meal, MealPlan, RecipeIngredient } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/sheet";
import { Portions } from "@/components/stepper";
import { AddMeal, type PlanRecipe } from "./add-meal";
import { WeekList } from "./week-list";

export function WeekView() {
  const { household } = useHousehold();
  return <WeekInner key={household.id} />;
}

/** `sends`: envio de cada refeição, para desfazer */
type Loaded = { start: string; plans: MealPlan[]; sends: Map<string, string> };

function WeekInner() {
  const { household } = useHousehold();
  const preset = useSearchParams().get("receita");
  const today = todaySP();
  const [start, setStart] = useState(() => weekStart(today));
  const [data, setData] = useState<Loaded | null>(null);
  const [recipes, setRecipes] = useState<PlanRecipe[] | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ text: string; list: string | null } | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [shopping, setShopping] = useState<{ items: WeekItem[]; meals: MealPlan[] } | null>(null);
  const [busy, setBusy] = useState(false);
  // Respostas de uma semana que já saiu da tela são ignoradas
  const shown = useRef(start);

  const load = useCallback(async (from: string) => {
    const supabase = createClient();
    const [p, r] = await Promise.all([
      supabase.from("meal_plans").select("*").eq("household_id", household.id).gte("day", from).lte("day", addDays(from, 6)).order("created_at"),
      supabase.from("recipes").select("id, title, servings, tags, favorite").eq("household_id", household.id).order("title"),
    ]);
    if (shown.current !== from) return;
    if (p.error || r.error) return setError(ptError(p.error ?? r.error));
    const plans = (p.data ?? []) as MealPlan[];
    const listed = plans.filter((x) => x.listed_at).map((x) => x.id);
    const s = listed.length ? await supabase.from("recipe_sends").select("id, meal_plan_id").in("meal_plan_id", listed) : null;
    if (shown.current !== from) return;
    setData({ start: from, plans, sends: new Map(((s?.data ?? []) as { id: string; meal_plan_id: string }[]).map((x) => [x.meal_plan_id, x.id])) });
    setRecipes((r.data ?? []) as PlanRecipe[]);
  }, [household.id]);

  useEffect(() => {
    shown.current = start;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load(start);
    // Outra pessoa da casa pode ter mudado o plano: confere ao voltar para o app
    const onVisible = () => document.visibilityState === "visible" && load(start);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, start]);

  const plans = data?.start === start ? data.plans : null;
  const byId = new Map((recipes ?? []).map((r) => [r.id, r]));
  const presetRecipe = preset ? byId.get(preset) : undefined;
  // Dias que já passaram não viram compra
  const pending = (plans ?? []).filter((p) => !p.listed_at && p.day >= today);
  const setPlans = (fn: (list: MealPlan[]) => MealPlan[]) => setData((d) => d && { ...d, plans: fn(d.plans) });

  async function add(day: string, meal: Meal, recipe: PlanRecipe, servings: number | null): Promise<string | null> {
    const { data: row, error } = await createClient().from("meal_plans").insert({ household_id: household.id, day, meal, recipe_id: recipe.id, servings }).select().single();
    if (error) return ptError(error);
    setPlans((list) => [...list, row as MealPlan]);
    setAdding(null);
    return null;
  }

  async function setServings(p: MealPlan, servings: number) {
    setPlans((list) => list.map((x) => (x.id === p.id ? { ...x, servings } : x)));
    const { error } = await createClient().from("meal_plans").update({ servings }).eq("id", p.id);
    if (error) {
      setError(ptError(error));
      load(start);
    }
  }

  async function remove(p: MealPlan) {
    if (p.listed_at && !confirm("Os ingredientes já foram para a lista e continuam lá. Tirar do plano?")) return;
    setPlans((list) => list.filter((x) => x.id !== p.id));
    const { error } = await createClient().from("meal_plans").delete().eq("id", p.id);
    if (error) {
      setError(ptError(error));
      load(start);
    }
  }

  async function undoSend(p: MealPlan, sendId: string) {
    const title = byId.get(p.recipe_id)?.title ?? "Receita";
    if (undoing || !confirm(`Tirar da lista o que veio de “${title}”? O que já foi marcado como comprado fica.`)) return;
    setUndoing(p.id);
    setError("");
    setDone(null);
    const { data: res, error } = await createClient().rpc("undo_recipe_send", { p_send: sendId });
    setUndoing(null);
    if (error) setError(ptError(error));
    else setDone({ text: undoMessage((res ?? []) as SendUndo[], title), list: null });
    load(start);
  }

  async function prepare() {
    setBusy(true);
    setError("");
    setDone(null);
    const [ing, catalog] = await Promise.all([
      createClient().from("recipe_ingredients").select("*").in("recipe_id", [...new Set(pending.map((p) => p.recipe_id))]).order("position"),
      loadCatalog(household.id),
    ]);
    setBusy(false);
    if (ing.error) return setError(ptError(ing.error));
    const all = (ing.data ?? []) as RecipeIngredient[];
    const items = weekItems(
      pending.map((p) => ({ base: byId.get(p.recipe_id)?.servings ?? null, servings: p.servings, ingredients: all.filter((i) => i.recipe_id === p.recipe_id) })),
      catalog.names,
    );
    if (!items.length) return setError("As receitas planejadas não têm ingredientes escritos.");
    setShopping({ items, meals: pending });
  }

  async function send(items: WeekItem[], listId: string, listName: string): Promise<string | null> {
    if (!shopping) return null;
    const catalog = await loadCatalog(household.id);
    const { data: res, error } = await createClient().rpc("send_recipes_to_list", {
      p_list: listId,
      // O que é de cada refeição, para depois ver por receita e desfazer uma só
      p_sends: shopping.meals.map((m, from) => ({
        recipe: m.recipe_id,
        meal: m.id,
        items: catalog.withSection(items.flatMap((i) => i.parts.filter((x) => x.from === from).map((x) => ({ name: i.name, quantity: x.quantity, unit: x.quantity == null ? null : i.unit })))),
      })),
    });
    if (error) {
      load(start);
      return ptError(error);
    }
    setShopping(null);
    setDone({ text: shopMessage((res as { items: ShopResult[] }).items, listName), list: listId });
    load(start);
    return null;
  }

  const thisWeek = weekStart(today);
  return (
    <>
      <PageHeader title="Semana" back={{ href: "/receitas", label: "Receitas" }} />
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        {error && <p role="alert" className="alert-error">{error}</p>}
        {done && (
          <p role="status" className="flex items-center gap-3 rounded-2xl bg-lime p-3 text-sm">
            <span className="flex-1">{done.text}</span>
            {done.list && <Link href={`/mercado?lista=${done.list}`} className="font-medium underline">Ver lista</Link>}
          </p>
        )}
        <div className="flex items-center gap-2">
          <button className="btn-secondary size-11 px-0" onClick={() => setStart(addDays(start, -7))} aria-label="Semana anterior"><ChevronLeft className="size-5" /></button>
          <p className="flex-1 text-center" aria-live="polite">
            <span className="block font-medium">{start === thisWeek ? "Esta semana" : start === addDays(thisWeek, 7) ? "Próxima semana" : "Semana"}</span>
            <span className="text-sm text-muted">{formatShortDay(start)} a {formatShortDay(addDays(start, 6))}</span>
          </p>
          <button className="btn-secondary size-11 px-0" onClick={() => setStart(addDays(start, 7))} aria-label="Próxima semana"><ChevronRight className="size-5" /></button>
        </div>
        {presetRecipe && <p className="rounded-2xl bg-lilac p-3 text-sm">Toque em + no dia em que vai fazer “{presetRecipe.title}”.</p>}

        {!plans || !recipes ? (
          !error && <div className="h-96 animate-pulse rounded-[28px] bg-surface" />
        ) : recipes.length === 0 ? (
          <p className="card p-6">Para planejar a semana, salve ao menos uma receita. <Link href="/receitas/nova" className="underline">Adicionar receita</Link></p>
        ) : (
          <>
            <ol className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
              {weekDays(start).map((day) => {
                const meals = plans.filter((p) => p.day === day).sort(byMeal);
                const name = weekdayName(day);
                return (
                  <li key={day} className={`card p-4 ${day < today ? "opacity-60" : ""}`} aria-label={`${name}, ${formatShortDay(day)}`}>
                    <div className="flex items-center gap-2">
                      <p className="flex-1"><span className="card-title">{name}</span> <span className="text-sm text-muted">{day === today ? "hoje" : formatShortDay(day)}</span></p>
                      <button className="btn-icon" onClick={() => setAdding(day)} aria-label={`Planejar refeição de ${name}`}><Plus className="size-5" /></button>
                    </div>
                    {meals.length > 0 && (
                      <ul className="mt-2 space-y-3">
                        {meals.map((p) => (
                          <li key={p.id} className="border-t border-border pt-3">
                            <div className="flex items-start gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm text-muted">{mealLabel(p.meal)}{p.listed_at ? " · já na lista" : ""}</p>
                                <Link href={`/receitas/${p.recipe_id}`} className="break-words underline-offset-2 hover:underline">{byId.get(p.recipe_id)?.title ?? "Receita"}</Link>
                              </div>
                              <button className="btn-icon" onClick={() => remove(p)} aria-label={`Tirar ${byId.get(p.recipe_id)?.title ?? "receita"} de ${name}`}><X className="size-4" /></button>
                            </div>
                            {/* Depois de ir para a lista, mudar as porções aqui não mudaria a compra */}
                            {p.servings != null && (p.listed_at ? <p className="text-sm text-muted">{p.servings} {p.servings === 1 ? "porção" : "porções"}</p> : <div className="mt-1 inline-block"><Portions value={p.servings} onChange={(n) => setServings(p, n)} /></div>)}
                            {data?.sends.has(p.id) && (
                              <button className="btn-ghost -ml-3 min-h-11 px-3 text-sm" disabled={!!undoing} onClick={() => undoSend(p, data.sends.get(p.id)!)} aria-label={`Desfazer envio de ${byId.get(p.recipe_id)?.title ?? "receita"} de ${name}`}>
                                <Undo2 className="size-4" aria-hidden /> {undoing === p.id ? "Desfazendo…" : "Desfazer envio"}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
            {pending.length > 0 ? (
              <button className="btn-primary w-full" onClick={prepare} disabled={busy}>
                <ShoppingCart className="size-4 shrink-0" aria-hidden /> {busy ? "Somando…" : `Gerar lista de ${pending.length} ${pending.length === 1 ? "refeição" : "refeições"}`}
              </button>
            ) : (
              <p className="px-1 text-center text-sm text-muted">{plans.some((p) => p.day >= today) ? "Tudo o que foi planejado já está na lista." : "Toque em + para planejar uma refeição."}</p>
            )}
          </>
        )}
      </div>

      <Sheet open={!!adding} title={adding ? `${weekdayName(adding)}, ${formatShortDay(adding)}` : ""} onClose={() => setAdding(null)}>
        {adding && recipes && <AddMeal recipes={recipes} preset={preset} onAdd={(m, r, s) => add(adding, m, r, s)} />}
      </Sheet>
      <Sheet open={!!shopping} title="Lista da semana" onClose={() => setShopping(null)}>
        {shopping && <WeekList householdId={household.id} items={shopping.items} meals={shopping.meals.length} onSend={send} />}
      </Sheet>
    </>
  );
}
