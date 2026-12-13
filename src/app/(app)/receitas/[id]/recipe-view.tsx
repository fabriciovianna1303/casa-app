"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChefHat, Clock, ExternalLink, Heart, Minus, Pencil, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { guessSection } from "@/lib/grocery";
import { ingredientText, scaleQuantity } from "@/lib/recipes/scale";
import { recipeCost } from "@/lib/recipes/cost";
import { formatBRL } from "@/lib/format";
import { saveRecipe, toForm, type RecipeForm } from "@/lib/recipes/save";
import { removeAttachment } from "@/lib/attachments";
import type { GrocerySection, Recipe, RecipeIngredient } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { AttachmentPreview } from "@/components/attachment-field";
import { RecipeEditor } from "../recipe-editor";
import { CookMode } from "./cook-mode";
import { SendToList } from "./send-to-list";
import { Sheet } from "@/components/sheet";
import { usePrices } from "../../mercado/use-prices";

const PLATFORM = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", outro: "Link", manual: null } as const;
/** Só levamos a quantidade para a lista quando ela faz sentido no mercado. */
const SHOP_UNITS = /^(g|kg|ml|l|un|lata|maço|pacote|pct|dz|bandeja)$/i;

export function RecipeView() {
  const { id } = useParams<{ id: string }>();
  const { household } = useHousehold();
  const router = useRouter();
  const [recipe, setRecipe] = useState<Recipe | null | undefined>(undefined);
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([]);
  const [servings, setServings] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cooking, setCooking] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgList, setMsgList] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [catalog, setCatalog] = useState<{ id: string; name: string }[]>([]);
  const { byItem: prices } = usePrices(household.id);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [r, i] = await Promise.all([
      supabase.from("recipes").select("*").eq("id", id).maybeSingle(),
      supabase.from("recipe_ingredients").select("*").eq("recipe_id", id).order("position"),
    ]);
    if (r.error || i.error) setError(ptError(r.error ?? i.error));
    const rec = (r.data ?? null) as Recipe | null;
    setRecipe(rec);
    setServings(rec?.servings ?? null);
    const list = (i.data ?? []) as RecipeIngredient[];
    setIngredients(list);
    setSelected(new Set(list.map((x) => x.id)));
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  // Itens que a casa já compra: base para ligar os ingredientes aos preços monitorados
  useEffect(() => {
    createClient()
      .from("grocery_items")
      .select("id, name")
      .eq("household_id", household.id)
      .then(({ data }) => setCatalog((data ?? []) as { id: string; name: string }[]));
  }, [household.id]);

  const lines = useMemo(
    () =>
      ingredients.map((i) => {
        const q = scaleQuantity(i.quantity, recipe?.servings ?? null, servings);
        return { ...i, scaled: q, text: ingredientText(q, i.unit, i.item, i.note) };
      }),
    [ingredients, recipe?.servings, servings],
  );

  const cost = useMemo(
    () => recipeCost(lines.map((l) => ({ id: l.id, item: l.item, scaled: l.scaled, unit: l.unit })), catalog, (itemId) => prices.get(itemId)?.products ?? []),
    [lines, catalog, prices],
  );
  const costById = useMemo(() => new Map(cost.lines.map((c) => [c.id, c])), [cost]);

  if (recipe === undefined) {
    return (
      <>
        <PageHeader title="Receita" />
        <div className="mx-auto max-w-5xl px-4 md:px-6"><div className="h-64 animate-pulse rounded-[28px] bg-surface" /></div>
      </>
    );
  }
  if (!recipe) {
    return (
      <>
        <PageHeader title="Receita" />
        <div className="mx-auto max-w-5xl px-4 md:px-6">
          <p className="card p-6">Receita não encontrada. <Link href="/receitas" className="underline">Voltar</Link></p>
        </div>
      </>
    );
  }

  async function toggleFavorite() {
    if (!recipe) return;
    setRecipe({ ...recipe, favorite: !recipe.favorite });
    await createClient().from("recipes").update({ favorite: !recipe.favorite }).eq("id", recipe.id);
  }

  /** Manda os ingredientes marcados para a lista escolhida (todos de uma vez, em paralelo). */
  async function addToList(listId: string, listName: string): Promise<string | null> {
    const chosen = lines.filter((l) => selected.has(l.id));
    if (!chosen.length) return "Marque ao menos um ingrediente.";
    const supabase = createClient();
    const [s, g] = await Promise.all([
      supabase.from("grocery_sections").select("*").eq("household_id", household.id),
      supabase.from("grocery_items").select("name").eq("household_id", household.id),
    ]);
    const sections = (s.data ?? []) as GrocerySection[];
    const known = new Set(((g.data ?? []) as { name: string }[]).map((x) => x.name.toLowerCase()));
    const results = await Promise.all(
      chosen.map((l) => {
        const name = l.item.charAt(0).toUpperCase() + l.item.slice(1);
        const shop = l.unit && SHOP_UNITS.test(l.unit.trim()) && l.scaled != null;
        return supabase.rpc("add_grocery_item_to_list", {
          p_list: listId,
          p_name: name,
          p_section: known.has(name.toLowerCase()) ? null : guessSection(name, sections),
          p_quantity: shop ? Math.round(l.scaled! * 100) / 100 : null,
          p_unit: shop ? l.unit!.trim() : null,
        });
      }),
    );
    const failed = results.filter((r) => r.error);
    if (failed.length === results.length) return ptError(failed[0].error);
    setPicking(false);
    setMsgList(listId);
    setMsg(
      `${results.length - failed.length} ${results.length - failed.length === 1 ? "ingrediente foi" : "ingredientes foram"} para “${listName}”.` +
        (failed.length ? ` ${failed.length} não ${failed.length === 1 ? "entrou" : "entraram"}; tente de novo.` : ""),
    );
    return null;
  }

  async function save(form: RecipeForm) {
    if (!recipe) return;
    setSaving(true);
    try {
      await saveRecipe(household.id, form, recipe.id);
      if (recipe.photo_path && recipe.photo_path !== form.photo_path) removeAttachment(recipe.photo_path);
      setEditing(false);
      await load();
    } catch (err) {
      setError(ptError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!recipe || !confirm(`Apagar a receita “${recipe.title}”?`)) return;
    const { error } = await createClient().from("recipes").delete().eq("id", recipe.id);
    if (error) return setError(ptError(error));
    if (recipe.photo_path) removeAttachment(recipe.photo_path);
    router.replace("/receitas");
  }

  const platform = recipe.source_platform ? PLATFORM[recipe.source_platform] : null;

  return (
    <>
      <PageHeader title="Receita">
        <button onClick={toggleFavorite} className="btn-ghost size-11 px-0" aria-pressed={recipe.favorite} aria-label={recipe.favorite ? "Tirar das favoritas" : "Favoritar"}>
          <Heart className={`size-5 ${recipe.favorite ? "fill-current" : ""}`} />
        </button>
        <button onClick={() => setEditing((v) => !v)} className="btn-ghost size-11 px-0" aria-label="Editar receita"><Pencil className="size-5" /></button>
      </PageHeader>

      <div className="mx-auto max-w-5xl space-y-3 px-4 pb-6 md:px-6">
        {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
        {msg && (
          <p role="status" className="flex items-center gap-3 rounded-2xl bg-lime p-3 text-sm text-foreground">
            <span className="flex-1">{msg}</span>
            <Link href={msgList ? `/mercado?lista=${msgList}` : "/mercado"} className="font-medium underline">Ver lista</Link>
          </p>
        )}

        {editing ? (
          <div className="card p-5">
            <RecipeEditor householdId={household.id} initial={toForm(recipe, ingredients)} saving={saving} onSave={save} onCancel={() => setEditing(false)} />
            <button onClick={remove} className="btn-ghost mt-4 w-full text-danger"><Trash2 className="size-4" aria-hidden /> Apagar receita</button>
          </div>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-5">
              <section className="card flex flex-col justify-between gap-6 bg-peach p-6 md:col-span-3 md:p-8">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {recipe.total_minutes && <span className="chip"><Clock className="size-3.5" aria-hidden /> {recipe.total_minutes} min</span>}
                  {recipe.tags.map((t) => <span key={t} className="chip">{t}</span>)}
                </div>
                <h2 className="headline text-4xl md:text-5xl">{recipe.title}</h2>
                <div className="flex flex-wrap gap-2">
                  {recipe.steps.length > 0 && (
                    <button onClick={() => setCooking(true)} className="btn-primary"><ChefHat className="size-4" aria-hidden /> Modo cozinha</button>
                  )}
                  {recipe.source_url && (
                    <a href={recipe.source_url} target="_blank" rel="noreferrer" className="btn-secondary bg-surface/70">
                      <ExternalLink className="size-4" aria-hidden /> {platform ?? "Fonte"}{recipe.source_author ? ` · ${recipe.source_author}` : ""}
                    </a>
                  )}
                </div>
              </section>
              {recipe.photo_path ? (
                <div className="card overflow-hidden p-0 md:col-span-2">
                  <AttachmentPreview path={recipe.photo_path} className="h-full max-h-80 w-full rounded-none" alt={recipe.title} />
                </div>
              ) : null}
            </div>

            <div className="grid items-start gap-3 md:grid-cols-5">
              <section className="card space-y-3 p-5 md:col-span-2" aria-label="Ingredientes">
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-lg font-medium tracking-[-0.02em]">Ingredientes</p>
                  {recipe.servings && servings && (
                    <div className="flex items-center gap-1 rounded-full bg-surface-2 p-1" role="group" aria-label="Porções">
                      <button className="flex size-8 items-center justify-center rounded-full bg-surface" onClick={() => setServings((s) => Math.max(1, (s ?? 1) - 1))} aria-label="Menos porções"><Minus className="size-3.5" /></button>
                      <span className="min-w-16 text-center text-sm" aria-live="polite">{servings} {servings === 1 ? "porção" : "porções"}</span>
                      <button className="flex size-8 items-center justify-center rounded-full bg-surface" onClick={() => setServings((s) => (s ?? 1) + 1)} aria-label="Mais porções"><Plus className="size-3.5" /></button>
                    </div>
                  )}
                </div>
                {cost.priced > 0 && (
                  <div className="rounded-2xl bg-lime p-3 text-foreground" data-testid="recipe-cost">
                    <p className="text-sm">Custo estimado</p>
                    <p className="headline text-3xl">
                      {formatBRL(cost.total)}
                      {servings ? <span className="text-lg text-foreground/60"> · {formatBRL(cost.total / servings)} por porção</span> : null}
                    </p>
                    <p className="mt-1 text-xs text-foreground/70">
                      Só a parte de cada embalagem que a receita usa, com o menor preço nas suas lojas. {cost.priced} de {cost.countable} {cost.countable === 1 ? "ingrediente tem" : "ingredientes têm"} preço.
                    </p>
                  </div>
                )}
                {lines.length === 0 ? (
                  <p className="text-sm text-muted">Sem ingredientes.</p>
                ) : (
                  <ul className="space-y-1">
                    {lines.map((l) => (
                      <li key={l.id}>
                        <label className="flex min-h-11 items-start gap-3 rounded-2xl px-2 py-2 hover:bg-surface-2">
                          <input
                            type="checkbox"
                            className="mt-1 size-5 accent-[var(--foreground)]"
                            checked={selected.has(l.id)}
                            onChange={(e) => setSelected((prev) => { const n = new Set(prev); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })}
                          />
                          <span className="flex-1">{l.text}</span>
                          {(() => {
                            const c = costById.get(l.id);
                            if (!c) return null;
                            if (c.used != null) return <span className="shrink-0 text-sm tabular-nums" title={c.matched ? `${c.matched}: embalagem ${formatBRL(c.pack ?? 0)}` : undefined}>{formatBRL(c.used)}</span>;
                            if (c.reason === "sem-conversao" && c.pack != null) return <span className="shrink-0 text-xs text-muted">embalagem {formatBRL(c.pack)}</span>;
                            return null;
                          })()}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                {lines.length > 0 && (
                  <button className="btn-secondary w-full" onClick={() => setPicking(true)} disabled={!selected.size}>
                    <ShoppingCart className="size-4" aria-hidden /> Enviar {selected.size} para uma lista do mercado
                  </button>
                )}
              </section>

              <section className="card space-y-4 p-5 md:col-span-3" aria-label="Modo de preparo">
                <p className="text-lg font-medium tracking-[-0.02em]">Modo de preparo</p>
                <ol className="space-y-4">
                  {recipe.steps.map((s, n) => (
                    <li key={n} className="flex gap-3">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm text-accent-fg">{n + 1}</span>
                      <span className="pt-0.5">{s}</span>
                    </li>
                  ))}
                </ol>
                {recipe.tips.length > 0 && (
                  <div className="rounded-2xl bg-lilac p-4 text-sm">
                    <p className="mb-1 font-medium">Dicas</p>
                    <ul className="list-disc space-y-1 pl-5">{recipe.tips.map((t, n) => <li key={n}>{t}</li>)}</ul>
                  </div>
                )}
                {recipe.source_text && (
                  <details className="rounded-2xl bg-surface-2 p-3 text-sm">
                    <summary className="cursor-pointer">Legenda original</summary>
                    <p className="mt-2 whitespace-pre-wrap text-muted">{recipe.source_text}</p>
                  </details>
                )}
              </section>
            </div>
          </>
        )}
      </div>

      <Sheet open={picking} title="Enviar para a lista" onClose={() => setPicking(false)}>
        <SendToList householdId={household.id} count={selected.size} onSend={addToList} />
      </Sheet>

      {cooking && <CookMode title={recipe.title} steps={recipe.steps} ingredients={lines.map((l) => l.text)} onClose={() => setCooking(false)} />}
    </>
  );
}
