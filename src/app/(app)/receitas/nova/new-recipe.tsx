"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Bookmark, ClipboardPaste, Link2, PenLine, Sparkles } from "lucide-react";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { ptError } from "@/lib/errors";
import { detectPlatform, extractUrl, type SourceInfo } from "@/lib/recipes/sources";
import { guessCategory } from "@/lib/recipes/categories";
import { saveRecipe, type RecipeForm } from "@/lib/recipes/save";
import type { ExtractResponse } from "@/app/api/receitas/extrair/route";
import { RecipeEditor } from "../recipe-editor";

type Uncertain = Parameters<typeof RecipeEditor>[0]["uncertain"];

const EMPTY: RecipeForm = {
  title: "", source_url: null, source_platform: "manual", source_author: null, source_text: null, photo_path: null,
  servings: null, total_minutes: null, steps: [""], tips: [], tags: [], category: null, ingredients: [{ quantity: null, unit: null, item: "", note: null }],
};

export function NewRecipe() {
  const { household } = useHousehold();
  const router = useRouter();
  const params = useSearchParams();
  // Atalho do iPhone / compartilhar: /receitas/nova?url=...
  const shared = params.get("url") ?? params.get("text") ?? "";
  const [link, setLink] = useState(extractUrl(shared) ?? "");
  const [text, setText] = useState("");
  const [showText, setShowText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<{ form: RecipeForm; uncertain: Uncertain; auto: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  // Leitura sem receita (sem legenda, falhou ou não é receita): dá para guardar só o vídeo no acervo
  const [linkOnly, setLinkOnly] = useState<{ url: string; source: SourceInfo | null; photoPath: string | null } | null>(null);

  async function extract() {
    setBusy(true);
    setError("");
    setNotice("");
    setLinkOnly(null);
    const url = link.trim() ? extractUrl(link) : null;
    if (link.trim() && !url) {
      setBusy(false);
      return setError("Esse link não parece válido.");
    }
    try {
      const res = await fetch("/api/receitas/extrair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ householdId: household.id, url, text: showText ? text : undefined }),
      });
      const data = (await res.json()) as ExtractResponse | { message: string };
      if (!res.ok || !("status" in data)) {
        if (url && res.status !== 401 && res.status !== 403) setLinkOnly({ url, source: null, photoPath: null });
        return setError(("message" in data && data.message) || "Algo deu errado.");
      }
      const base: RecipeForm = {
        ...EMPTY,
        source_url: url,
        source_platform: url ? detectPlatform(url) : "manual",
        source_author: data.source?.author ?? null,
        source_text: (showText && text.trim()) || data.source?.caption || null,
        title: data.source?.title ?? "",
        photo_path: data.photoPath,
      };
      if (data.status === "ok") {
        const d = data.draft;
        setDraft({
          auto: true,
          uncertain: d.uncertain_fields,
          form: {
            ...base,
            title: d.title || base.title,
            servings: d.servings,
            total_minutes: d.total_minutes,
            steps: d.steps.length ? d.steps : [""],
            tips: d.tips,
            tags: d.tags,
            category: d.category ?? guessCategory(d.title, d.tags, d.ingredients.map((i) => i.item)),
            ingredients: d.ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, item: i.item, note: i.note, uncertain: i.uncertain })),
          },
        });
      } else if (data.status === "needs_text" || data.status === "not_recipe") {
        setShowText(true);
        setNotice(data.message);
        if (url) setLinkOnly({ url, source: data.source, photoPath: data.photoPath });
      } else {
        // Leitura automática desligada: segue para o preenchimento manual, com a legenda guardada
        setNotice(data.message);
        setDraft({ auto: false, uncertain: [], form: base });
      }
    } catch (err) {
      setError(ptError(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveLinkOnly() {
    if (!linkOnly) return;
    const { url, source, photoPath } = linkOnly;
    const platform = detectPlatform(url);
    const name = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", outro: "link" }[platform];
    const title = (source?.title?.trim() || (source?.author ? `Vídeo de ${source.author}` : `Vídeo do ${name}`)).slice(0, 160);
    await save({
      ...EMPTY,
      title,
      source_url: url,
      source_platform: platform,
      source_author: source?.author ?? null,
      source_text: (showText && text.trim()) || source?.caption || null,
      photo_path: photoPath,
      category: guessCategory(title, [], []),
      steps: [],
      ingredients: [],
    });
  }

  async function save(form: RecipeForm) {
    setSaving(true);
    try {
      const id = await saveRecipe(household.id, form);
      router.replace(`/receitas/${id}`);
    } catch (err) {
      setError(ptError(err));
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title={draft ? "Revisar receita" : "Nova receita"} />
      <div className="mx-auto max-w-2xl space-y-3 px-4 pb-6 md:px-6">
        {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
        {notice && <p role="status" className="rounded-2xl bg-sky p-3 text-sm">{notice}</p>}

        {draft ? (
          <div className="card p-5">
            {draft.auto && (
              <p className="mb-4 flex items-start gap-2 rounded-2xl bg-lime p-3 text-sm text-foreground">
                <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
                Confira antes de salvar. Campos com contorno laranja são os que a leitura não teve certeza.
              </p>
            )}
            <RecipeEditor householdId={household.id} initial={draft.form} uncertain={draft.uncertain} saving={saving} onSave={save} onCancel={() => setDraft(null)} />
          </div>
        ) : (
          <>
            <section className="card space-y-4 bg-peach p-5 md:p-6">
              <p className="headline text-4xl">
                Cole o link<span className="text-foreground/55"> do Reels, TikTok ou YouTube.</span>
              </p>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  extract();
                }}
              >
                <div className="flex gap-2">
                  <label htmlFor="rlink" className="sr-only">Link do vídeo</label>
                  <input id="rlink" className="input bg-surface" inputMode="url" placeholder="https://www.instagram.com/reel/…" value={link} onChange={(e) => setLink(e.target.value)} />
                  <button
                    type="button"
                    className="btn-secondary size-12 shrink-0 bg-surface px-0"
                    aria-label="Colar link"
                    onClick={async () => {
                      try {
                        const t = await navigator.clipboard.readText();
                        setLink(extractUrl(t) ?? t);
                      } catch {}
                    }}
                  >
                    <ClipboardPaste className="size-5" />
                  </button>
                </div>
                {showText && (
                  <div>
                    <label htmlFor="rtext" className="label">Legenda ou texto da receita</label>
                    <textarea id="rtext" className="input min-h-40 bg-surface py-3 text-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder="Cole aqui a legenda do post" />
                  </div>
                )}
                <button className="btn-primary w-full" disabled={busy || (!link.trim() && !text.trim())}>
                  <Link2 className="size-4" aria-hidden /> {busy ? "Lendo a receita…" : "Ler receita"}
                </button>
              </form>
            </section>
            {linkOnly && (
              <button className="card flex w-full items-center gap-3 bg-lime p-5 text-left" onClick={saveLinkOnly} disabled={saving}>
                <Bookmark className="size-5 shrink-0" aria-hidden />
                <span>
                  <span className="block font-medium">{saving ? "Guardando…" : "Guardar só o vídeo"}</span>
                  <span className="text-sm text-foreground/70">Entra no acervo com a miniatura; a receita você completa depois.</span>
                </span>
              </button>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {!showText && (
                <button className="card flex items-center gap-3 p-5 text-left" onClick={() => setShowText(true)}>
                  <ClipboardPaste className="size-5 shrink-0" aria-hidden />
                  <span><span className="block font-medium">Colar a legenda</span><span className="text-sm text-muted">Quando o link não traz o texto</span></span>
                </button>
              )}
              <button className="card flex items-center gap-3 p-5 text-left" onClick={() => setDraft({ auto: false, uncertain: [], form: { ...EMPTY, source_url: extractUrl(link), source_platform: extractUrl(link) ? detectPlatform(link) : "manual", source_text: text.trim() || null } })}>
                <PenLine className="size-5 shrink-0" aria-hidden />
                <span><span className="block font-medium">Digitar a receita</span><span className="text-sm text-muted">Sem leitura automática</span></span>
              </button>
            </div>
            <p className="px-1 text-xs text-muted">Uso pessoal: a receita fica só na sua casa, com o link e a legenda originais guardados.</p>
          </>
        )}
      </div>
    </>
  );
}
