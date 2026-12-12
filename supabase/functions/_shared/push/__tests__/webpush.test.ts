import { describe, expect, it } from "vitest";
import { allowedEndpoint, b64url, decryptPayload, encryptPayload, generateVapidKeys, unb64url, vapidAuthorization } from "../webpush.ts";

const te = new TextEncoder();

async function pairFrom(pubB64: string, privB64: string, alg: "ECDH" | "ECDSA") {
  const pub = unb64url(pubB64);
  const jwk = { kty: "EC", crv: "P-256", x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), ext: true };
  const usages: KeyUsage[] = alg === "ECDH" ? ["deriveBits"] : ["sign"];
  return {
    publicKey: await crypto.subtle.importKey("jwk", jwk, { name: alg, namedCurve: "P-256" }, true, alg === "ECDH" ? [] : ["verify"]),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: privB64 }, { name: alg, namedCurve: "P-256" }, true, usages),
  } as CryptoKeyPair;
}

describe("Web Push", () => {
  it("bate com o exemplo da RFC 8291", async () => {
    const as = await pairFrom(
      "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
      "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
      "ECDH",
    );
    const body = await encryptPayload(
      { endpoint: "https://x", p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
      te.encode("When I grow up, I want to be a watermelon"),
      { salt: unb64url("DGv6ra1nlYgDCS1FRnbzlw"), serverKeys: as },
    );
    expect(b64url(body)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("criptografa e o aparelho decifra", async () => {
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const p256dh = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey)));
    const msg = JSON.stringify({ title: "Arroz: caiu 8%", body: "R$ 20,49 no Tauste" });
    const body = await encryptPayload({ endpoint: "https://x", p256dh, auth: b64url(auth) }, te.encode(msg));
    expect(new TextDecoder().decode(await decryptPayload(body, ua, auth))).toBe(msg);
  });

  it("assina o VAPID com ES256 válido", async () => {
    const keys = await generateVapidKeys();
    const h = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", keys, "https://casa.example", 1_800_000_000_000);
    const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
    expect(m[4]).toBe(keys.publicKey);
    const claims = JSON.parse(new TextDecoder().decode(unb64url(m[2])));
    expect(claims).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://casa.example", exp: 1_800_000_000 + 43200 });
    const pub = await crypto.subtle.importKey("raw", unb64url(keys.publicKey) as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, unb64url(m[3]) as BufferSource, te.encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });

  it("só aceita serviços de push conhecidos", () => {
    expect(allowedEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(allowedEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(allowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(allowedEndpoint("https://evil.com/push.apple.com")).toBe(false);
    expect(allowedEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(allowedEndpoint("http://172.18.0.1:4030/p", ["http://172.18.0.1:4030"])).toBe(true);
  });
});
