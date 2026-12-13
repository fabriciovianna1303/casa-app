import { describe, expect, it } from "vitest";
import { describeReceiptItem, findBrand, packToListQty, parseSize, tidyBrand, validGtin } from "../nfce-product";

describe("item do cupom → produto, marca, tipo e tamanho", () => {
  it("arroz com marca, tipo e peso", () => {
    expect(describeReceiptItem("ARROZ TIO JOÃO T1 5KG", { code: "7893500020110" })).toEqual({
      product: "Arroz",
      brand: "Tio João",
      variety: "tipo 1",
      pack: { qty: 5000, unit: "g" },
      ean: "7893500020110",
      fee: false,
    });
  });

  it("detergente com tipo depois da marca", () => {
    const d = describeReceiptItem("DETERG YPE NEUTRO 500ML");
    expect(d.product).toBe("Detergente");
    expect(d.brand).toBe("Ypê");
    expect(d.variety).toBe("neutro");
    expect(d.pack).toEqual({ qty: 500, unit: "ml" });
  });

  it("produto ligado à lista: o nome é o da lista e o resto vira tipo", () => {
    const d = describeReceiptItem("LEITE UHT INTEGRAL PIRACANJUBA 1L", { listName: "Leite" });
    expect(d).toMatchObject({ product: "Leite", brand: "Piracanjuba", variety: "UHT integral", pack: { qty: 1000, unit: "ml" } });
  });

  it("a granel (KG) fica sem tamanho de embalagem", () => {
    const d = describeReceiptItem("BANANA PRATA KG", { unit: "KG", code: "2001" });
    expect(d).toMatchObject({ product: "Banana prata", brand: null, pack: null, ean: null });
  });

  it("marcas da casa e abreviações", () => {
    expect(describeReceiptItem("CAFE 3 CORAC TRAD 500G").brand).toBe("3 Corações");
    expect(describeReceiptItem("CAFE 3 CORAC TRAD 500G").variety).toBe("tradicional");
    expect(describeReceiptItem("QJO MUSS FAZENDA BOA 150G", { brands: ["Fazenda Boa"] })).toMatchObject({ brand: "Fazenda Boa", product: "Queijo mussarela" });
    expect(describeReceiptItem("SAB PO OMO 1,6KG").pack).toEqual({ qty: 1600, unit: "g" });
    expect(describeReceiptItem("REFRIG COCA COLA PET 2L")).toMatchObject({ product: "Refrigerante", brand: "Coca Cola", pack: { qty: 2000, unit: "ml" } });
  });

  it("abreviações de duas palavras", () => {
    expect(describeReceiptItem("F INF NAN COMF 0-6M 800G")).toMatchObject({ product: "Fórmula infantil", brand: "Nan", pack: { qty: 800, unit: "g" } });
    expect(describeReceiptItem("PAP HIG NEVE 12 ROLOS").product).toBe("Papel higiênico");
    expect(describeReceiptItem("CR LEITE ITALAC 200G")).toMatchObject({ product: "Creme de leite", brand: "Italac" });
  });

  it("não confunde palavra curta com marca", () => {
    expect(findBrand(["arroz", "bco"], ["Bco Brasil"])).toBeNull();
    expect(findBrand(["leite", "ninho"], ["Ninho"])?.brand).toBe("Ninho");
  });

  it("código de barras válido", () => {
    expect(validGtin("7893500020110")).toBe("7893500020110");
    expect(validGtin("7893500020111")).toBeNull();
    expect(validGtin("2001")).toBeNull();
    expect(validGtin("2000000012345")).toBeNull();
  });

  it("tamanho para a lista e texto digitado", () => {
    expect(packToListQty({ qty: 5000, unit: "g" })).toEqual({ quantity: 5, unit: "kg" });
    expect(packToListQty({ qty: 500, unit: "g" })).toEqual({ quantity: 500, unit: "g" });
    expect(packToListQty({ qty: 1500, unit: "ml" })).toEqual({ quantity: 1.5, unit: "L" });
    expect(packToListQty({ qty: 12, unit: "un" })).toBeNull();
    expect(parseSize("5 kg")).toEqual({ qty: 5000, unit: "g" });
    expect(parseSize("1,5 L")).toEqual({ qty: 1500, unit: "ml" });
    expect(parseSize("12")).toEqual({ qty: 12, unit: "un" });
    expect(parseSize("")).toBeNull();
  });

  it("marca legível", () => {
    expect(tidyBrand("CAMIL")).toBe("Camil");
    expect(tidyBrand("PIRACANJUBA")).toBe("Piracanjuba");
    expect(tidyBrand("FAZENDA DA SERRA")).toBe("Fazenda da Serra");
    expect(tidyBrand("SBP")).toBe("SBP");
    expect(tidyBrand("  ")).toBeNull();
  });
});

// Nomes de um cupom real do Confiança (dez/2026): pontos colados, marcas abreviadas e linha de produto no lugar da marca
describe("cupom real: marca, tipo e tamanho", () => {
  const d = (name: string, listName: string | null, unit = "UN") => {
    const r = describeReceiptItem(name, { unit, listName });
    return [r.product, r.brand, r.variety, r.pack ? `${r.pack.qty} ${r.pack.unit}` : null, r.fee];
  };
  it.each([
    ["SALS.HOT DOG PERD.kg", "Salsicha", "KG", ["Salsicha", "Perdigão", "hot dog", null, false]],
    ["LG.TP.CALAB.PERDIG.kg", "Calabresa", "KG", ["Calabresa", "Perdigão", "linguiça", null, false]],
    ["QJ.GORG.QUATA PECA kg", "Gorgonzola", "KG", ["Gorgonzola", "Quatá", "queijo", null, false]],
    ["PAO PULLMAN 480g", "Pão de forma", "UN", ["Pão de forma", "Pullman", null, "480 g", false]],
    ["SABON.LIQ.DOVE 250ML", "Sabonete líquido", "UN", ["Sabonete líquido", "Dove", null, "250 ml", false]],
    ["SALG.FANDANGOS PRES.", "Salgadinho", "UN", ["Salgadinho", "Elma Chips", "fandangos presunto", null, false]],
    ["BISC.BAUD.MAIZENA 170g", null, "UN", ["Biscoito", "Bauducco", "maizena", "170 g", false]],
    ["FILE TILAP.COPAC.800g", null, "UN", ["Filé tilápia", "Copacol", null, "800 g", false]],
    ["PAP.HIG.PERSONAL 12P11", "Papel higiênico", "UN", ["Papel higiênico", "Personal", null, "12 un", false]],
    ["CR.LEITE PIRACANJ.Z200", "Creme de leite", "UN", ["Creme de leite", "Piracanjuba", "zero lactose", "200 g", false]],
    ["LEITE PIRACANJUBA Z/L1", "Leite sem lactose", "UN", ["Leite sem lactose", "Piracanjuba", null, "1000 ml", false]],
    ["CERVEJA STELLA ART.350", null, "UN", ["Cerveja", "Stella Artois", null, "350 ml", false]],
    ["CAFE PO 3 CORACOES 250", "Café", "UN", ["Café", "3 Corações", "pó", "250 g", false]],
    ["FANTA LARANJA ZERO 2L", null, "UN", ["Refrigerante", "Fanta", "laranja zero", "2000 ml", false]],
    ["CR.D.COLG.TOT.PR.3X90G", null, "UN", ["Creme dental", "Colgate", "total", "270 g", false]],
    ["AZEIT.VDE.RIVOLI FAT", null, "UN", ["Azeitona verde", "Rivoli", "fatiada", null, false]],
    ["PALMITO LAPAP 300G", "Palmito", "UN", ["Palmito", "Lapap", null, "300 g", false]],
    ["PUDIM DOCERIA REBEKA", null, "UN", ["Pudim", "Doceria Rebeka", null, null, false]],
    ["TAXA ENTREGA E-COM.LOC", null, "UN", ["Taxa de entrega", null, null, null, true]],
  ] as const)("%s", (name, list, unit, want) => {
    expect(d(name, list, unit)).toEqual(want);
  });
});
