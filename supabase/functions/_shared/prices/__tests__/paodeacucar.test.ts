import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FetchLike } from "../types.ts";
import { paoAdapter, parsePaoSearch, termsFromUrl } from "../paodeacucar.ts";

const fx = (f: string) => readFileSync(join(__dirname, "fixtures", f), "utf8");
const ok = (body: string) => ({ ok: true, status: 200, text: async () => body });

describe("Pão de Açúcar", () => {
  it("lê a busca: nome, marca, preço, estoque, foto e link", () => {
    const r = parsePaoSearch(JSON.parse(fx("pao-de-acucar-busca.json")));
    expect(r[0]).toMatchObject({
      externalId: "168465",
      name: "Arroz Parboilizado Tipo 1 TIO JOÃO Pacote 1kg",
      brand: "Tio João",
      price: 8.29,
      available: true,
      url: "https://www.paodeacucar.com/produto/168465/arroz-parboilizado-tipo-1-tio-joao-pacote-1kg",
      imageUrl: "https://static.paodeacucar.com/img/uploads/1/461/33063461.png",
      pack: { qty: 1000, unit: "g" },
    });
    expect(r[3]).toMatchObject({ available: false, price: null });
  });
  it("busca por POST com a loja escolhida (ou a 461)", async () => {
    let sent: { method?: string; body?: string } | undefined;
    const fetchFn: FetchLike = async (_url, init) => {
      sent = init;
      return ok(fx("pao-de-acucar-busca.json"));
    };
    await paoAdapter().search("arroz parboilizado", "461", fetchFn);
    expect(sent?.method).toBe("POST");
    expect(JSON.parse(sent!.body!)).toMatchObject({ terms: "arroz parboilizado", storeId: 461, department: "ecom" });
    await paoAdapter().search("arroz", "qualquer", fetchFn);
    expect(JSON.parse(sent!.body!).storeId).toBe(461);
  });
  it("preço de produto ligado: busca pelo nome do link e acha o mesmo código", async () => {
    expect(termsFromUrl("https://www.paodeacucar.com/produto/168465/arroz-parboilizado-tipo-1-tio-joao-pacote-1kg")).toBe("arroz parboilizado tipo 1 tio joao pacote 1kg");
    const fetchFn: FetchLike = async () => ok(fx("pao-de-acucar-busca.json"));
    const r = await paoAdapter().getPrice({ externalId: "168465", url: "https://www.paodeacucar.com/produto/168465/arroz-parboilizado-tipo-1-tio-joao-pacote-1kg", location: "461" }, fetchFn);
    expect(r).toEqual({ price: 8.29, listPrice: 8.29, onSale: false, available: true });
    await expect(paoAdapter().getPrice({ externalId: "1", url: "https://www.paodeacucar.com/produto/1/x-y-z", location: "461" }, fetchFn)).rejects.toThrow(/não encontrado/);
  });
});
