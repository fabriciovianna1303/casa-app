"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Camera, ClipboardPaste, Film, Images, Link2, PenLine, Sparkles, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/toast";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { ptError } from "@/lib/errors";
import { detectPlatform, extractUrl, type SourceInfo } from "@/lib/recipes/sources";
import { findSaved } from "@/lib/recipes/link";
import { guessCategory } from "@/lib/recipes/categories";
import { MAX_PHOTOS, preparePhoto } from "@/lib/recipes/photos";
import { saveRecipe, type RecipeForm } from "@/lib/recipes/save";
import type { ExtractResponse } from "@/app/api/receitas/extrair/route";
import { RecipeEditor } from "../recipe-editor";

type Uncertain = Parameters<typeof RecipeEditor>[0]["uncertain"];

const EMPTY: RecipeForm = {
  title: "", source_url: null, source_platform: "manual", source_author: null, source_text: null, photo_path: null,
  servings: null, total_minutes: null, steps: [""], tips: [], tags: [], category: null, periods: [], video_url: null, ingredients: [{ quantity: null, unit: null, item: "", note: null, section: null, used_in: [] }],
};

/** Vindo do botão "Adicionar": ?modo=digitar abre o formulário e ?modo=foto desce até as fotos */
export function NewRecipe() {
  const mode = useSearchParams().get("modo");
  return <NewRecipeInner key={mode} mode={mode} />;
}

function NewRecipeInner({ mode }: { mode: string | null }) {
  const { household } = useHousehold();
  const router = useRouter();
  const { show } = useToast();
  const params = useSearchParams();
  // Atalho do iPhone / compartilhar: /receitas/nova?url=...
  const shared = params.get("url") ?? params.get("text") ?? "";
  const [link, setLink] = useState(extractUrl(shared) ?? "");
  const [text, setText] = useState("");
  const [showText, setShowText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<{ form: RecipeForm; uncertain: Uncertain; auto: boolean } | null>(mode === "digitar" ? { auto: false, uncertain: [], form: EMPTY } : null);
  const [saving, setSaving] = useState(false);
  // Site ou canal do autor em que a receita foi achada, quando o post não a trazia
  const [foundAt, setFoundAt] = useState<string | null>(null);
  // Leitura sem receita (sem legenda, falhou ou não é receita): dá para guardar só o vídeo no acervo
  const [linkOnly, setLinkOnly] = useState<{ url: string; source: SourceInfo | null; photoPath: string | null } | null>(null);

  // Receita já guardada com este link: avisa antes de gastar uma leitura
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null);

  const [stage, setStage] = useState("");
  // Fotos e prints já reduzidos, esperando a leitura
  const [photos, setPhotos] = useState<{ id: string; blob: Blob; url: string }[]>([]);
  const [preparing, setPreparing] = useState(false);

  async function addPhotos(files: File[]) {
    const list = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (!list.length) return;
    setError("");
    setNotice("");
    setPreparing(true);
    const next = [...photos];
    try {
      for (const file of list) {
        const room = MAX_PHOTOS - next.length;
        if (room <= 0) {
          setError(`Dá para ler até ${MAX_PHOTOS} imagens por vez. As que passaram disso ficaram de fora.`);
          break;
        }
        for (const blob of await preparePhoto(file, room)) next.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
      }
    } catch (err) {
      setError(ptError(err));
    } finally {
      setPhotos(next);
      setPreparing(false);
    }
  }

  function removePhoto(id: string) {
    setPhotos((l) => l.filter((p) => p.id !== id || (URL.revokeObjectURL(p.url), false)));
  }

  // Colar um print (Ctrl+V / Cmd+V) em qualquer ponto da tela
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (!files.length || draft || busy || preparing) return;
      e.preventDefault();
      addPhotos(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  useEffect(() => {
    if (mode === "foto") document.getElementById("fotos")?.scrollIntoView({ block: "center" });
  }, [mode]);

  // Veio do "Compartilhar" (Android) ou do Atalho do iPhone com o link: já começa a ler
  const autoRead = useRef(false);
  useEffect(() => {
    if (autoRead.current || !extractUrl(shared)) return;
    autoRead.current = true;
    extract();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só na abertura
  }, []);

  /** Vídeo salvo no celular (Instagram/TikTok não entregam o vídeo ao app): sobe para a área temporária e lê. */
  async function sendVideo(file: File) {
    setError("");
    setNotice("");
    if (!/^video\//.test(file.type) && !/\.(mp4|mov|m4v|webm)$/i.test(file.name)) return setError("Escolha um arquivo de vídeo.");
    if (file.size > 50 * 1024 * 1024) return setError("O vídeo passa de 50 MB. Corte o vídeo ou grave a tela só da parte da receita.");
    setBusy(true);
    setStage("Enviando o vídeo…");
    const ext = /\.mov$/i.test(file.name) || file.type === "video/quicktime" ? "mov" : /\.webm$/i.test(file.name) ? "webm" : /\.m4v$/i.test(file.name) ? "m4v" : "mp4";
    const path = `${household.id}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await createClient().storage.from("receitas-videos").upload(path, file, { contentType: file.type || "video/mp4", upsert: false });
    if (upErr) {
      setBusy(false);
      setStage("");
      return setError("Não deu para enviar o vídeo. Confira a internet e tente de novo.");
    }
    setStage("Assistindo ao vídeo e transcrevendo a receita…");
    await extract(path);
    setStage("");
  }

  /** Falha na busca não impede a leitura: só fica sem o aviso. */
  async function lookSaved(url: string) {
    const { data } = await createClient().from("recipes").select("id, title, source_url").eq("household_id", household.id).not("source_url", "is", null);
    return findSaved((data ?? []) as { id: string; title: string; source_url: string | null }[], url);
  }

  async function extract(videoPath?: string, again = false) {
    setBusy(true);
    setSaved(null);
    const withPhotos = !videoPath && photos.length > 0;
    if (withPhotos) setStage(photos.length > 1 ? `Lendo as ${photos.length} imagens…` : "Lendo a imagem…");
    else if (!videoPath && extractUrl(link) && detectPlatform(link) === "youtube") setStage("Assistindo ao vídeo do YouTube e transcrevendo a receita…");
    setError("");
    setNotice("");
    setLinkOnly(null);
    const url = link.trim() ? extractUrl(link) : null;
    if (link.trim() && !url) {
      setBusy(false);
      return setError("Esse link não parece válido.");
    }
    try {
      if (url && !again && !videoPath) {
        const found = await lookSaved(url);
        if (found) return setSaved(found);
      }
      let request: RequestInit = { headers: { "content-type": "application/json" }, body: JSON.stringify({ householdId: household.id, url, text: showText ? text : undefined, videoPath }) };
      if (withPhotos) {
        const form = new FormData();
        form.set("householdId", household.id);
        if (url) form.set("url", url);
        if (showText && text.trim()) form.set("text", text);
        photos.forEach((p, i) => form.append("photos", p.blob, `receita-${i + 1}.jpg`));
        request = { body: form };
      }
      const res = await fetch("/api/receitas/extrair", { method: "POST", ...request });
      const data = (await res.json()) as ExtractResponse | { message: string };
      if (!res.ok || !("status" in data)) {
        if (url && res.status !== 401 && res.status !== 403) setLinkOnly({ url, source: null, photoPath: null });
        return setError(("message" in data && data.message) || "Algo deu errado.");
      }
      // O servidor resolve links curtos: o mesmo vídeo pode já estar guardado pelo endereço completo
      const finalUrl = data.source?.url ?? url;
      if (finalUrl && finalUrl !== url && !again) setSaved(await lookSaved(finalUrl));
      const base: RecipeForm = {
        ...EMPTY,
        source_url: finalUrl,
        source_platform: finalUrl ? detectPlatform(finalUrl) : "manual",
        source_author: data.source?.author ?? null,
        source_text: (showText && text.trim()) || data.source?.caption || null,
        title: data.source?.title ?? "",
        photo_path: data.photoPath,
        video_url: data.source?.videoUrl ?? null,
      };
      if (data.status === "ok") {
        const d = data.draft;
        setFoundAt(data.foundAt ?? null);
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
            ingredients: d.ingredients.map((i) => ({ quantity: i.quantity, unit: i.unit, item: i.item, note: i.note, section: i.section, used_in: i.used_in, uncertain: i.uncertain })),
          },
        });
      } else if (data.status === "needs_text" || data.status === "not_recipe") {
        setShowText(true);
        setNotice(data.message);
        if (finalUrl) setLinkOnly({ url: finalUrl, source: data.source, photoPath: data.photoPath });
      } else {
        // Leitura automática desligada: segue para o preenchimento manual, com a legenda guardada
        setNotice(data.message);
        setDraft({ auto: false, uncertain: [], form: base });
      }
    } catch (err) {
      setError(ptError(err));
    } finally {
      setBusy(false);
      setStage("");
    }
  }

  async function saveLinkOnly() {
    if (!linkOnly) return;
    const { url, source, photoPath } = linkOnly;
    const platform = detectPlatform(url);
    const name = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", outro: "link" }[platform];
    const title = (source?.title?.trim() || (source?.author ? `Vídeo de ${source.author}` : platform === "outro" ? "Receita de um site" : `Vídeo do ${name}`)).slice(0, 160);
    await save({
      ...EMPTY,
      title,
      source_url: url,
      source_platform: platform,
      source_author: source?.author ?? null,
      source_text: (showText && text.trim()) || source?.caption || null,
      photo_path: photoPath,
      video_url: source?.videoUrl ?? null,
      category: guessCategory(title, [], []),
      steps: [],
      ingredients: [],
    });
  }

  async function save(form: RecipeForm) {
    setSaving(true);
    try {
      const id = await saveRecipe(household.id, form);
      show("Receita salva");
      router.replace(`/receitas/${id}`);
    } catch (err) {
      setError(ptError(err));
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title={draft?.auto ? "Revisar receita" : "Nova receita"} back={{ href: "/receitas", label: "Receitas" }} />
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        {error && <p role="alert" className="alert-error">{error}</p>}
        {notice && <p role="status" className="alert-info">{notice}</p>}

        {saved && (
          <section role="status" className="card space-y-3 bg-lime p-5 text-foreground">
            <p><span className="font-medium">Você já tem esta receita:</span> {saved.title}</p>
            <div className="flex flex-wrap gap-2">
              <Link href={`/receitas/${saved.id}`} className="btn-primary">Abrir receita</Link>
              {!draft && <button type="button" className="btn-secondary bg-surface" disabled={busy} onClick={() => extract(undefined, true)}>Ler de novo</button>}
            </div>
          </section>
        )}

        {draft ? (
          <div className="card p-5">
            {draft.auto && (
              <p className="mb-4 flex items-start gap-2 rounded-2xl bg-lime p-3 text-sm text-foreground">
                <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
                Confira antes de salvar. Campos com contorno laranja são os que a leitura não teve certeza.
              </p>
            )}
            {draft.auto && foundAt && (
              <p className="mb-4 rounded-2xl bg-sky p-3 text-sm text-foreground">
                O post não trazia a receita. Ela veio de <a href={foundAt} target="_blank" rel="noreferrer" className="font-medium underline">{new URL(foundAt).hostname.replace(/^www\./, "")}</a>, do mesmo autor. Confira se é a do vídeo.
              </p>
            )}
            {draft.auto && !draft.form.steps.some((s) => s.trim()) && (
              <p className="mb-4 rounded-2xl bg-peach p-3 text-sm text-foreground">
                Achamos os ingredientes, mas não o modo de preparo. Escreva os passos abaixo ou cancele e envie o vídeo.
              </p>
            )}
            <RecipeEditor householdId={household.id} initial={draft.form} uncertain={draft.uncertain} saving={saving} onSave={save} onCancel={() => setDraft(null)} />
          </div>
        ) : (
          <>
            <section className="card space-y-4 bg-peach p-5 md:p-6">
              <p className="headline text-4xl">
                Cole o link<span className="text-foreground/55"> do vídeo ou do site da receita.</span>
              </p>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  extract();
                }}
              >
                <label htmlFor="rlink" className="label">Link da receita</label>
                <div className="flex gap-2">
                  <input id="rlink" className="input" inputMode="url" value={link} onChange={(e) => { setLink(e.target.value); setSaved(null); }} />
                  <button
                    type="button"
                    className="btn-secondary size-12 shrink-0 bg-surface px-0"
                    aria-label="Colar link"
                    onClick={async () => {
                      try {
                        const t = await navigator.clipboard.readText();
                        setLink(extractUrl(t) ?? t);
                        setSaved(null);
                      } catch {}
                    }}
                  >
                    <ClipboardPaste className="size-5" />
                  </button>
                </div>
                {showText && (
                  <div>
                    <label htmlFor="rtext" className="label">Legenda ou texto da receita</label>
                    <textarea id="rtext" className="input min-h-40 py-3" value={text} onChange={(e) => setText(e.target.value)} />
                  </div>
                )}
                <button className="btn-primary min-h-12 w-full" disabled={busy || preparing || (!link.trim() && !text.trim())}>
                  <Link2 className="size-4" aria-hidden /> {busy ? stage || "Lendo a receita…" : "Ler receita"}
                </button>
              </form>
            </section>
            <section id="fotos" className="card space-y-4 p-5 md:p-6" aria-labelledby="fotos-titulo">
              <div>
                <h2 id="fotos-titulo" className="font-medium">Ler de uma foto ou print</h2>
                <p className="text-sm text-muted">Livro, caderno, embalagem ou tela do celular. Até {MAX_PHOTOS} imagens da mesma receita.</p>
              </div>
              {photos.length > 0 && (
                <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6" aria-label="Imagens escolhidas">
                  {photos.map((p, i) => (
                    <li key={p.id} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element -- imagem local, ainda não enviada */}
                      <img src={p.url} alt={`Imagem ${i + 1}`} className="aspect-[3/4] w-full rounded-2xl bg-surface-2 object-cover" />
                      <button type="button" className="absolute top-0 right-0 flex size-11 items-center justify-center" disabled={busy} onClick={() => removePhoto(p.id)} aria-label={`Remover imagem ${i + 1}`}>
                        <span className="flex size-7 items-center justify-center rounded-full bg-black/75 text-white"><X className="size-4" aria-hidden /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {photos.length < MAX_PHOTOS && (
                <div className="flex flex-wrap gap-2">
                  {/* No computador o seletor de arquivos basta */}
                  <PhotoButton icon={<Camera className="size-4" aria-hidden />} label="Tirar foto" className="hidden pointer-coarse:inline-flex" disabled={busy || preparing} camera onFiles={addPhotos} />
                  <PhotoButton icon={<Images className="size-4" aria-hidden />} label={photos.length ? "Escolher mais" : "Escolher fotos"} disabled={busy || preparing} onFiles={addPhotos} />
                </div>
              )}
              {preparing && <p role="status" className="text-sm text-muted">Preparando as imagens…</p>}
              {photos.length > 0 && (
                <button type="button" className="btn-primary min-h-12 w-full" disabled={busy || preparing} onClick={() => extract()}>
                  <Sparkles className="size-4" aria-hidden /> {busy ? stage || "Lendo a receita…" : photos.length > 1 ? `Ler receita das ${photos.length} imagens` : "Ler receita da imagem"}
                </button>
              )}
              <p className="text-xs text-muted">As imagens vão para a leitura automática do Google e não ficam guardadas no app.</p>
            </section>
            {linkOnly && (
              <button className="card flex w-full items-center gap-3 bg-lime p-5 text-left" onClick={saveLinkOnly} disabled={saving}>
                <Bookmark className="size-5 shrink-0" aria-hidden />
                <span>
                  <span className="block font-medium">{saving ? "Guardando…" : detectPlatform(linkOnly.url) === "outro" ? "Guardar só o link" : "Guardar só o vídeo"}</span>
                  <span className="text-sm text-foreground/70">Entra no acervo com a miniatura; a receita você completa depois.</span>
                </span>
              </button>
            )}
            <label className={`card flex cursor-pointer items-center gap-3 p-5 text-left ${busy ? "pointer-events-none opacity-60" : ""}`}>
              <Film className="size-5 shrink-0" aria-hidden />
              <span className="flex-1">
                <span className="block font-medium">{busy && stage ? stage : "Enviar o vídeo"}</span>
                <span className="text-sm text-muted">
                  Para Reels e TikTok sem a receita escrita: salve o vídeo no celular (ou grave a tela) e envie. O app assiste, transcreve o que é falado e monta a receita. O vídeo é apagado depois.
                </span>
              </span>
              <input
                type="file"
                accept="video/*"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) sendVideo(f);
                }}
              />
            </label>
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
            <details className="card p-5 text-sm" data-testid="share-help">
              <summary className="cursor-pointer font-medium">Mandar direto do Instagram, TikTok ou YouTube</summary>
              <div className="mt-3 space-y-3 text-muted">
                <p>
                  <span className="font-medium text-foreground">Android e computador:</span> com o Hestia instalado na tela inicial, toque em Compartilhar no vídeo e escolha Hestia. A receita começa a ser lida sozinha.
                </p>
                <div>
                  <p className="font-medium text-foreground">iPhone (uma vez, pelo app Atalhos):</p>
                  <ol className="mt-1 list-decimal space-y-1 pl-5">
                    <li>Abra o app Atalhos, toque em + e dê o nome “Receita no Hestia”.</li>
                    <li>Toque no ícone de ajustes do atalho e ligue “Mostrar na Folha de Compartilhamento”, aceitando URLs.</li>
                    <li>Adicione a ação “Abrir URLs” com o endereço <span className="font-mono text-foreground">{typeof window === "undefined" ? "https://hestialist.vercel.app" : window.location.origin}/receitas/nova?url=</span> seguido da variável “Entrada do Atalho”.</li>
                    <li>Pronto: no Instagram, TikTok ou YouTube, toque em Compartilhar, depois em “Receita no Hestia”.</li>
                  </ol>
                </div>
              </div>
            </details>
          </>
        )}
      </div>
    </>
  );
}

function PhotoButton({ icon, label, className = "", disabled, camera, onFiles }: { icon: React.ReactNode; label: string; className?: string; disabled: boolean; camera?: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label className={`btn-secondary flex-1 cursor-pointer whitespace-nowrap focus-within:outline-2 focus-within:outline-offset-2 ${disabled ? "pointer-events-none opacity-60" : ""} ${className}`}>
      {icon} {label}
      <input
        type="file"
        accept="image/*"
        multiple={!camera}
        capture={camera ? "environment" : undefined}
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          onFiles(files);
        }}
      />
    </label>
  );
}
