import { describe, expect, it } from "vitest";
import { splitProductName } from "../product-name";

describe("marca e modelo do nome do produto", () => {
  it("tira a marca do meio do nome e corta a descrição", () => {
    expect(splitProductName("Geladeira Brastemp Frost Free Inox 385L: Capacidade e Eficiência para sua cozinha", null, "www.brastemp.com.br")).toEqual({
      brand: "Brastemp",
      model: "Geladeira Frost Free Inox 385L",
    });
  });
  it("usa a marca que a página informa", () => {
    expect(splitProductName("Tapete Coletor de Areia para Gatos, Cinza Catareia Chefe", "Catareia", "www.amazon.com.br")).toEqual({
      brand: "Catareia",
      model: "Tapete Coletor de Areia para Gatos",
    });
    expect(splitProductName("Smart TV 50\" Samsung Crystal UHD 4K | Tizen", "Samsung")).toEqual({ brand: "Samsung", model: "Smart TV 50\" Crystal UHD 4K" });
  });
  it("sem marca conhecida, só encurta; nome curto fica como está", () => {
    expect(splitProductName("Cortina Blackout Cinza 2,80 x 2,30 m - Ideal para quarto", null)).toEqual({ brand: null, model: "Cortina Blackout Cinza 2,80 x 2,30 m" });
    expect(splitProductName("Luminária", null)).toEqual({ brand: null, model: "Luminária" });
    const long = splitProductName("Conjunto de Panelas Antiaderentes Revestimento Cerâmico Cabo Baquelite Tampa de Vidro Cinco Peças Grafite", null);
    expect(long.model!.length).toBeLessThanOrEqual(60);
    expect(long.model).not.toMatch(/\s$/);
  });
});
