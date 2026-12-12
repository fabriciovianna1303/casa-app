import { describe, expect, it } from "vitest";
import { cleanInstagramDescription, decodeEntities, detectPlatform, extractUrl, parseMetaTags, parseYouTubeDescription, youtubeId } from "../recipes/sources";
import { formatAmount, ingredientText, scaleQuantity } from "../recipes/scale";
import { searchRecipes, topTags } from "../recipes/search";
import type { Recipe } from "../types";

describe("links", () => {
  it("reconhece a plataforma", () => {
    expect(detectPlatform("https://www.instagram.com/reel/ABC/")).toBe("instagram");
    expect(detectPlatform("https://vm.tiktok.com/ZM123/")).toBe("tiktok");
    expect(detectPlatform("https://youtu.be/xyz")).toBe("youtube");
    expect(detectPlatform("https://m.youtube.com/shorts/xyz")).toBe("youtube");
    expect(detectPlatform("https://receitas.exemplo.com/bolo")).toBe("outro");
    expect(detectPlatform("nada")).toBe("outro");
  });
  it("tira o link de um texto compartilhado", () => {
    expect(extractUrl("Olha que bolo! https://www.instagram.com/reel/ABC/?igsh=x).")).toBe("https://www.instagram.com/reel/ABC/?igsh=x");
    expect(extractUrl("sem link")).toBeNull();
  });
  it("id do YouTube", () => {
    expect(youtubeId("https://www.youtube.com/shorts/abc123")).toBe("abc123");
    expect(youtubeId("https://youtu.be/abc123?t=4")).toBe("abc123");
    expect(youtubeId("https://www.youtube.com/watch?v=abc123&list=x")).toBe("abc123");
  });
});

describe("páginas", () => {
  it("metatags com entidades", () => {
    const html = `<meta property="og:description" content="Bolo &amp; caf&#233; &quot;fofinho&quot;" /><meta content='https://img/x.jpg' property='og:image'>`;
    const m = parseMetaTags(html);
    expect(m["og:description"]).toBe('Bolo & café "fofinho"');
    expect(m["og:image"]).toBe("https://img/x.jpg");
    expect(decodeEntities("&#x1F370;")).toBe("🍰");
  });
  it("descrição do YouTube", () => {
    const html = `..."shortDescription":"Ingredientes:\\n2 ovos\\n1 x\\u00edcara de a\\u00e7\\u00facar","isCrawlable"...`;
    expect(parseYouTubeDescription(html)).toBe("Ingredientes:\n2 ovos\n1 xícara de açúcar");
  });
  it("legenda do Instagram sem curtidas", () => {
    const c = cleanInstagramDescription('1,234 likes, 56 comments - chef.maria on March 3, 2026: "Bolo de cenoura\nIngredientes: 3 cenouras". ');
    expect(c).toEqual({ caption: "Bolo de cenoura\nIngredientes: 3 cenouras", author: "chef.maria" });
  });
});

describe("porções e medidas", () => {
  it("escala e formata", () => {
    expect(scaleQuantity(2, 4, 6)).toBe(3);
    expect(scaleQuantity(null, 4, 6)).toBeNull();
    expect(formatAmount(0.5, "xícara")).toBe("1/2");
    expect(formatAmount(1.5, "xícara")).toBe("1 e 1/2");
    expect(formatAmount(0.333, "colher de sopa")).toBe("1/3");
    expect(formatAmount(3, null)).toBe("3");
    expect(formatAmount(337.5, "g")).toBe("340");
    expect(formatAmount(1.25, "kg")).toBe("1,3");
  });
  it("texto do ingrediente", () => {
    expect(ingredientText(2, "xícara", "farinha de trigo", null)).toBe("2 xícaras de farinha de trigo");
    expect(ingredientText(3, null, "ovos", null)).toBe("3 ovos");
    expect(ingredientText(null, null, "sal", "a gosto")).toBe("sal (a gosto)");
  });
});

describe("busca", () => {
  const r = (id: string, title: string, tags: string[] = []) => ({ id, title, tags }) as Recipe;
  const recipes = [r("1", "Bolo de Cenoura", ["doce"]), r("2", "Frango na airfryer", ["jantar", "airfryer"]), r("3", "Pão de queijo", ["lanche"])];
  const ing = new Map([["2", ["coxa de frango", "limão"]], ["3", ["polvilho", "queijo"]]]);
  it("nome, ingrediente e tag, sem acento", () => {
    expect(searchRecipes(recipes, ing, "cenoura").map((x) => x.id)).toEqual(["1"]);
    expect(searchRecipes(recipes, ing, "limao").map((x) => x.id)).toEqual(["2"]);
    expect(searchRecipes(recipes, ing, "JANTAR frango").map((x) => x.id)).toEqual(["2"]);
    expect(searchRecipes(recipes, ing, "").length).toBe(3);
  });
  it("tags mais usadas", () => {
    expect(topTags([...recipes, r("4", "x", ["doce"])])[0]).toBe("doce");
  });
});

describe("unidade no plural", () => {
  it("pluraliza palavras e mantém abreviações", async () => {
    const { pluralUnit, ingredientText } = await import("../recipes/scale");
    expect(pluralUnit("pacote", 3)).toBe("pacotes");
    expect(pluralUnit("colher de sopa", 4)).toBe("colheres de sopa");
    expect(pluralUnit("xícara", 2)).toBe("xícaras");
    expect(pluralUnit("g", 300)).toBe("g");
    expect(pluralUnit("lata", 1)).toBe("lata");
    expect(ingredientText(3, "pacote", "biscoito maisena", null)).toBe("3 pacotes de biscoito maisena");
  });
});
