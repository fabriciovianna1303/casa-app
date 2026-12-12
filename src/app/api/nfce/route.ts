import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { accessKeyFrom, isSefazHost, NfceError, nfceUrl, parseNfceHtml } from "@/lib/nfce";

export const maxDuration = 30;

const MAX_BYTES = 2 * 1024 * 1024;

/** Busca a página de consulta da NFC-e na Sefaz (o navegador não consegue por causa do CORS) e devolve os itens. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { url?: string } | null;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ message: "Faça login." }, { status: 401 });

  const url = body?.url ? nfceUrl(body.url) : null;
  if (!url) return NextResponse.json({ message: "Este QR Code não é de uma nota fiscal (NFC-e)." }, { status: 400 });

  try {
    const html = await fetchSefaz(url);
    const nfce = parseNfceHtml(html);
    return NextResponse.json({ ...nfce, accessKey: nfce.accessKey ?? accessKeyFrom(url), url: url.toString() });
  } catch (e) {
    const message = e instanceof NfceError ? e.message : "A Sefaz não respondeu. Tente de novo em alguns minutos.";
    return NextResponse.json({ message }, { status: 502 });
  }
}

async function fetchSefaz(start: URL): Promise<string> {
  let url = start;
  for (let hop = 0; hop < 4; hop++) {
    // Só nos testes automáticos: troca a origem da Sefaz por um servidor falso local.
    const test = process.env.NFCE_TEST_ORIGIN;
    const target = test ? new URL(url.pathname + url.search, test) : url;
    const res = await fetch(target, {
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; HestiaApp/1.0; leitura de cupom fiscal)", Accept: "text/html" },
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400) {
      const next = new URL(res.headers.get("location") ?? "", url);
      if (next.protocol !== "https:" || !isSefazHost(next.hostname)) throw new NfceError("A Sefaz mandou para um endereço inesperado.");
      url = next;
      continue;
    }
    if (!res.ok) throw new NfceError(`A Sefaz respondeu ${res.status}. Tente de novo mais tarde.`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new NfceError("Página da Sefaz grande demais.");
    const charset = res.headers.get("content-type")?.match(/charset=([\w-]+)/i)?.[1]?.toLowerCase() ?? "utf-8";
    return new TextDecoder(charset === "iso-8859-1" || charset === "latin1" ? "windows-1252" : charset).decode(buf);
  }
  throw new NfceError("A Sefaz redirecionou demais.");
}
