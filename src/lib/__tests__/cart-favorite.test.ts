import { describe, expect, it } from "vitest";
import { confiancaListUrl, encodeList, FAVORITE_SOURCE, favoriteHref, favoriteListUrl, tausteListUrl } from "../cart-favorite";

type Call = { url: string; body: string; headers?: Record<string, string> };

/** Roda o favorito como se estivesse no site, com fetch e alert falsos. */
async function run(href: string, opts: { loggedIn?: boolean; formKey?: string | null; cookie?: string; status?: number } = {}) {
  const u = new URL(href);
  const calls: Call[] = [];
  const alerts: string[] = [];
  const location = { hostname: u.hostname, hash: u.hash, pathname: u.pathname, search: u.search, href };
  const document = {
    querySelector: () => (opts.formKey === null ? null : { value: opts.formKey ?? "FK123" }),
    cookie: opts.cookie ?? "",
  };
  const fetch = async (url: string, init: { body: URLSearchParams | string; headers?: Record<string, string> }) => {
    calls.push({ url, body: init.body.toString(), headers: init.headers });
    const status = opts.status ?? 200;
    return { ok: status < 300, status, url: opts.loggedIn === false ? "https://tauste.com.br/sorocaba1/customer/account/login/" : "https://tauste.com.br/x" };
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
  it("no Confiança logado: manda a lista inteira numa chamada, com o token e a unidade, e abre o carrinho", async () => {
    const r = await run("https://www.confianca.com.br/sorocaba/#hestia=1523716x2,871680x1", { cookie: "x=1; access_token=abc%2Edef" });
    expect(r.calls.length).toBe(1);
    expect(r.calls[0].url).toBe("/ccstore/v1/orders/current/items/add");
    expect(JSON.parse(r.calls[0].body)).toEqual({ items: [{ productId: "1523716", catRefId: "1523716", quantity: 2 }, { productId: "871680", catRefId: "871680", quantity: 1 }] });
    expect(r.calls[0].headers).toMatchObject({ Authorization: "Bearer abc.def", "x-ccsite": "ConfiancaSorocaba" });
    expect(r.alerts[0]).toMatch(/2 de 2 produtos/);
    expect(r.location.href).toBe("/sorocaba/carrinho");
  });
  it("no Confiança sem login: pede para entrar sem chamar o site", async () => {
    const r = await run("https://www.confianca.com.br/sorocaba/#hestia=1x1");
    expect(r.calls.length).toBe(0);
    expect(r.alerts[0]).toMatch(/entre na sua conta do Confiança/);
    const expirou = await run("https://www.confianca.com.br/sorocaba/#hestia=1x1", { cookie: "access_token=velho", status: 401 });
    expect(expirou.alerts[0]).toMatch(/entre na sua conta do Confiança/);
  });
  it("endereços do Confiança por unidade", () => {
    expect(confiancaListUrl("ConfiancaJau", [{ externalId: "1", quantity: 3 }])).toBe("https://www.confianca.com.br/jau/#hestia=1x3");
    expect(confiancaListUrl("desconhecida", [{ externalId: "1", quantity: 1 }])).toBe("https://www.confianca.com.br/sorocaba/#hestia=1x1");
    expect(favoriteListUrl("confianca", "200001", [{ externalId: "9", quantity: 1 }])).toBe("https://www.confianca.com.br/sorocaba183/#hestia=9x1");
    expect(favoriteListUrl("paodeacucar", "461", [{ externalId: "9", quantity: 1 }])).toBeNull();
  });
});
