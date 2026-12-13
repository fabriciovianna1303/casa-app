import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { extractUrl } from "@/lib/recipes/sources";
import { cleanProductUrl, looksBlocked, parseProductPage, type ProductPage } from "@/lib/product-page";
import { safeFetch, SafeFetchError } from "@/lib/safe-fetch";
import { sniffImage } from "@/lib/image-type";
import { blockedMessage, decodeHtml, fetchErrorMessage, productFromLinks, readMessage, redirectedAway, shortName } from "@/lib/read-link";

export const maxDuration = 30;
/** Tempo total da leitura (página + foto), abaixo do maxDuration para a resposta sair sempre em JSON */
const BUDGET_MS = 22_000;

export type ReadLinkResponse = { url: string; product: ProductPage; photoPath: string | null; readAt: string | null; message?: string };

/** Lê o link de um produto (qualquer loja) para preencher o item da casa: nome, preço, foto e loja. */
export async function POST(request: Request) {
  const started = Date.now();
  const left = () => BUDGET_MS - (Date.now() - started);
  const body = (await request.json().catch(() => null)) as { householdId?: string; url?: string } | null;
  if (!body?.householdId || !body.url) return NextResponse.json({ message: "Pedido inválido." }, { status: 400 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ message: "Faça login." }, { status: 401 });
  const { data: house } = await supabase.from("households").select("id").eq("id", body.householdId).maybeSingle();
  if (!house) return NextResponse.json({ message: "Sem acesso a esta casa." }, { status: 403 });

  // "Olha isso: https://…", "www.loja.com.br/…" ou só "loja.com.br/…"
  const text = body.url.trim();
  const bare = text.match(/(?:^|\s)((?:www\.)?[\w-]+(?:\.[\w-]+)+\/\S*)/i)?.[1];
  const raw = extractUrl(text) ?? (bare ? `https://${bare}` : null);
  if (!raw) return NextResponse.json({ message: "Cole o link da página do produto." }, { status: 400 });

  const link = cleanProductUrl(raw);
  const blocked = (lastUrl?: string) => {
    // A loja não deixa programas lerem a página (comum em Magazine Luiza, Amazon…): o nome sai do link
    // (do colado, que costuma trazer o nome; do limpo; ou do destino de um link curto como amzn.to)
    const product = shortName(productFromLinks(raw, link, lastUrl), link);
    const r: ReadLinkResponse = { url: link, product, photoPath: null, readAt: null, message: blockedMessage(product) };
    return NextResponse.json(r);
  };

  let page;
  try {
    page = await safeFetch(link, { maxBytes: 3 * 1024 * 1024, timeoutMs: 12_000, accept: "text/html,application/xhtml+xml" });
  } catch (e) {
    if (e instanceof SafeFetchError && /respondeu (401|403|429|503)/.test(e.message)) return blocked(e.url);
    const msg = e instanceof SafeFetchError ? e.message : "A loja não respondeu.";
    return NextResponse.json({ message: fetchErrorMessage(msg) }, { status: 502 });
  }
  if (!/html/i.test(page.type)) return NextResponse.json({ message: "O link não é uma página de produto." }, { status: 422 });
  const html = decodeHtml(page.body, page.type);
  // Captcha/verificação/login que chegam com status 200: tratar como loja que bloqueia
  if (looksBlocked(html, page.url)) return blocked(page.url);

  // Guarda o endereço final limpo (amzn.to → amazon.com.br/dp/…, sem tag de afiliado nem utm)
  const finalUrl = cleanProductUrl(page.url);
  const parsed = parseProductPage(html, page.url);
  // Página vazia, sem título nem dados (Shopee monta tudo no navegador): na prática a loja não deixa ler
  if (!parsed.name) return blocked(page.url);
  const product = shortName(parsed, page.url);

  let photoPath: string | null = null;
  // Foto só de página de produto (não guarda capa de vídeo nem banner de categoria) e se ainda houver tempo
  if (product.imageUrl && (product.isProduct || product.price != null) && left() > 1500) {
    try {
      const img = await safeFetch(product.imageUrl, { maxBytes: 5 * 1024 * 1024, timeoutMs: Math.min(8000, left()), accept: "image/*" });
      const declared = img.type.split(";")[0].trim().toLowerCase();
      // CDN que responde application/octet-stream (Tok&Stok): o tipo sai dos primeiros bytes
      const type = /^image\/(jpeg|png|webp)$/.test(declared) ? declared : sniffImage(img.body);
      if (type && !img.truncated) {
        const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
        const path = `${house.id}/casa/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from("anexos").upload(path, img.body, { contentType: type });
        if (!error) photoPath = path;
      }
    } catch {
      // sem foto: segue com o resto
    }
  }
  const r: ReadLinkResponse = {
    url: finalUrl,
    product,
    photoPath,
    readAt: new Date().toISOString(),
    message: readMessage(product, { redirectedAway: redirectedAway(link, page.url) }),
  };
  return NextResponse.json(r);
}
