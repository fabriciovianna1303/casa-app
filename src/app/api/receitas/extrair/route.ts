import { NextResponse } from "next/server";
import { safeFetch } from "@/lib/safe-fetch";
import { createClient } from "@/lib/supabase/server";
import { detectPlatform, extractUrl, fetchSource, type SourceInfo } from "@/lib/recipes/sources";
import { ExtractionBusy, ExtractionUnavailable, extractRecipe, type RecipeDraft } from "@/lib/recipes/extract";

export const maxDuration = 60;

/** Extrações automáticas por casa a cada 24 h (controle de custo da IA). */
const DAILY_LIMIT = 30;
/** Só buscamos páginas e imagens destes sites (evita usar o servidor para acessar qualquer endereço). */
const IMAGE_HOSTS = ["cdninstagram.com", "fbcdn.net", "tiktokcdn.com", "tiktokcdn-us.com", "ibyteimg.com", "ytimg.com", "ggpht.com"];

export type ExtractResponse =
  | { status: "ok"; draft: RecipeDraft; source: SourceInfo | null; photoPath: string | null }
  | { status: "needs_text" | "not_recipe" | "unavailable"; source: SourceInfo | null; message: string; photoPath: string | null };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { householdId?: string; url?: string; text?: string } | null;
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
    .gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT) {
    return NextResponse.json({ message: `Limite de ${DAILY_LIMIT} receitas automáticas por dia atingido. Você ainda pode digitar a receita.` }, { status: 429 });
  }

  const url = body.url ? extractUrl(body.url) : null;
  if (body.url && !url) return NextResponse.json({ message: "Link inválido." }, { status: 400 });
  const pastedText = body.text?.trim() || "";

  let source: SourceInfo | null = null;
  if (url) {
    source = detectPlatform(url) === "outro"
      ? { url, platform: "outro", title: null, caption: null, author: null, thumbnailUrl: null }
      : await fetchSource(url);
  }

  const text = pastedText || source?.caption?.trim() || "";
  const imageUrl = safeImage(source?.thumbnailUrl);
  // Capa guardada mesmo sem legenda: o vídeo entra no acervo com miniatura
  const cover = () => (imageUrl ? copyCover(supabase, house.id, imageUrl) : Promise.resolve(null));
  if (text.length < 20) {
    const r: ExtractResponse = {
      status: "needs_text",
      source,
      photoPath: await cover(),
      message:
        source?.platform === "instagram"
          ? "O Instagram não mostrou a legenda. Copie a legenda do post e cole abaixo."
          : "Não encontramos o texto da receita no link. Cole a legenda ou a receita abaixo.",
    };
    return NextResponse.json(r);
  }

  let draft: RecipeDraft | null = null;
  try {
    draft = await extractRecipe({ text, title: source?.title, imageUrl }).catch((err) => {
      // A capa pode ter expirado: tenta de novo só com o texto
      if (imageUrl && !(err instanceof ExtractionUnavailable) && !(err instanceof ExtractionBusy)) return extractRecipe({ text, title: source?.title });
      throw err;
    });
  } catch (err) {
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

  await supabase.from("recipe_extractions").insert({ household_id: house.id, source_url: url, ok: !!draft?.is_recipe });
  if (!draft || !draft.is_recipe) {
    const r: ExtractResponse = { status: "not_recipe", source, photoPath: await cover(), message: "O texto não parece ter uma receita. Cole a receita ou preencha à mão." };
    return NextResponse.json(r);
  }

  const photoPath = await cover();
  const r: ExtractResponse = { status: "ok", draft, source, photoPath };
  return NextResponse.json(r);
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
