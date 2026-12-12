import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { extractUrl } from "@/lib/recipes/sources";
import { cleanProductUrl, parseProductPage, productFromUrl, type ProductPage } from "@/lib/product-page";
import { safeFetch, SafeFetchError } from "@/lib/safe-fetch";
import { splitProductName } from "@/lib/product-name";

export const maxDuration = 30;

export type ReadLinkResponse = { url: string; product: ProductPage; photoPath: string | null; readAt: string | null; message?: string };

/** Lê o link de um produto (qualquer loja) para preencher o item da casa: nome, preço, foto e loja. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { householdId?: string; url?: string } | null;
  if (!body?.householdId || !body.url) return NextResponse.json({ message: "Pedido inválido." }, { status: 400 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ message: "Faça login." }, { status: 401 });
  const { data: house } = await supabase.from("households").select("id").eq("id", body.householdId).maybeSingle();
  if (!house) return NextResponse.json({ message: "Sem acesso a esta casa." }, { status: 403 });

  const raw = extractUrl(body.url) ?? (/^[\w.-]+\.[a-z]{2,}\//i.test(body.url.trim()) ? `https://${body.url.trim()}` : null);
  if (!raw) return NextResponse.json({ message: "Cole o link da página do produto." }, { status: 400 });

  const link = cleanProductUrl(raw);
  let page;
  try {
    page = await safeFetch(link, { maxBytes: 3 * 1024 * 1024, timeoutMs: 10_000, accept: "text/html,application/xhtml+xml" });
  } catch (e) {
    if (e instanceof SafeFetchError && /respondeu (401|403|429|503)/.test(e.message)) {
      // A loja não deixa programas lerem a página (comum em Magazine Luiza, Amazon…): o nome sai do próprio link
      // O nome sai do link original, que costuma trazer o nome do produto (o link limpo da Amazon não traz)
      const fromRaw = productFromUrl(raw);
      const product = short(fromRaw.name ? fromRaw : productFromUrl(link), link);
      const r: ReadLinkResponse = {
        url: link,
        product,
        photoPath: null,
        readAt: null,
        message: `${product.store ?? "Essa loja"} não deixa o app ler a página. ${product.name ? "O nome veio do link; " : ""}digite o preço e, se quiser, a foto.`,
      };
      return NextResponse.json(r);
    }
    const msg = e instanceof SafeFetchError ? e.message : "A loja não respondeu.";
    return NextResponse.json({ message: `${msg} Preencha nome e preço à mão; o link fica guardado.` }, { status: 502 });
  }
  if (!/html/i.test(page.type)) return NextResponse.json({ message: "O link não é uma página de produto." }, { status: 422 });
  const product = short(parseProductPage(page.body.toString("utf8"), page.url), page.url);

  let photoPath: string | null = null;
  if (product.imageUrl) {
    try {
      const img = await safeFetch(product.imageUrl, { maxBytes: 5 * 1024 * 1024, timeoutMs: 8000, accept: "image/*" });
      const type = img.type.split(";")[0].trim();
      if (/^image\/(jpeg|png|webp)$/.test(type) && img.body.byteLength < 5 * 1024 * 1024) {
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
    url: page.url,
    product,
    photoPath,
    readAt: new Date().toISOString(),
    message: !product.name && !product.price ? "A página não mostrou nome nem preço. Preencha à mão." : !product.price ? "A página não mostrou o preço. Preencha à mão." : undefined,
  };
  return NextResponse.json(r);
}

/** Nome da loja vira marca + modelo curto (o app mostra a marca em cima e o modelo embaixo). */
function short(p: ProductPage, url: string): ProductPage {
  let host: string | null = null;
  try {
    host = new URL(url).hostname;
  } catch {}
  const { brand, model } = splitProductName(p.name, p.brand, host);
  return { ...p, name: model, brand };
}
