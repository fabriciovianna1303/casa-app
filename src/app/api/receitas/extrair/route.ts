import { NextResponse } from "next/server";
import { safeFetch } from "@/lib/safe-fetch";
import { createClient } from "@/lib/supabase/server";
import { detectPlatform, extractUrl, fetchSource, youtubeId, type SourceInfo } from "@/lib/recipes/sources";
import { deleteGeminiFile, ExtractionBusy, ExtractionUnavailable, extractRecipe, uploadVideoToGemini, type PhotoInput, type RecipeDraft, type VideoInput } from "@/lib/recipes/extract";
import { findOriginal } from "@/lib/recipes/find-original";
import { findVideo, readSite, resolveShort } from "@/lib/recipes/read-site";
import { imageType, MAX_PHOTO_BYTES, MAX_PHOTOS } from "@/lib/recipes/photos";
import { captionLinks, looksComplete, sameRecipe, siteDraft, type SiteRecipe } from "@/lib/recipes/site";

// Com vídeo, o Gemini precisa assistir antes de responder
export const maxDuration = 120;

/** Vídeo enviado pela pessoa: área temporária do Storage (apagado depois da leitura). */
const VIDEO_BUCKET = "receitas-videos";
const VIDEO_TYPES = /^video\/(mp4|quicktime|webm|x-m4v)$/;

/** Extrações automáticas por casa a cada 24 h (controle de custo da IA). */
const DAILY_LIMIT = 30;
/** Capas que vão direto para a IA: só destes sites. Páginas e capas de outros sites passam pelo safeFetch. */
const IMAGE_HOSTS = ["cdninstagram.com", "fbcdn.net", "tiktokcdn.com", "tiktokcdn-us.com", "ibyteimg.com", "ytimg.com", "ggpht.com"];

export type ExtractResponse =
  | { status: "ok"; draft: RecipeDraft; source: SourceInfo | null; photoPath: string | null; /** Site ou vídeo do autor do post em que a receita foi achada */ foundAt?: string }
  | { status: "needs_text" | "not_recipe" | "unavailable"; source: SourceInfo | null; message: string; photoPath: string | null };

/** Tempo da IA quando o site já entregou a receita pronta */
const SITE_AI_MS = 20_000;

type Body = { householdId?: string; url?: string; text?: string; videoPath?: string; photos?: File[] };

/** Com fotos o pedido vem como formulário; sem fotos, como JSON. */
async function readBody(request: Request): Promise<Body | null> {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return request.json().catch(() => null);
  const form = await request.formData().catch(() => null);
  if (!form) return null;
  const str = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : undefined);
  return { householdId: str("householdId"), url: str("url"), text: str("text"), photos: form.getAll("photos").filter((f): f is File => typeof f !== "string") };
}

/** Confere cada imagem pelo conteúdo; null se alguma não servir. */
async function readPhotos(files: File[]): Promise<PhotoInput[] | null> {
  if (files.length > MAX_PHOTOS || files.some((f) => f.size > MAX_PHOTO_BYTES)) return null;
  const out: PhotoInput[] = [];
  for (const f of files) {
    const buf = Buffer.from(await f.arrayBuffer());
    const mimeType = imageType(buf);
    if (!mimeType) return null;
    out.push({ mimeType, data: buf.toString("base64") });
  }
  return out;
}

export async function POST(request: Request) {
  const started = Date.now();
  const body = await readBody(request);
  if (!body?.householdId) return NextResponse.json({ message: "Pedido inválido." }, { status: 400 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ message: "Faça login." }, { status: 401 });
  const { data: house } = await supabase.from("households").select("id").eq("id", body.householdId).maybeSingle();
  if (!house) return NextResponse.json({ message: "Sem acesso a esta casa." }, { status: 403 });

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await supabase
    .from("recipe_extractions")
    .select("id", { count: "exact", head: true })
    .eq("household_id", house.id)
    .eq("kind", "leitura")
    .gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT) {
    return NextResponse.json({ message: `Limite de ${DAILY_LIMIT} receitas automáticas por dia atingido. Você ainda pode digitar a receita.` }, { status: 429 });
  }

  const photos = await readPhotos(body.photos ?? []);
  if (!photos) return NextResponse.json({ message: `Envie até ${MAX_PHOTOS} imagens em JPG, PNG ou WebP.` }, { status: 400 });

  let url = body.url ? extractUrl(body.url) : null;
  if (body.url && !url) return NextResponse.json({ message: "Link inválido." }, { status: 400 });
  const pastedText = body.text?.trim() || "";

  let source: SourceInfo | null = null;
  // Receita com os dados prontos no site: a leitura funciona até sem a IA
  let siteRecipe: SiteRecipe | null = null;
  let siteBlocked = false;
  let linkedText = "";
  let foundAt: string | undefined;
  let video: VideoInput | null = null;
  if (url) {
    url = await resolveShort(url);
    if (detectPlatform(url) === "outro") {
      const site = await readSite(url);
      siteBlocked = site.blocked;
      // Encurtador que leva a uma rede social segue o caminho da rede
      if (detectPlatform(site.url) !== "outro") {
        url = site.url;
        source = await fetchSource(url);
      } else {
        siteRecipe = site.page?.recipe ?? null;
        source = { url, platform: "outro", title: site.page?.title ?? null, caption: site.page?.text || null, author: siteRecipe?.author ?? null, thumbnailUrl: site.page?.image ?? null, videoUrl: site.page ? await findVideo(site.page) : null };
      }
    } else source = await fetchSource(url);

    // O post só chama para o site ("receita completa no link"): lê o site, se for mesmo a receita do post
    if (source && source.platform !== "outro" && !pastedText && !body.videoPath && source.caption && !looksComplete(source.caption)) {
      const post = `${source.title ?? ""} ${source.caption}`;
      const sites = await Promise.all(captionLinks(source.caption).map(readSite));
      const hit = sites.find((s) => s.page?.recipe?.ingredients.length && s.page.recipe.steps.length && sameRecipe(s.page.recipe.name, post));
      if (hit?.page?.recipe) {
        siteRecipe = hit.page.recipe;
        linkedText = `Receita escrita no site do post (${hit.url}):\n${hit.page.text}`;
        source.caption = `${linkedText}\n\nTexto do post:\n${source.caption}`;
      } else if (!photos.length) {
        // Sem link: procura a mesma receita no site ou no canal de quem postou
        const original = await findOriginal(source);
        if (original) {
          foundAt = original.url;
          if (original.kind === "site") {
            siteRecipe = original.recipe;
            linkedText = `Receita escrita no site do autor do post (${original.url}):\n${original.text}`;
          } else {
            linkedText = `Vídeo da mesma receita no canal do autor do post (${original.url}):\n${original.text}`;
            // Descrição com a receita inteira dispensa assistir ao vídeo
            if (!looksComplete(original.text)) video = { fileUri: original.url };
          }
          source.caption = `${linkedText}\n\nTexto do post:\n${source.caption}`;
        }
      }
    }
  }

  const text = pastedText || source?.caption?.trim() || "";
  const imageUrl = safeImage(source?.thumbnailUrl);

  // Vídeo: no YouTube o Gemini assiste pelo próprio link; no Instagram/TikTok, pelo vídeo que a pessoa enviou
  let geminiFile: string | null = null;
  const videoPath = body.videoPath && new RegExp(`^${house.id}/[0-9a-f-]{36}\\.(mp4|mov|webm|m4v)$`).test(body.videoPath) ? body.videoPath : null;
  const dropVideo = async () => {
    if (geminiFile) await deleteGeminiFile(geminiFile);
    if (videoPath) await supabase.storage.from(VIDEO_BUCKET).remove([videoPath]).then(() => null, () => null);
  };
  if (videoPath) {
    try {
      const { data: blob, error } = await supabase.storage.from(VIDEO_BUCKET).download(videoPath);
      if (error || !blob) throw new Error(error?.message ?? "vídeo não encontrado");
      const type = blob.type && VIDEO_TYPES.test(blob.type) ? blob.type : videoPath.endsWith(".mov") ? "video/quicktime" : "video/mp4";
      const up = await uploadVideoToGemini(await blob.arrayBuffer(), type);
      geminiFile = up.name;
      video = { fileUri: up.fileUri, mimeType: up.mimeType };
    } catch (err) {
      console.error("vídeo da receita", err);
      await dropVideo();
      if (err instanceof ExtractionUnavailable) return NextResponse.json({ message: "A leitura automática ainda não está ligada." }, { status: 503 });
      return NextResponse.json({ message: "Não deu para ler o vídeo. Tente um vídeo menor (até 50 MB) ou cole a legenda." }, { status: 502 });
    }
  } else if (url && !linkedText && !photos.length && detectPlatform(url) === "youtube") {
    const id = youtubeId(url);
    if (id) video = { fileUri: `https://www.youtube.com/watch?v=${id}` };
  }
  // Capa guardada mesmo sem legenda: o vídeo entra no acervo com miniatura
  const coverUrl = imageUrl ?? (source?.platform === "outro" ? source.thumbnailUrl : null);
  const cover = () => (coverUrl ? copyCover(supabase, house.id, coverUrl) : Promise.resolve(null));
  if (text.length < 20 && !video && !photos.length) {
    const r: ExtractResponse = {
      status: "needs_text",
      source,
      photoPath: await cover(),
      message:
        source?.platform === "instagram"
          ? "O Instagram não mostrou a legenda. Copie a legenda do post e cole abaixo."
          : siteBlocked
            ? "Esse site não deixa o app ler a página. Copie a receita e cole abaixo."
            : "Não encontramos o texto da receita no link. Cole a legenda ou a receita abaixo.",
    };
    return NextResponse.json(r);
  }

  // Com a receita já lida do site, a IA só organiza: se demorar, seguimos com os dados do site
  const simple = !!siteRecipe?.ingredients.length && !pastedText && !photos.length;
  const budgetMs = simple ? SITE_AI_MS : Math.max(5_000, started + 105_000 - Date.now());
  let draft: RecipeDraft | null = null;
  const trace: string[] = [];
  try {
    draft = await extractRecipe({ text, title: source?.title, imageUrl, video, photos, budgetMs, simple, trace }).catch((err) => {
      if (err instanceof ExtractionUnavailable || err instanceof ExtractionBusy) throw err;
      // Vídeo do YouTube privado/longo demais ou capa expirada: tenta de novo só com o texto, se houver
      if ((video || imageUrl) && !photos.length && text.length >= 20) return extractRecipe({ text, title: source?.title, budgetMs: Math.max(5_000, started + 105_000 - Date.now()) });
      throw err;
    });
  } catch (err) {
    await dropVideo();
    // Sem a IA, os dados do próprio site já bastam para montar a receita e revisar
    if (siteRecipe?.ingredients.length && !pastedText && !photos.length) {
      if (!(err instanceof ExtractionUnavailable)) console.error("receita montada sem IA", err);
      const r: ExtractResponse = { status: "ok", draft: siteDraft(siteRecipe), source, photoPath: await cover(), foundAt };
      return NextResponse.json(r);
    }
    if (err instanceof ExtractionUnavailable) {
      const r: ExtractResponse = { status: "unavailable", source, photoPath: await cover(), message: "A leitura automática ainda não está ligada. Preencha a receita abaixo; a legenda já está guardada." };
      return NextResponse.json(r);
    }
    console.error("extração de receita falhou", err);
    if (err instanceof ExtractionBusy) {
      return NextResponse.json({ message: "O leitor de receitas do Google está sobrecarregado agora. Tente de novo em alguns minutos ou preencha à mão." }, { status: 503 });
    }
    await supabase.from("recipe_extractions").insert({ household_id: house.id, source_url: url, ok: false });
    return NextResponse.json({ message: "A leitura automática falhou. Tente de novo ou preencha à mão." }, { status: 502 });
  }

  console.info("leitura de receita", trace.join(", "));
  await dropVideo();
  await supabase.from("recipe_extractions").insert({ household_id: house.id, source_url: url, ok: !!draft?.is_recipe });
  // Legenda de rede social que só apresenta o prato: um rascunho sem ingredientes não ajuda ninguém
  const social = !!source && !linkedText && source.platform !== "outro" && !video && !pastedText && !photos.length;
  if (social && !draft?.ingredients.length) {
    const r: ExtractResponse = { status: "not_recipe", source, photoPath: await cover(), message: "A legenda não traz a receita e não a encontramos no site nem no YouTube do autor. Envie o vídeo salvo no celular ou cole a receita abaixo." };
    return NextResponse.json(r);
  }
  if (!draft || !draft.is_recipe) {
    const r: ExtractResponse = { status: "not_recipe", source, photoPath: await cover(), message: photos.length ? "Não achamos uma receita nas imagens. Tire a foto mais de perto, reta e com luz, ou cole o texto." : "O texto não parece ter uma receita. Cole a receita ou preencha à mão." };
    return NextResponse.json(r);
  }

  const photoPath = await cover();
  const r: ExtractResponse = { status: "ok", draft, source, photoPath, foundAt };
  // Qual modelo respondeu e em quanto tempo, para achar lentidão sem depender dos registros do servidor
  return NextResponse.json(r, { headers: { "x-leitura": trace.join(", ") } });
}

function safeImage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    return IMAGE_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Guarda a capa no Storage da casa (os links das redes expiram). */
async function copyCover(supabase: Awaited<ReturnType<typeof createClient>>, householdId: string, imageUrl: string) {
  try {
    // Mesmas proteções do leitor de links: só https público, redirecionamentos checados e no máximo 5 MB
    const img = await safeFetch(imageUrl, { maxBytes: 5 * 1024 * 1024 + 1, timeoutMs: 8000, accept: "image/*" });
    const type = img.type;
    if (!/^image\/(jpeg|png|webp)/.test(type) || img.body.byteLength > 5 * 1024 * 1024) return null;
    const buf = img.body;
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    const path = `${householdId}/receitas/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("anexos").upload(path, buf, { contentType: type.split(";")[0] });
    return error ? null : path;
  } catch {
    return null;
  }
}
