/**
 * Serviço de push falso para testes: recebe as mensagens, confere o VAPID e decifra como o celular faria.
 * Uso: const push = await startMockPush(4030); const dev = await push.device("ana"); ... push.received
 */
import { createServer } from "node:http";
import { b64url, decryptPayload, unb64url } from "../../supabase/functions/_shared/push/webpush.ts";

export async function startMockPush(port = 4030, host = "172.18.0.1") {
  const devices = new Map();
  const received = [];
  const state = { status: 201 };
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const name = req.url.split("/").pop();
      const dev = devices.get(name);
      if (!dev || state.status === 410) {
        res.writeHead(dev ? 410 : 404).end();
        return;
      }
      try {
        const auth = String(req.headers.authorization ?? "");
        const m = auth.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
        if (!m) throw new Error("sem VAPID");
        const pub = await crypto.subtle.importKey("raw", unb64url(m[4]), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
        const okSig = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, unb64url(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
        if (!okSig) throw new Error("assinatura VAPID inválida");
        if (req.headers["content-encoding"] !== "aes128gcm") throw new Error("sem aes128gcm");
        const plain = await decryptPayload(new Uint8Array(Buffer.concat(chunks)), dev.keys, dev.auth);
        received.push({ device: name, ...JSON.parse(new TextDecoder().decode(plain)) });
        res.writeHead(state.status).end();
      } catch (e) {
        received.push({ device: name, error: e.message });
        res.writeHead(400).end();
      }
    });
  });
  await new Promise((r) => server.listen(port, "0.0.0.0", r));
  return {
    received,
    state,
    origin: `http://${host}:${port}`,
    async device(name) {
      const keys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const auth = crypto.getRandomValues(new Uint8Array(16));
      devices.set(name, { keys, auth });
      return {
        endpoint: `http://${host}:${port}/push/${name}`,
        p256dh: b64url(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey))),
        auth: b64url(auth),
      };
    },
    close: () => new Promise((r) => server.close(r)),
  };
}
