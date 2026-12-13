import { describe, expect, it } from "vitest";
import type { FetchLike } from "../types.ts";
import { detectVtex, storeSite } from "../detect.ts";

const ok = (body: unknown, status = 200) => ({ ok: status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });

describe("adicionar supermercado pelo link", () => {
  it("aceita só sites públicos em https", () => {
    expect(storeSite("https://www.savegnago.com.br/arroz/p")).toEqual({ host: "www.savegnago.com.br", origin: "https://www.savegnago.com.br", id: "savegnago", name: "Savegnago" });
    expect(storeSite("supermuffato.com.br")?.id).toBe("supermuffato");
    for (const bad of ["http://127.0.0.1/", "https://localhost/", "https://192.168.0.1", "https://x.internal", "https://a:b@loja.com.br", "https://loja.com.br:8443", "nada"]) expect(storeSite(bad), bad).toBeNull();
  });
  it("reconhece VTEX, a entrega no CEP e onde fica o carrinho", async () => {
    const site = storeSite("https://www.atacadao.com.br")!;
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("/regions")) return ok([{ id: "v2.X", sellers: [{ id: "loja1" }] }]);
      if (url.includes("intelligent-search") && url.includes("regionId=v2.X")) return ok({ products: [{ items: [{ sellers: [{ commertialOffer: { AvailableQuantity: 5 } }] }] }] });
      if (url.includes("intelligent-search")) return ok({ products: [] });
      if (url.startsWith("https://secure.atacadao.com.br/")) return ok({ items: [] });
      return ok("", 404);
    };
    expect(await detectVtex(site, "18035000", fetchFn)).toEqual({ vtex: true, delivers: true, checkout: "https://secure.atacadao.com.br" });
  });
  it("VTEX que não entrega no CEP e carrinho no próprio site", async () => {
    const site = storeSite("https://www.supermuffato.com.br")!;
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("/regions")) return ok([{ id: "v2.Y", sellers: [] }]);
      if (url.includes("intelligent-search")) return ok({ products: [{}] });
      throw new Error("sem secure");
    };
    expect(await detectVtex(site, "18035000", fetchFn)).toEqual({ vtex: true, delivers: false, checkout: "https://www.supermuffato.com.br" });
  });
  it("região sem estoque conta como não entrega", async () => {
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("/regions")) return ok([{ id: "v2.Z", sellers: [{ id: "x" }] }]);
      if (url.includes("intelligent-search")) return ok({ products: [{ items: [{ sellers: [{ commertialOffer: { AvailableQuantity: 0 } }] }] }] });
      return ok("", 404);
    };
    expect(await detectVtex(storeSite("https://www.savegnago.com.br")!, "18035000", fetchFn)).toMatchObject({ vtex: true, delivers: false });
  });
  it("site que não é VTEX vira pedido", async () => {
    const fetchFn: FetchLike = async () => ok("<html>", 404);
    expect(await detectVtex(storeSite("https://www.tauste.com.br")!, "18035000", fetchFn)).toEqual({ vtex: false });
  });
});
