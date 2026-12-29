"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { CalendarDays, ChefHat, Clock, ExternalLink, Heart, MessageCircleQuestionMark, Minus, Pencil, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { loadCatalog } from "@/lib/recipes/shop-items";
import { estimateNutrition } from "@/lib/recipes/nutrition";
import { formatAmount, ingredientText, scaleQuantity } from "@/lib/recipes/scale";
import { toGrams } from "@/lib/recipes/grams";
import { clearCook, readCook, type CookSession } from "@/lib/recipes/cook-session";
import { recipeCost } from "@/lib/recipes/cost";
import { bySection, undoMessage, type SendUndo } from "@/lib/recipes/parts";
import { shopMessage, toShopItems, type ShopResult } from "@/lib/recipes/shopping";
import { formatBRL } from "@/lib/format";
import { saveRecipe, toForm, type RecipeForm } from "@/lib/recipes/save";
import { removeAttachment } from "@/lib/attachments";
import { periodsLabel } from "@/lib/recipes/periods";
import type { Recipe, RecipeIngredient, RecipePeriod } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { AttachmentPreview } from "@/components/attachment-field";
import { useRecipeTrash } from "@/components/recipe-trash";
import { useToast } from "@/components/toast";
import { PeriodPicker } from "../period-picker";
import { RecipeEditor } from "../recipe-editor";
import { CookMode } from "./cook-mode";
import { Assistant, type ChatMessage } from "./assistant";
import { NutritionCard } from "./nutrition-card";
import { RecipeVideo } from "./recipe-video";
import { recipeVideo } from "@/lib/recipes/video";
import { StarInput } from "@/components/stars";
import { SendToList } from "./send-to-list";
import { Sheet } from "@/components/sheet";
import { usePrices } from "../../mercado/use-prices";

const PLATFORM = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", outro: "Link", manual: null } as const;

const BACK = { href: "/receitas", label: "Receitas" };

export function RecipeView() {
  const { id } = useParams<{ id: string }>();
  const { household } = useHousehold();
  const router = useRouter();
  const { show } = useToast();
  const trash = useRecipeTrash();
  const [recipe, setRecipe] = useState<Recipe | null | undefined>(undefined);
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([]);
  const [servings, setServings] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingPeriods, setSavingPeriods] = useState(false);
  const [cooking, setCooking] = useState(false);
  // Preparo começado e não terminado neste aparelho
  const [paused, setPaused] = useState<CookSession | null>(null);
  const [asking, setAsking] = useState(false);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [msg, setMsg] = useState("");
  const [msgList, setMsgList] = useState<string | null>(null);
  // Último envio desta visita, para desfazer
  const [sent, setSent] = useState<{ id: string; list: string } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [picking, setPicking] = useState(false);
  // Listas que já receberam esta receita nesta visita: enviar de novo soma outra vez
  const sentTo = useRef(new Set<string>());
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
    setPaused(rec ? readCook(rec.id, rec.steps.length) : null);
    setServings(rec?.servings ?? null);
    const list = (i.data ?? []) as RecipeIngredient[];
    setIngredients(list);
    setSelected(new Set(list.map((x) => x.id)));
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  // O nome da receita no título da aba e no histórico do navegador
  const title = recipe?.title;
  useEffect(() => {
    if (title) document.title = `${title} · Hestia`;
  }, [title]);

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
        return { ...i, scaled: q, text: ingredientText(q, i.unit, i.item, i.note), grams: toGrams(q, i.unit, i.item, i.note) };
      }),
    [ingredients, recipe?.servings, servings],
  );

  const cost = useMemo(
    () => recipeCost(lines.map((l) => ({ id: l.id, item: l.item, scaled: l.scaled, unit: l.unit, note: l.note })), catalog, (itemId) => prices.get(itemId)?.products ?? []),
    [lines, catalog, prices],
  );
  // Na receita original: por porção, o número não muda com as porções escolhidas
  const nutrition = useMemo(() => estimateNutrition(ingredients), [ingredients]);
  const costById = useMemo(() => new Map(cost.lines.map((c) => [c.id, c])), [cost]);

  if (recipe === undefined) {
    return (
      <>
        <PageHeader title="Receita" back={BACK} />
        <div className="mx-auto max-w-5xl px-4 md:px-6"><div className="h-64 animate-pulse rounded-[28px] bg-surface" /></div>
      </>
    );
  }
  if (!recipe) {
    return (
      <>
        <PageHeader title="Receita" back={BACK} />
        <div className="mx-auto max-w-5xl px-4 md:px-6">
          <p className="card p-6">Receita não encontrada. <Link href="/receitas" className="underline">Voltar</Link></p>
        </div>
      </>
    );
  }

  async function toggleFavorite() {
    if (!recipe) return;
    const before = recipe.favorite;
    setRecipe({ ...recipe, favorite: !before });
    const { error } = await createClient().from("recipes").update({ favorite: !before }).eq("id", recipe.id);
    if (!error) return;
    setRecipe((r) => r && { ...r, favorite: before });
    show({ tone: "erro", text: ptError(error) });
  }

  /** Marca na hora; se não salvar, volta como estava */
  async function setPeriods(periods: RecipePeriod[]) {
    if (!recipe) return;
    const before = recipe.periods ?? [];
    setSavingPeriods(true);
    setRecipe({ ...recipe, periods });
    const { error } = await createClient().from("recipes").update({ periods }).eq("id", recipe.id);
    setSavingPeriods(false);
    if (!error) return show(periods.length ? `Salva em ${periodsLabel(periods)}` : "Receita sem período");
    setRecipe((r) => r && { ...r, periods: before });
    show({ tone: "erro", text: ptError(error) });
  }

  /** Mostra a nota na hora; se não salvar, volta a anterior */
  async function rate(rating: number | null) {
    if (!recipe || rating === recipe.rating) return;
    const before = recipe.rating;
    setError("");
    setRecipe({ ...recipe, rating });
    const { error } = await createClient().from("recipes").update({ rating }).eq("id", recipe.id);
    if (error) {
      setRecipe((r) => r && { ...r, rating: before });
      setError(ptError(error));
    }
  }

  /** Manda os ingredientes marcados para a lista escolhida; o que já estiver lá soma. */
  async function addToList(listId: string, listName: string): Promise<string | null> {
    const chosen = lines.filter((l) => selected.has(l.id));
    if (!chosen.length) return "Marque ao menos um ingrediente.";
    if (sentTo.current.has(listId) && !confirm(`Você já enviou esta receita para “${listName}”. Enviar de novo e somar outra vez?`)) return "Nada foi enviado.";
    const supabase = createClient();
    const shop = await loadCatalog(household.id);
    const items = shop.withSection(toShopItems(chosen, shop.names));
    const { data, error } = await supabase.rpc("send_recipes_to_list", { p_list: listId, p_sends: [{ recipe: id, meal: null, items }] });
    if (error) return ptError(error);
    sentTo.current.add(listId);
    setPicking(false);
    setMsgList(listId);
    const done = data as { sends: string[]; items: ShopResult[] };
    setSent({ id: done.sends[0], list: listId });
    setMsg(shopMessage(done.items, listName));
    return null;
  }

  async function undoSend() {
    if (!sent || !recipe || undoing) return;
    setUndoing(true);
    setError("");
    const { data, error } = await createClient().rpc("undo_recipe_send", { p_send: sent.id });
    setUndoing(false);
    if (error) return setError(ptError(error));
    sentTo.current.delete(sent.list);
    setSent(null);
    setMsg(undoMessage((data ?? []) as SendUndo[], recipe.title));
  }

  async function save(form: RecipeForm) {
    if (!recipe) return;
    setSaving(true);
    try {
      await saveRecipe(household.id, form, recipe.id);
      if (recipe.photo_path && recipe.photo_path !== form.photo_path) removeAttachment(recipe.photo_path);
      setEditing(false);
      await load();
      show("Receita salva");
    } catch (err) {
      setError(ptError(err));
    } finally {
      setSaving(false);
    }
  }

  /** Sem pergunta: o aviso na lista traz o "Desfazer" */
  function remove() {
    if (!recipe) return;
    trash.remove(recipe);
    router.replace("/receitas");
  }

  function cook(from: CookSession | null) {
    if (!from) clearCook(id);
    else if (from.servings) setServings(from.servings);
    setPaused(from);
    setCooking(true);
  }

  const video = recipeVideo(recipe);
  const platform = recipe.source_platform ? PLATFORM[recipe.source_platform] : null;

  return (
    <>
      <PageHeader title={editing ? "Editar receita" : "Receita"} back={BACK}>
        <button onClick={toggleFavorite} className="btn-icon" aria-pressed={recipe.favorite} aria-label={recipe.favorite ? "Tirar das favoritas" : "Favoritar"}>
          <Heart className={`size-5 ${recipe.favorite ? "fill-current" : ""}`} aria-hidden />
        </button>
        <button onClick={() => setEditing((v) => !v)} className="btn-icon" aria-label="Editar receita" aria-pressed={editing}><Pencil className="size-5" aria-hidden /></button>
        <button onClick={remove} className="btn-icon text-danger" aria-label="Excluir receita"><Trash2 className="size-5" aria-hidden /></button>
      </PageHeader>

      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        {error && <p role="alert" className="alert-error">{error}</p>}
        {msg && (
          <p role="status" className="flex items-center gap-3 rounded-2xl bg-lime p-3 text-sm text-foreground">
            <span className="flex-1">{msg}</span>
            {sent && <button onClick={undoSend} disabled={undoing} className="min-h-11 font-medium underline">{undoing ? "Desfazendo…" : "Desfazer"}</button>}
            <Link href={msgList ? `/mercado?lista=${msgList}` : "/mercado"} className="font-medium underline">Ver lista</Link>
          </p>
        )}

        {editing ? (
          <div className="card p-5 md:p-6">
            <RecipeEditor householdId={household.id} initial={toForm(recipe, ingredients)} saving={saving} onSave={save} onCancel={() => setEditing(false)} />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
              <section className={`card flex flex-col justify-between gap-6 bg-peach p-6 md:p-8 ${recipe.photo_path ? "lg:col-span-3" : "lg:col-span-5"}`}>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {recipe.total_minutes && <span className="chip"><Clock className="size-3.5" aria-hidden /> {recipe.total_minutes} min</span>}
                  {recipe.tags.map((t) => <span key={t} className="chip">{t}</span>)}
                </div>
                <div className="space-y-4">
                  <h2 className="headline text-4xl leading-[1.02] break-words md:text-5xl">{recipe.title}</h2>
                  <StarInput value={recipe.rating == null ? null : Number(recipe.rating)} onChange={rate} />
                </div>
                <div className="flex flex-wrap gap-2">
                  {recipe.steps.length > 0 && (
                    <button onClick={() => cook(paused)} className="btn-primary"><ChefHat className="size-4" aria-hidden /> {paused ? `Continuar no passo ${paused.step + 1}` : "Modo cozinha"}</button>
                  )}
                  {paused && <button onClick={() => cook(null)} className="btn-secondary bg-surface/70">Começar do início</button>}
                  <Link href={`/receitas/semana?receita=${recipe.id}`} className="btn-secondary bg-surface/70"><CalendarDays className="size-4" aria-hidden /> Planejar</Link>
                  <button onClick={() => setAsking(true)} className="btn-secondary bg-surface/70"><MessageCircleQuestionMark className="size-4" aria-hidden /> Tirar dúvida</button>
                  {recipe.source_url && (
                    <a href={recipe.source_url} target="_blank" rel="noreferrer" className="btn-secondary max-w-full bg-surface/70">
                      <ExternalLink className="size-4 shrink-0" aria-hidden /> <span className="min-w-0 truncate">{platform ?? "Fonte"}{recipe.source_author ? ` · ${recipe.source_author}` : ""}</span>
                    </a>
                  )}
                </div>
              </section>
              {recipe.photo_path ? (
                <div className="card relative overflow-hidden p-0 lg:col-span-2 lg:min-h-64">
                  <AttachmentPreview path={recipe.photo_path} className="aspect-[4/3] w-full rounded-none md:aspect-[2/1] lg:absolute lg:inset-0 lg:aspect-auto lg:h-full" alt={recipe.title} />
                </div>
              ) : null}
            </div>

            <section className="card space-y-3 p-5 md:p-6" aria-labelledby="quando-servir">
              <h2 id="quando-servir" className="card-title">Quando servir</h2>
              <PeriodPicker value={recipe.periods ?? []} onChange={setPeriods} disabled={savingPeriods} />
            </section>

            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
              <section className="card space-y-4 p-5 md:p-6 lg:col-span-2" aria-label="Ingredientes">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="card-title">Ingredientes</p>
                  {recipe.servings && servings && (
                    <div className="flex items-center gap-1 rounded-full bg-surface-2 p-1" role="group" aria-label="Porções">
                      <button className="flex size-11 items-center justify-center rounded-full bg-surface" onClick={() => setServings((s) => Math.max(1, (s ?? 1) - 1))} aria-label="Menos porções"><Minus className="size-3.5" /></button>
                      <span className="min-w-20 text-center text-sm whitespace-nowrap" aria-live="polite">{servings} {servings === 1 ? "porção" : "porções"}</span>
                      <button className="flex size-11 items-center justify-center rounded-full bg-surface" onClick={() => setServings((s) => (s ?? 1) + 1)} aria-label="Mais porções"><Plus className="size-3.5" /></button>
                    </div>
                  )}
                </div>
                {cost.priced > 0 && (
                  <div className="space-y-1.5 rounded-2xl bg-lime p-4 text-foreground" data-testid="recipe-cost">
                    <p className="text-sm">Custo estimado</p>
                    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="headline text-3xl">{formatBRL(cost.total)}</span>
                      {servings ? <span className="text-foreground/70">{formatBRL(cost.total / servings)} por porção</span> : null}
                    </p>
                    <p className="text-xs leading-relaxed text-foreground/70">
                      Só a parte de cada embalagem que a receita usa, com o menor preço nas suas lojas. Xícaras e colheres usam o peso médio do ingrediente. {cost.priced} de {cost.countable} {cost.countable === 1 ? "ingrediente tem" : "ingredientes têm"} preço.
                    </p>
                  </div>
                )}
                {lines.length === 0 ? (
                  <p className="text-sm text-muted">Sem ingredientes.</p>
                ) : (
                  bySection(lines).map((g) => (
                  <section key={g.section ?? ""} aria-label={g.section ?? undefined}>
                  {g.section && <p className="px-2 pt-1 text-sm font-medium text-muted">{g.section}</p>}
                  <ul className="space-y-1">
                    {g.lines.map((l) => (
                      <li key={l.id}>
                        <label className="flex min-h-11 items-start gap-3 rounded-2xl px-2 py-2.5 hover:bg-surface-2">
                          <input
                            type="checkbox"
                            className="mt-0.5 size-5 shrink-0 accent-[var(--foreground)]"
                            checked={selected.has(l.id)}
                            onChange={(e) => setSelected((prev) => { const n = new Set(prev); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })}
                          />
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="break-words">{l.text}{l.grams != null && <span className="whitespace-nowrap text-muted"> ≈ {formatAmount(l.grams, "g")} g</span>}</span>
                          {(() => {
                            const c = costById.get(l.id);
                            if (!c) return null;
                            if (c.used != null) return <span className="text-sm text-muted tabular-nums" title={c.matched ? `${c.matched}: embalagem ${formatBRL(c.pack ?? 0)}` : undefined}>{formatBRL(c.used)}</span>;
                            if (c.reason === "sem-conversao" && c.pack != null) return <span className="text-sm text-muted tabular-nums">embalagem {formatBRL(c.pack)}</span>;
                            return null;
                          })()}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  </section>
                  ))
                )}
                {lines.length > 0 && <NutritionCard estimate={nutrition} servings={recipe.servings} />}
                {lines.length > 0 && (
                  <button className="btn-secondary h-auto w-full py-2.5" onClick={() => setPicking(true)} disabled={!selected.size}>
                    <ShoppingCart className="size-4 shrink-0" aria-hidden /> Enviar {selected.size} para uma lista do mercado
                  </button>
                )}
              </section>

              <div className="space-y-4 lg:col-span-3">
              {video && <RecipeVideo key={video.src} video={video} title={recipe.title} photoPath={recipe.photo_path} />}
              <section className="card space-y-5 p-5 md:p-6" aria-label="Modo de preparo">
                <p className="card-title">Modo de preparo</p>
                {recipe.steps.length === 0 && <p className="text-sm text-muted">{video ? "Sem passos escritos. Acompanhe pelo vídeo." : "Sem passos ainda. Toque no lápis para escrever."}</p>}
                <ol className="space-y-5">
                  {recipe.steps.map((s, n) => (
                    <li key={n} className="flex gap-3">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm text-accent-fg">{n + 1}</span>
                      <span className="min-w-0 pt-0.5 leading-relaxed break-words">{s}</span>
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
                  <details className="rounded-2xl bg-surface-2 p-4 text-sm">
                    <summary className="cursor-pointer">{recipe.source_platform === "outro" ? "Texto original" : "Legenda original"}</summary>
                    <p className="mt-2 break-words whitespace-pre-wrap text-muted">{recipe.source_text}</p>
                  </details>
                )}
              </section>
              </div>
            </div>
            <button onClick={remove} className="btn-danger min-h-12 w-full"><Trash2 className="size-4.5" aria-hidden /> Excluir receita</button>
          </>
        )}
      </div>

      <Sheet open={picking} title="Enviar para a lista" onClose={() => setPicking(false)}>
        <SendToList householdId={household.id} count={selected.size} onSend={addToList} />
      </Sheet>

      <Assistant open={asking} onClose={() => setAsking(false)} recipeId={recipe.id} servings={servings} messages={chat} setMessages={setChat} />

      {cooking && (
        <CookMode
          recipeId={recipe.id}
          title={recipe.title}
          steps={recipe.steps}
          ingredients={lines}
          servings={servings}
          scaled={servings !== recipe.servings}
          initial={paused}
          onAsk={() => setAsking(true)}
          onClose={() => {
            setPaused(readCook(recipe.id, recipe.steps.length));
            setCooking(false);
          }}
        />
      )}
    </>
  );
}
