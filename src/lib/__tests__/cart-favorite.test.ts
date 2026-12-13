import { describe, expect, it } from "vitest";
import { encodeList, FAVORITE_SOURCE, favoriteHref, tausteListUrl } from "../cart-favorite";

type Call = { url: string; body: string };

/** Roda o favorito como se estivesse no site, com fetch e alert falsos. */
async function run(href: string, opts: { loggedIn?: boolean; formKey?: string | null } = {}) {
  const u = new URL(href);
  const calls: Call[] = [];
  const alerts: string[] = [];
  const location = { hostname: u.hostname, hash: u.hash, pathname: u.pathname, search: u.search, href };
  const document = {
    querySelector: () => (opts.formKey === null ? null : { value: opts.formKey ?? "FK123" }),
    cookie: "",
  };
  const fetch = async (url: string, init: { body: URLSearchParams }) => {
    calls.push({ url, body: init.body.toString() });
    return { ok: true, url: opts.loggedIn === false ? "https://tauste.com.br/sorocaba1/customer/account/login/" : "https://tauste.com.br/x" };
  };
  const history = { replaceState: () => {} };
  const fn = new Function("location", "document", "fetch", "alert", "history", "URLSearchParams", `return ${FAVORITE_SOURCE.trim().replace(/;$/, "")}`);
  await fn(location, document, fetch, (m: string) => alerts.push(m), history, URLSearchParams);
  return { calls, alerts, location };
}

describe("favorito do Hestia", () => {
  it("monta a lista no endereço só com códigos e quantidades válidos", () => {
    expect(encodeList([{ externalId: "10169", quantity: 2 }, { externalId: "abc", quantity: 1 }, { externalId: "10250", quantity: 400 }])).toBe("10169x2,10250x99");
    expect(tausteListUrl("sorocaba2", [{ externalId: "1", quantity: 1 }])).toBe("https://tauste.com.br/sorocaba2/#hestia=1x1");
    expect(tausteListUrl("../evil", [{ externalId: "1", quantity: 1 }])).toBe("https://tauste.com.br/sorocaba1/#hestia=1x1");
    expect(tausteListUrl("sorocaba1", [])).toBeNull();
    expect(favoriteHref().startsWith("javascript:")).toBe(true);
  });
  it("no Tauste logado: adiciona cada produto e abre o carrinho", async () => {
    const r = await run("https://tauste.com.br/sorocaba1/#hestia=10169x2,10250x1");
    expect(r.calls.map((c) => c.url)).toEqual(["/sorocaba1/checkout/cart/add/product/10169/", "/sorocaba1/checkout/cart/add/product/10250/"]);
    expect(r.calls[0].body).toBe("product=10169&qty=2&form_key=FK123");
    expect(r.alerts[0]).toMatch(/2 de 2 produtos/);
    expect(r.location.href).toBe("/sorocaba1/checkout/cart/");
  });
  it("sem login, pede para entrar e para", async () => {
    const r = await run("https://tauste.com.br/sorocaba1/#hestia=10169x2,10250x1", { loggedIn: false });
    expect(r.calls.length).toBe(1);
    expect(r.alerts[0]).toMatch(/entre na sua conta/);
  });
  it("sem lista, em outro site ou sem código da página: só avisa", async () => {
    expect((await run("https://tauste.com.br/sorocaba1/")).alerts[0]).toMatch(/Abrir no site/);
    expect((await run("https://example.com/#hestia=1x1")).alerts[0]).toMatch(/ainda não tem/);
    const r = await run("https://tauste.com.br/sorocaba1/#hestia=1x1", { formKey: null });
    expect(r.calls.length).toBe(0);
    expect(r.alerts[0]).toMatch(/código de segurança/);
  });
});
