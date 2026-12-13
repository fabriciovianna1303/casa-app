import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isBlockedIp } from "./blocked-ip";

export class SafeFetchError extends Error {
  /** Último endereço tentado (ex.: o destino de um link curto que respondeu 403), para tirar o nome do link */
  url?: string;
  constructor(message: string, url?: string) {
    super(message);
    this.url = url;
  }
}

export type SafeFetchResult = {
  /** Endereço da última página (depois dos redirecionamentos) */
  url: string;
  type: string;
  body: Buffer;
  /** O corpo passou de maxBytes e foi cortado: foto cortada não pode ser guardada */
  truncated: boolean;
};

/**
 * GET só em https, porta padrão, para hosts públicos; segue até 3 redirecionamentos checando cada um.
 * timeoutMs vale para o pedido inteiro (redirecionamentos + corpo), não para cada salto.
 */
export async function safeFetch(raw: string, opts: { maxBytes: number; timeoutMs: number; accept: string }): Promise<SafeFetchResult> {
  const signal = AbortSignal.timeout(opts.timeoutMs);
  try {
    return await follow(raw, opts, signal);
  } catch (e) {
    if (e instanceof SafeFetchError) throw e;
    // Antes o erro de rede/tempo vazava sem tradução e a rota dizia só "A loja não respondeu."
    throw new SafeFetchError(signal.aborted ? "A loja demorou demais para responder." : "A loja não respondeu.");
  }
}

async function follow(raw: string, opts: { maxBytes: number; accept: string }, signal: AbortSignal): Promise<SafeFetchResult> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(url);
    // Só nos testes automáticos: lojas falsas "*.teste" respondem de um servidor local
    const test = process.env.LINK_TEST_ORIGIN;
    if (test && u.hostname.endsWith(".teste")) {
      const res = await fetch(new URL(u.pathname + u.search, test), { signal });
      if (!res.ok) throw new SafeFetchError(`A loja respondeu ${res.status}.`);
      return { url: u.toString(), type: res.headers.get("content-type") ?? "", body: Buffer.from(await res.arrayBuffer()), truncated: false };
    }
    if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) throw new SafeFetchError("Use um link https de loja.");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new SafeFetchError("Não encontramos esse site.");
    if (addrs.some((a) => isBlockedIp(a.address))) throw new SafeFetchError("Esse endereço não pode ser lido.");
    const res = await fetch(u, {
      redirect: "manual",
      signal,
      headers: {
        accept: opts.accept,
        "accept-language": "pt-BR,pt;q=0.9",
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36",
      },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel().catch(() => {});
      const next = new URL(res.headers.get("location")!, u);
      // Loja antiga que redireciona para http no mesmo site: sobe para https
      if (next.protocol === "http:" && next.hostname === u.hostname) next.protocol = "https:";
      url = next.toString();
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new SafeFetchError(`A loja respondeu ${res.status}.`, u.toString());
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    let truncated = false;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > opts.maxBytes) {
        truncated = true;
        // Guarda até o limite: o JSON-LD costuma estar no começo da página
        chunks.push(value.subarray(0, value.byteLength - (size - opts.maxBytes)));
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    return { url: u.toString(), type: res.headers.get("content-type") ?? "", body: Buffer.concat(chunks), truncated };
  }
  throw new SafeFetchError("Redirecionamentos demais.");
}
