"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { AttachmentField } from "@/components/attachment-field";
import { parseDecimal } from "@/lib/format";
import { formatAmount } from "@/lib/recipes/scale";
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

  function move<T>(list: T[], idx: number, dir: -1 | 1) {
    const j = idx + dir;
    if (j < 0 || j >= list.length) return list;
    const next = list.slice();
    [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) return setMsg("Dê um nome à receita.");
        const ingredients: IngredientDraft[] = ingText
          .filter((i) => i.item.trim())
          .map((i) => ({ quantity: parseQty(i.qtyText), unit: i.unit, item: i.item, note: i.note }));
        onSave({ ...f, ingredients });
      }}
    >
      <div>
        <label htmlFor="rtitle" className="label">Nome</label>
        <input id="rtitle" className={`input ${flag("title")}`} value={f.title} onChange={(e) => set("title", e.target.value)} required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="rserv" className="label">Porções</label>
          <input id="rserv" type="number" min={1} max={100} className={`input ${flag("servings")}`} value={f.servings ?? ""} onChange={(e) => set("servings", e.target.value ? Math.max(1, Number(e.target.value)) : null)} />
        </div>
        <div>
          <label htmlFor="rmin" className="label">Tempo (min)</label>
          <input id="rmin" type="number" min={1} className={`input ${flag("total_minutes")}`} value={f.total_minutes ?? ""} onChange={(e) => set("total_minutes", e.target.value ? Math.max(1, Number(e.target.value)) : null)} />
        </div>
      </div>

      <fieldset className={`space-y-2 rounded-2xl p-1 ${flag("ingredients")}`}>
        <legend className="label px-1">Ingredientes</legend>
        {ingText.map((ing, idx) => (
          <div key={idx} className={`grid grid-cols-[4.5rem_5.5rem_1fr_auto] items-center gap-1.5 rounded-2xl ${ing.uncertain ? "bg-peach/60 p-1" : ""}`}>
            <input className="input min-h-10 px-3 text-sm" aria-label={`Quantidade do ingrediente ${idx + 1}`} placeholder="Qtd." value={ing.qtyText} onChange={(e) => updateIng(idx, { qtyText: e.target.value })} />
            <input className="input min-h-10 px-3 text-sm" aria-label={`Unidade do ingrediente ${idx + 1}`} placeholder="un." list="recipe-units" value={ing.unit ?? ""} onChange={(e) => updateIng(idx, { unit: e.target.value || null })} />
            <input className="input min-h-10 px-3 text-sm" aria-label={`Ingrediente ${idx + 1}`} placeholder="Ingrediente" value={ing.item} onChange={(e) => updateIng(idx, { item: e.target.value })} />
            <button type="button" className="btn-ghost size-10 px-0 text-danger" aria-label={`Remover ingrediente ${idx + 1}`} onClick={() => setIngText((l) => l.filter((_, i) => i !== idx))}>
              <Trash2 className="size-4" />
            </button>
            {(ing.note || ing.uncertain) && (
              <input className="input col-span-4 min-h-9 px-3 text-xs" aria-label={`Observação do ingrediente ${idx + 1}`} placeholder="Observação" value={ing.note ?? ""} onChange={(e) => updateIng(idx, { note: e.target.value || null })} />
            )}
          </div>
        ))}
        <datalist id="recipe-units">
          {["g", "kg", "ml", "l", "xícara", "colher de sopa", "colher de chá", "un", "dente", "pitada", "lata", "maço", "fatia"].map((u) => <option key={u} value={u} />)}
        </datalist>
        <button type="button" className="chip" onClick={() => setIngText((l) => [...l, { quantity: null, unit: null, item: "", note: null, qtyText: "" }])}>
          <Plus className="size-4" aria-hidden /> Ingrediente
        </button>
      </fieldset>

      <fieldset className={`space-y-2 rounded-2xl p-1 ${flag("steps")}`}>
        <legend className="label px-1">Modo de preparo</legend>
        {f.steps.map((s, idx) => (
          <div key={idx} className="flex items-start gap-1.5">
            <span className="mt-2.5 w-6 text-center text-sm text-muted">{idx + 1}</span>
            <textarea className="input min-h-16 flex-1 py-2 text-sm" aria-label={`Passo ${idx + 1}`} value={s} onChange={(e) => set("steps", f.steps.map((x, i) => (i === idx ? e.target.value : x)))} />
            <div className="flex flex-col">
              <button type="button" className="btn-ghost size-8 px-0" aria-label={`Subir passo ${idx + 1}`} onClick={() => set("steps", move(f.steps, idx, -1))}><ArrowUp className="size-3.5" /></button>
              <button type="button" className="btn-ghost size-8 px-0" aria-label={`Descer passo ${idx + 1}`} onClick={() => set("steps", move(f.steps, idx, 1))}><ArrowDown className="size-3.5" /></button>
              <button type="button" className="btn-ghost size-8 px-0 text-danger" aria-label={`Remover passo ${idx + 1}`} onClick={() => set("steps", f.steps.filter((_, i) => i !== idx))}><Trash2 className="size-3.5" /></button>
            </div>
          </div>
        ))}
        <button type="button" className="chip" onClick={() => set("steps", [...f.steps, ""])}>
          <Plus className="size-4" aria-hidden /> Passo
        </button>
      </fieldset>

      <div>
        <label htmlFor="rtips" className="label">Dicas (uma por linha)</label>
        <textarea id="rtips" className="input min-h-16 py-2 text-sm" value={f.tips.join("\n")} onChange={(e) => set("tips", e.target.value.split("\n"))} />
      </div>
      <div>
        <label htmlFor="rtags" className="label">Tags (separadas por vírgula)</label>
        <input id="rtags" className="input" placeholder="jantar, airfryer, doce" value={f.tags.join(", ")} onChange={(e) => set("tags", e.target.value.split(","))} />
      </div>
      <AttachmentField householdId={householdId} folder="receitas" value={f.photo_path} onChange={(v) => set("photo_path", v)} label="Foto" accept="image/*" />
      {f.source_text && (
        <details className="rounded-2xl bg-surface-2 p-3 text-sm">
          <summary className="cursor-pointer">Legenda original{f.source_author ? ` de ${f.source_author}` : ""}</summary>
          <p className="mt-2 whitespace-pre-wrap text-muted">{f.source_text}</p>
        </details>
      )}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <div className="flex gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="btn-secondary flex-1">Cancelar</button>}
        <button type="submit" className="btn-primary flex-1" disabled={saving}>{saving ? "Salvando…" : "Salvar receita"}</button>
      </div>
    </form>
  );
}
