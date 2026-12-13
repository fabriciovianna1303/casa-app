import { describe, expect, it } from "vitest";
import { brandAndSize, matchesQuery, pickCheapest, pickSame, searchTerms, wantedPack } from "../pick.ts";
import type { Candidate } from "../types.ts";

const c = (name: string, price: number | null, brand: string | null = null, available = true): Candidate => ({
  externalId: name, name, brand, url: null, imageUrl: null, price, listPrice: price, onSale: false, available, pack: null,
});

const arroz = [
  c("Arroz Branco Tio João Tipo 1 5kg", 32.9, "Tio João"),
  c("Arroz Branco Camil Tipo 1 5kg", 27.9, "Camil"),
  c("Arroz Branco Camil Tipo 1 1kg", 6.49, "Camil"),
  c("Arroz Integral Prato Fino 1kg", 7.99, "Prato Fino"),
  c("Biscoito de Arroz Camil 150g", 4.99, "Camil"),
  c("Arroz Parboilizado Namorado 5kg", 24.5, "Namorado", false),
];

describe("escolha automática pelo menor preço", () => {
  it("o produto precisa ser do item procurado", () => {
    expect(matchesQuery("Leite Integral Italac 1L", "leite")).toBe(true);
    expect(matchesQuery("Leite Condensado Moça 395g", "leite integral")).toBe(false);
    expect(matchesQuery("Doce de Leite Aviação 400g", "leite")).toBe(false);
    expect(matchesQuery("Biscoito de Arroz Camil", "arroz")).toBe(false);
    expect(matchesQuery("Bananas Prata kg", "banana")).toBe(true);
    expect(matchesQuery("Feijão Carioca Kicaldo 1kg", "feijao")).toBe(true);
    expect(matchesQuery("Kit Sabonete Dove 6 un", "sabonete")).toBe(true);
  });

  it("menor preço por kg entre as embalagens do item; indisponível não entra", () => {
    const p = pickCheapest(arroz, { query: "arroz" })!;
    expect(p.candidate.name).toBe("Arroz Branco Camil Tipo 1 5kg");
    expect(p.unit).toBe(5.58);
    expect(brandAndSize(p.candidate.brand, p.pack)).toBe("Camil · 5 kg");
  });

  it("pelo preço da embalagem, o pacote pequeno ganha", () => {
    expect(pickCheapest(arroz, { query: "arroz", by: "pack" })!.candidate.name).toBe("Arroz Branco Camil Tipo 1 1kg");
  });

  it("tamanho pedido na lista e marcas escolhidas limitam a escolha", () => {
    expect(pickCheapest(arroz, { query: "arroz", wanted: wantedPack(1, "kg") })!.candidate.name).toBe("Arroz Branco Camil Tipo 1 1kg");
    // Tio João R$ 6,58/kg ganha de Prato Fino R$ 7,99/kg; Camil fica de fora
    expect(pickCheapest(arroz, { query: "arroz", preferredBrand: "Tio João", acceptedBrands: ["Prato Fino"] })!.candidate.name).toBe("Arroz Branco Tio João Tipo 1 5kg");
    expect(pickCheapest(arroz, { query: "arroz", acceptedBrands: ["Prato Fino"] })!.candidate.name).toBe("Arroz Integral Prato Fino 1kg");
    expect(pickCheapest(arroz, { query: "arroz", preferredBrand: "Tio João", wanted: wantedPack(5, "kg") })!.candidate.name).toBe("Arroz Branco Tio João Tipo 1 5kg");
    expect(pickCheapest(arroz, { query: "arroz", preferredBrand: "Urbano" })).toBeNull();
    expect(pickCheapest(arroz, { query: "azeite" })).toBeNull();
    expect(wantedPack(2, "un")).toBeNull();
    expect(wantedPack(500, "g")).toEqual({ qty: 500, unit: "g" });
  });

  it("sem tamanho conhecido, compara o preço da embalagem", () => {
    const p = pickCheapest([c("Banana Prata", 6.98), c("Banana Nanica", 4.99)], { query: "banana" })!;
    expect(p.candidate.name).toBe("Banana Nanica");
    expect(brandAndSize(null, { qty: 395, unit: "g" })).toBe("395 g");
    expect(brandAndSize("Ypê", { qty: 500, unit: "ml" })).toBe("Ypê · 500 ml");
  });
});

describe("busca com marca e tipo", () => {
  it("junta nome, tipo e marca sem repetir palavras", () => {
    expect(searchTerms("Arroz", "parboilizado")).toBe("Arroz parboilizado");
    expect(searchTerms("Arroz parboilizado", "Parboilizado")).toBe("Arroz parboilizado");
    expect(searchTerms("Lustra-móveis", null)).toBe("Lustra-móveis");
    expect(searchTerms("Lustra-móveis lavanda", "Poliflor")).toBe("Lustra-móveis lavanda Poliflor");
  });
  it("o tipo vira exigência: só entram produtos daquele tipo", () => {
    const lista = [
      c("Arroz Branco Camil Tipo 1 5kg", 27.9, "Camil"),
      c("Arroz Parboilizado Camil 5kg", 29.9, "Camil"),
      c("Arroz Parboilizado Tio João 5kg", 31.5, "Tio João"),
      c("Arroz Integral Camil 1kg", 8.9, "Camil"),
    ];
    const q = searchTerms("Arroz", "parboilizado");
    expect(pickCheapest(lista, { query: q })?.candidate.name).toBe("Arroz Parboilizado Camil 5kg");
    expect(pickCheapest(lista, { query: q, preferredBrand: "Tio João" })?.candidate.name).toBe("Arroz Parboilizado Tio João 5kg");
    expect(pickCheapest(lista, { query: searchTerms("Arroz", "integral"), preferredBrand: "Tio João" })).toBeNull();
  });
});

describe("comparativo: o mesmo produto hoje", () => {
  it("mesma marca e mesmo tamanho; o mais barato entre os iguais", () => {
    const r = pickSame([...arroz, c("Arroz Branco Camil Tipo 1 Pacote 5 kg Leve Mais", 26.5, "Camil")], { product: "Arroz", brand: "Camil", pack: { qty: 5000, unit: "g" } });
    expect(r?.candidate.price).toBe(26.5);
    expect(r?.pack).toEqual({ qty: 5000, unit: "g" });
  });
  it("não troca de marca nem de tamanho", () => {
    expect(pickSame(arroz, { product: "Arroz", brand: "Urbano", pack: { qty: 5000, unit: "g" } })).toBeNull();
    expect(pickSame(arroz, { product: "Arroz", brand: "Prato Fino", pack: { qty: 5000, unit: "g" } })).toBeNull();
    expect(pickSame(arroz, { product: "Arroz", brand: "Namorado", pack: { qty: 5000, unit: "g" } })).toBeNull(); // esgotado
  });
  it("sem marca no cupom: qualquer marca do mesmo tamanho", () => {
    expect(pickSame(arroz, { product: "Arroz", pack: { qty: 1000, unit: "g" } })?.candidate.price).toBe(6.49);
  });
  it("a granel compara com o kg", () => {
    const frutas = [c("Banana Prata kg", 6.49), c("Banana Prata Bandeja 600g", 4.99), c("Doce de Banana 500g", 9.9)];
    expect(pickSame(frutas, { product: "Banana prata", byWeight: true })?.candidate.price).toBe(6.49);
  });
});
