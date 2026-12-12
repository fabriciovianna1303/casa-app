import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Endereços que o servidor nunca acessa por conta de um link colado (rede interna, nuvem, loopback). */
function privateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const m = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? privateIp(m[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export class SafeFetchError extends Error {}

/** GET só em https, porta padrão, para hosts públicos; segue até 3 redirecionamentos checando cada um. */
export async function safeFetch(raw: string, opts: { maxBytes: number; timeoutMs: number; accept: string }): Promise<{ url: string; type: string; body: Buffer }> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(url);
    // Só nos testes automáticos: lojas falsas "*.teste" respondem de um servidor local
    const test = process.env.LINK_TEST_ORIGIN;
    if (test && u.hostname.endsWith(".teste")) {
      const res = await fetch(new URL(u.pathname + u.search, test), { signal: AbortSignal.timeout(opts.timeoutMs) });
      if (!res.ok) throw new SafeFetchError(`A loja respondeu ${res.status}.`);
      return { url: u.toString(), type: res.headers.get("content-type") ?? "", body: Buffer.from(await res.arrayBuffer()) };
    }
    if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) throw new SafeFetchError("Use um link https de loja.");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new SafeFetchError("Não encontramos esse site.");
    if (addrs.some((a) => privateIp(a.address))) throw new SafeFetchError("Esse endereço não pode ser lido.");
    const res = await fetch(u, {
      redirect: "manual",
      signal: AbortSignal.timeout(opts.timeoutMs),
      headers: {
        accept: opts.accept,
        "accept-language": "pt-BR,pt;q=0.9",
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36",
      },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, u).toString();
      continue;
    }
    if (!res.ok) throw new SafeFetchError(`A loja respondeu ${res.status}.`);
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > opts.maxBytes) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    return { url: u.toString(), type: res.headers.get("content-type") ?? "", body: Buffer.concat(chunks) };
  }
  throw new SafeFetchError("Redirecionamentos demais.");
}
