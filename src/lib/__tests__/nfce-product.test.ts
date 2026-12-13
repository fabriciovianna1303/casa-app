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
