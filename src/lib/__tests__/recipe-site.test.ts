import { describe, expect, it } from "vitest";
import { findSaved, linkKey } from "../recipes/link";
import { captionLinks, isoMinutes, looksComplete, parseIngredientLine, parseSite, sameRecipe, siteDraft } from "../recipes/site";

const page = (json: string, body = "") => `<html><head><title>Blog</title><meta property="og:image" content="https://site.com/og.jpg"><script type="application/ld+json">${json}</script></head><body>${body}</body></html>`;

describe("receita em dados estruturados", () => {
  it("lê do @graph, com seções, entidades e quebras soltas no JSON", () => {
    const html = page(`{"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"x"},{"@type":["Recipe","NewsArticle"],"name":"P&atilde;o de queijo",
      "author":[{"@type":"Person","name":"Ana"}],"image":[{"@type":"ImageObject","url":"https://site.com/pao.jpg"}],"recipeYield":["20","20 unidades"],"prepTime":"PT15M","cookTime":"PT1H",
      "recipeIngredient":["500 g de polvilho &amp;amp; sal","&frac12; x&iacute;cara de leite"],
      "recipeInstructions":[{"@type":"HowToSection","name":"Massa","itemListElement":[{"@type":"HowToStep","text":"<p>Ferva o leite.</p>"},{"@type":"HowToStep","text":"Misture
 tudo."}]}]}]}`);
    const p = parseSite(html);
    expect(p.recipe).toEqual({
      video: null,
      name: "Pão de queijo", author: "Ana", image: "https://site.com/pao.jpg", servings: 20, minutes: 75,
      ingredients: ["500 g de polvilho & sal", "½ xícara de leite"], steps: ["Ferva o leite.", "Misture tudo."],
    });
    expect(p.text).toContain("Modo de preparo:\n1. Ferva o leite.");
    expect(looksComplete(p.text)).toBe(false); // só 2 quantidades: a heurística vale para legendas
  });

  it("separa passos num texto só e ignora JSON quebrado", () => {
    const html = `<script type="application/ld+json">{quebrado</script>` + page(`{"@type":"Recipe","name":"Arroz","recipeIngredient":["1 xícara de arroz"],"recipeInstructions":"Lave.<br>Cozinhe."}`);
    expect(parseSite(html).recipe?.steps).toEqual(["Lave.", "Cozinhe."]);
  });

  it("sem dados estruturados usa o texto visível, perto dos ingredientes", () => {
    const html = page(`{"@type":"WebPage"}`, `<nav>Menu</nav>${"<p>história da vovó</p>".repeat(900)}<h2>Ingredientes</h2><ul><li>2 ovos</li></ul><script>var x=1</script><h2>Modo de preparo</h2><p>Bata.</p><footer>Rodapé</footer>`);
    const p = parseSite(html);
    expect(p.recipe).toBeNull();
    expect(p.image).toBe("https://site.com/og.jpg");
    expect(p.text).toContain("Ingredientes\n2 ovos\nModo de preparo\nBata.");
    expect(p.text).not.toMatch(/Menu|Rodapé|var x/);
    expect(p.text.length).toBeLessThanOrEqual(10000);
  });

  it("converte duração", () => {
    expect([isoMinutes("PT1H30M"), isoMinutes("P0DT45M"), isoMinutes("PT0M"), isoMinutes("45 min")]).toEqual([90, 45, null, null]);
  });
});

describe("linha de ingrediente sem IA", () => {
  it.each([
    ["1 e 1/2 xícara (chá) de farinha de trigo", 1.5, "xícara", "farinha de trigo"],
    ["1½ xícara de leite", 1.5, "xícara", "leite"],
    ["Meia xícara (chá) de água", 0.5, "xícara", "água"],
    ["2 colheres (sopa) de azeite", 2, "colher de sopa", "azeite"],
    ["1 colher de chá de sal", 1, "colher de chá", "sal"],
    ["200g de bacalhau", 200, "g", "bacalhau"],
    ["1.000 g de batata", 1000, "g", "batata"],
    ["1,5 kg de carne", 1.5, "kg", "carne"],
    ["3 ovos", 3, null, "ovos"],
    ["2 dentes de alho", 2, "dente", "alho"],
    ["1 lata de leite condensado", 1, "lata", "leite condensado"],
    ["sal a gosto", null, null, "sal a gosto"],
    ["2 a 3 dentes de alho", null, null, "2 a 3 dentes de alho"],
  ])("%s", (line, quantity, unit, item) => expect(parseIngredientLine(line)).toEqual({ quantity, unit, item }));

  it("marca como incerta a linha com número que não deu para separar", () => {
    const d = siteDraft({ name: "X", author: null, image: null, servings: null, minutes: null, video: null, steps: [], ingredients: ["2 a 3 ovos", "sal a gosto", "2 ovos"] });
    expect(d.ingredients.map((i) => i.uncertain)).toEqual([true, false, false]);
  });
});

describe("link citado no post", () => {
  it("ignora redes, lojas e página inicial", () => {
    expect(captionLinks("Receita: https://blog.com/bolo-de-milho. Insta https://instagram.com/ana loja https://www.amazon.com.br/dp/1 site https://blog.com/ zap https://wa.me/55")).toEqual(["https://blog.com/bolo-de-milho"]);
  });
  it("só aceita a mesma receita", () => {
    expect(sameRecipe("Bolo de milho cremoso", "BOLO DE MILHO CREMOSO 😍 receita no link")).toBe(true);
    expect(sameRecipe("Torta de limão", "Bolo de milho cremoso, receita no link")).toBe(false);
  });
  it("reconhece legenda completa", () => {
    expect(looksComplete("3 ovos, 200 g de farinha, 1 xícara de leite. Misture e asse.")).toBe(true);
    expect(looksComplete("Bolo maravilhoso! Receita completa no link https://blog.com/bolo")).toBe(false);
  });
});

describe("receita já guardada", () => {
  it.each([
    ["https://youtu.be/abc123?si=x", "https://www.youtube.com/watch?v=abc123&t=10"],
    ["https://www.youtube.com/shorts/abc123", "https://m.youtube.com/watch?v=abc123"],
    ["https://www.instagram.com/reel/Cx1_a/?igsh=zzz", "https://instagram.com/ana/p/Cx1_a/"],
    ["https://www.tiktok.com/@ana/video/99?_r=1", "https://m.tiktok.com/@outra/video/99"],
    ["http://www.blog.com/bolo/?utm_source=ig", "https://blog.com/bolo"],
  ])("%s = %s", (a, b) => expect(linkKey(a)).toBe(linkKey(b)));
  it("não confunde receitas diferentes", () => {
    const saved = [{ id: "1", source_url: "https://blog.com/?p=10" }, { id: "2", source_url: null }];
    expect(findSaved(saved, "https://blog.com/?p=11")).toBeNull();
    expect(findSaved(saved, "https://www.blog.com/?p=10&fbclid=1")?.id).toBe("1");
  });
});
