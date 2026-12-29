"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { AttachmentField } from "@/components/attachment-field";
import { parseDecimal } from "@/lib/format";
import { formatAmount } from "@/lib/recipes/scale";
import { RECIPE_CATEGORIES, guessCategory } from "@/lib/recipes/categories";
import { remapSteps } from "@/lib/recipes/parts";
import { itemKey } from "@/lib/recipes/shopping";
import { videoPlayer } from "@/lib/recipes/video";
import { PeriodPicker } from "./period-picker";
import type { IngredientDraft, RecipeForm } from "@/lib/recipes/save";

type Field = "title" | "servings" | "total_minutes" | "ingredients" | "steps";

/** Formulário de revisão/edição. Campos em que a IA teve dúvida ficam destacados. */
export function RecipeEditor({
  householdId,
  initial,
  uncertain = [],
  saving,
  onSave,
  onCancel,
}: {
  householdId: string;
  initial: RecipeForm;
  uncertain?: Field[];
  saving: boolean;
  onSave: (form: RecipeForm) => void;
  onCancel?: () => void;
}) {
  const [f, setF] = useState<RecipeForm>(initial);
  const [ingText, setIngText] = useState(() =>
    initial.ingredients.map((i) => ({ ...i, qtyText: i.quantity != null ? formatAmount(i.quantity, i.unit).replace(" e ", " ") : "" })),
  );
  // Linhas com "Parte e passos" aberto
  const [parts, setParts] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState("");
  const set = <K extends keyof RecipeForm>(k: K, v: RecipeForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const flag = (k: Field) => (uncertain.includes(k) ? "ring-2 ring-peach" : "");

  const updateIng = (idx: number, patch: Partial<(typeof ingText)[number]>) =>
    setIngText((list) => list.map((x, i) => (i === idx ? { ...x, ...patch, uncertain: false } : x)));

  function parseQty(t: string): number | null {
    const s = t.trim();
    if (!s) return null;
    const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
    const frac = s.match(/^(\d+)\/(\d+)$/);
    if (frac) return Number(frac[1]) / Number(frac[2]);
    return parseDecimal(s);
  }

  /** Muda os passos e leva junto os números guardados nos ingredientes */
  function setSteps(steps: string[], to: (n: number) => number | null) {
    set("steps", steps);
    setIngText((list) => list.map((i) => ({ ...i, used_in: remapSteps(i.used_in, to) })));
  }
  const swapSteps = (a: number, b: number) => setSteps(move(f.steps, a, b > a ? 1 : -1), (n) => (n === a + 1 ? b + 1 : n === b + 1 ? a + 1 : n));
  const sections = [...new Set(ingText.map((i) => i.section?.trim()).filter((s): s is string => !!s))];
  const twice = (idx: number) => !!ingText[idx].item.trim() && ingText.some((x, i) => i !== idx && itemKey(x.item) === itemKey(ingText[idx].item));

  function move<T>(list: T[], idx: number, dir: -1 | 1) {
    const j = idx + dir;
    if (j < 0 || j >= list.length) return list;
    const next = list.slice();
    [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) return setMsg("Dê um nome à receita.");
        const link = f.video_url?.trim() || null;
        const video = videoPlayer(link);
        if (link && !video) return setMsg("Esse link de vídeo não abre no app. Use um vídeo do YouTube, Instagram, TikTok, Vimeo ou Dailymotion.");
        const ingredients: IngredientDraft[] = ingText
          .filter((i) => i.item.trim())
          .map((i) => ({ quantity: parseQty(i.qtyText), unit: i.unit, item: i.item, note: i.note, section: i.section, used_in: i.used_in }));
        onSave({ ...f, video_url: video?.url ?? null, category: f.category ?? guessCategory(f.title, f.tags, ingredients.map((i) => i.item)), ingredients });
      }}
    >
      <div>
        <label htmlFor="rtitle" className="label">Nome</label>
        <input id="rtitle" className={`input ${flag("title")}`} value={f.title} onChange={(e) => set("title", e.target.value)} required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="rserv" className="label">Porções</label>
          <input id="rserv" type="number" inputMode="numeric" min={1} max={100} className={`input ${flag("servings")}`} value={f.servings ?? ""} onChange={(e) => set("servings", e.target.value ? Math.max(1, Number(e.target.value)) : null)} />
        </div>
        <div>
          <label htmlFor="rmin" className="label">Tempo (min)</label>
          <input id="rmin" type="number" inputMode="numeric" min={1} className={`input ${flag("total_minutes")}`} value={f.total_minutes ?? ""} onChange={(e) => set("total_minutes", e.target.value ? Math.max(1, Number(e.target.value)) : null)} />
        </div>
      </div>

      <section className="space-y-2" aria-labelledby="ring-title">
        <div className="flex items-center gap-2 px-1">
          <h2 id="ring-title" className="label mb-0">Ingredientes</h2>
          {uncertain.includes("ingredients") && <span className="chip bg-peach text-xs text-[#141414]">Confira</span>}
        </div>
        <ul className="@container space-y-3">
          {ingText.map((ing, idx) => (
            <li
              key={idx}
              className={`grid grid-cols-[6rem_minmax(0,1fr)_auto] items-end gap-2 rounded-3xl p-3 @2xl:grid-cols-[6rem_9rem_minmax(0,1fr)_12rem_auto] ${ing.uncertain ? "bg-peach/60" : "bg-surface-2"}`}
              data-testid="ingredient-row"
            >
              <label className="block min-w-0 "><span className="mb-1 block px-1 text-sm">Quantidade</span>
                <input className="input px-3" aria-label={`Quantidade do ingrediente ${idx + 1}`} inputMode="decimal" value={ing.qtyText} onChange={(e) => updateIng(idx, { qtyText: e.target.value })} />
              </label>
              <label className="block min-w-0 "><span className="mb-1 block px-1 text-sm">Unidade</span>
                <input className="input px-3" aria-label={`Unidade do ingrediente ${idx + 1}`} list="recipe-units" value={ing.unit ?? ""} onChange={(e) => updateIng(idx, { unit: e.target.value || null })} />
              </label>
              <label className="block min-w-0 order-4 col-span-3 @2xl:order-none @2xl:col-span-1"><span className="mb-1 block px-1 text-sm">Ingrediente</span>
                <input className="input px-3" aria-label={`Ingrediente ${idx + 1}`} value={ing.item} onChange={(e) => updateIng(idx, { item: e.target.value })} />
              </label>
              <label className="block min-w-0 order-5 col-span-3 @2xl:order-none @2xl:col-span-1"><span className="mb-1 block px-1 text-sm">Observação</span>
                <input className="input px-3" aria-label={`Observação do ingrediente ${idx + 1}`} value={ing.note ?? ""} onChange={(e) => updateIng(idx, { note: e.target.value || null })} />
              </label>
              <button type="button" className="btn-icon order-3 mb-0.5 text-danger @2xl:order-none" aria-label={`Remover ingrediente ${idx + 1}`} onClick={() => { setIngText((l) => l.filter((_, i) => i !== idx)); setParts((p) => new Set([...p].filter((n) => n !== idx).map((n) => (n > idx ? n - 1 : n)))); }}>
                <Trash2 className="size-4" aria-hidden />
              </button>
              <div className="order-6 col-span-3 space-y-2 @2xl:order-none @2xl:col-span-5">
                <button
                  type="button"
                  className="flex min-h-11 items-center gap-1.5 px-2 text-left text-sm underline-offset-2 hover:underline"
                  aria-expanded={parts.has(idx)}
                  aria-label={`Parte e passos do ingrediente ${idx + 1}`}
                  onClick={() => setParts((p) => { const n = new Set(p); if (!n.delete(idx)) n.add(idx); return n; })}
                >
                  {ing.section || ing.used_in.length
                    ? [ing.section, ing.used_in.length ? `${ing.used_in.length === 1 ? "passo" : "passos"} ${ing.used_in.join(", ")}` : ""].filter(Boolean).join(" · ")
                    : twice(idx) ? "Está em mais de uma linha: diga a parte e o passo" : "Parte e passos"}
                  <ChevronDown className={`size-4 shrink-0 ${parts.has(idx) ? "rotate-180" : ""}`} aria-hidden />
                </button>
                {parts.has(idx) && (
                  <div className="space-y-2">
                    <label className="block"><span className="mb-1 block px-1 text-sm">Parte da receita</span>
                      <input className="input px-3" aria-label={`Parte da receita do ingrediente ${idx + 1}`} maxLength={60} list="recipe-sections" value={ing.section ?? ""} onChange={(e) => updateIng(idx, { section: e.target.value || null })} />
                      <span className="help px-1">Como massa ou recheio.</span>
                    </label>
                    {f.steps.some((s) => s.trim()) && (
                      <div role="group" aria-label={`Passos do ingrediente ${idx + 1}`} className="flex flex-wrap items-center gap-1.5">
                        <span className="px-1 text-sm">Usado no passo</span>
                        {f.steps.map((_, n) => {
                          const on = ing.used_in.includes(n + 1);
                          return (
                            <button key={n} type="button" aria-pressed={on} aria-label={`Passo ${n + 1}`} className={`flex size-11 items-center justify-center rounded-full text-sm ${on ? "bg-accent text-accent-fg" : "bg-surface"}`} onClick={() => updateIng(idx, { used_in: on ? ing.used_in.filter((x) => x !== n + 1) : [...ing.used_in, n + 1].sort((a, b) => a - b) })}>
                              {n + 1}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
        <datalist id="recipe-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
        <datalist id="recipe-units">
          {["g", "kg", "ml", "l", "xícara", "colher de sopa", "colher de chá", "un", "dente", "pitada", "lata", "pacote", "maço", "fatia"].map((u) => <option key={u} value={u} />)}
        </datalist>
        <button type="button" className="btn-secondary" onClick={() => setIngText((l) => [...l, { quantity: null, unit: null, item: "", note: null, section: null, used_in: [], qtyText: "" }])}>
          <Plus className="size-4" aria-hidden /> Ingrediente
        </button>
      </section>

      <section className="space-y-2" aria-labelledby="steps-title">
        <div className="flex items-center gap-2 px-1">
          <h2 id="steps-title" className="label mb-0">Modo de preparo</h2>
          {uncertain.includes("steps") && <span className="chip bg-peach text-xs text-[#141414]">Confira</span>}
        </div>
        {f.steps.length === 0 && <p className="px-1 text-sm text-muted">Nenhum passo ainda.</p>}
        <ol className="space-y-3">
          {f.steps.map((s, idx) => (
            <li key={idx} className="space-y-1 rounded-3xl bg-surface-2 p-2">
              <div className="flex items-start gap-2">
                <span className="mt-3 flex size-6 shrink-0 items-center justify-center rounded-full bg-lime text-xs font-medium text-[#141414]" aria-hidden>{idx + 1}</span>
                <textarea className="input min-h-24 flex-1 py-3" aria-label={`Passo ${idx + 1}`} value={s} onChange={(e) => set("steps", f.steps.map((x, i) => (i === idx ? e.target.value : x)))} />
              </div>
              <div className="flex justify-end gap-1">
                <button type="button" className="btn-icon" disabled={idx === 0} aria-label={`Subir passo ${idx + 1}`} onClick={() => swapSteps(idx, idx - 1)}><ArrowUp className="size-4" aria-hidden /></button>
                <button type="button" className="btn-icon" disabled={idx === f.steps.length - 1} aria-label={`Descer passo ${idx + 1}`} onClick={() => swapSteps(idx, idx + 1)}><ArrowDown className="size-4" aria-hidden /></button>
                <button type="button" className="btn-icon text-danger" aria-label={`Remover passo ${idx + 1}`} onClick={() => setSteps(f.steps.filter((_, i) => i !== idx), (n) => (n === idx + 1 ? null : n > idx + 1 ? n - 1 : n))}><Trash2 className="size-4" aria-hidden /></button>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="btn-secondary" onClick={() => set("steps", [...f.steps, ""])}>
          <Plus className="size-4" aria-hidden /> Passo
        </button>
      </section>

      <div>
        <label htmlFor="rtips" className="label">Dicas</label>
        <textarea id="rtips" className="input min-h-24 py-3" value={f.tips.join("\n")} onChange={(e) => set("tips", e.target.value.split("\n"))} />
        <p className="help">Uma por linha.</p>
      </div>
      <fieldset className="min-w-0">
        <legend className="label">Quando servir</legend>
        <PeriodPicker value={f.periods} onChange={(v) => set("periods", v)} />
        <p className="help">Dá para marcar mais de um.</p>
      </fieldset>
      <div>
        <label htmlFor="rcat" className="label">Tipo de receita</label>
        <select
          id="rcat"
          className="input"
          value={f.category ?? guessCategory(f.title, f.tags, ingText.map((i) => i.item))}
          onChange={(e) => set("category", e.target.value)}
        >
          {RECIPE_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>{c.icon} {c.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="rtags" className="label">Tags</label>
        <input id="rtags" className="input" value={f.tags.join(", ")} onChange={(e) => set("tags", e.target.value.split(","))} />
        <p className="help">Separe por vírgula, como airfryer, doce.</p>
      </div>
      <div>
        <label htmlFor="rvideo" className="label">Link do vídeo (opcional)</label>
        <input id="rvideo" className="input" inputMode="url" value={f.video_url ?? ""} onChange={(e) => { set("video_url", e.target.value); setMsg(""); }} />
        <p className="help">YouTube, Instagram, TikTok, Vimeo ou Dailymotion.</p>
      </div>
      <AttachmentField householdId={householdId} folder="receitas" value={f.photo_path} onChange={(v) => set("photo_path", v)} label="Foto" accept="image/*" />
      {f.source_text && (
        <details className="rounded-2xl bg-surface-2 p-3 text-sm">
          <summary className="cursor-pointer">Legenda original{f.source_author ? ` de ${f.source_author}` : ""}</summary>
          <p className="mt-2 whitespace-pre-wrap text-muted">{f.source_text}</p>
        </details>
      )}
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <div className="flex gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="btn-secondary min-h-12 flex-1">Cancelar</button>}
        <button type="submit" className="btn-primary min-h-12 flex-1" disabled={saving}>{saving ? "Salvando…" : "Salvar receita"}</button>
      </div>
    </form>
  );
}
