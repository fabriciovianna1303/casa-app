import { describe, expect, it } from "vitest";
import { ifoodQuery, ifoodSearchUrl, parseIfoodStore } from "../ifood";

const path = "/delivery/sorocaba-sp/assai---sorocaba-campolim-parque-campolim/14c6e572-8e8f-4a05-bd2a-a054884a130f";

describe("mercados do iFood", () => {
  it("aceita o link da página do mercado, com ou sem busca", () => {
    expect(parseIfoodStore(`  https://www.ifood.com.br${path}?buscar=leite  `)).toEqual({ path, name: "Assai Sorocaba Campolim Parque Campolim" });
    expect(parseIfoodStore(`https://ifood.com.br${path}/`)?.path).toBe(path);
  });

  it("recusa o que não é página de mercado do iFood", () => {
    for (const link of ["", "assai", "https://www.ifood.com.br/mercados", `http://www.ifood.com.br${path}`, `https://www.ifood.com.br.golpe.com${path}`, `https://golpe.com${path}`, "javascript:alert(1)", `https://www.ifood.com.br${path}/extra`])
      expect(parseIfoodStore(link), link).toBeNull();
  });

  it("procura nome, tipo e marca sem repetir", () => {
    expect(ifoodQuery({ name: "Arroz", variety: "integral", preferred_brand: "Camil" })).toBe("Arroz integral Camil");
    expect(ifoodQuery({ name: "Café Pilão", variety: null, preferred_brand: "pilao" })).toBe("Café Pilão");
  });

  it("monta o endereço da busca e recusa caminho estranho", () => {
    expect(ifoodSearchUrl({ path }, { name: "Pão & leite" })).toBe(`https://www.ifood.com.br${path}?buscar=P%C3%A3o%20%26%20leite`);
    expect(ifoodSearchUrl({ path: "//golpe.com" }, { name: "Leite" })).toBeNull();
  });
});
