import { describe, expect, it } from "vitest";
import { candidateSites, foodsFit, nameFits, postOf, postQueries, sameAsPost, sameAuthor, type Post } from "../recipes/original";
import { parseSite, type SiteRecipe } from "../recipes/site";
import { cleanInstagramDescription, headline, parseTikTokPage } from "../recipes/sources";

const post = (caption: string, handle = "guiadacozinha", author: string | null = null): Post => ({ handle, author, caption });
const recipe = (name: string, ingredients: string[]): SiteRecipe => ({ name, ingredients, steps: ["Misture."], author: null, image: null, servings: null, minutes: null, video: null });

describe("legenda das redes", () => {
  it("Instagram em português, com e sem curtidas", () => {
    expect(cleanInstagramDescription('2,664 likes, 38 comments - naminhapanela no August 24, 2022: "O pão mais fácil!\nSuper fofinho"')).toEqual({ author: "naminhapanela", caption: "O pão mais fácil!\nSuper fofinho" });
    expect(cleanInstagramDescription('guiadacozinha no March 3, 2026: "🍰 BOLO MESCLADO 🍰"')).toEqual({ author: "guiadacozinha", caption: "🍰 BOLO MESCLADO 🍰" });
    expect(cleanInstagramDescription("Bolo no forno: receita da vó")).toEqual({ author: null, caption: "Bolo no forno: receita da vó" });
  });
  it("título do post: primeira linha com texto, sem emoji nem hashtag", () => {
    expect(headline("🍰🍰\n🍰 Bolo mesclado #bolo 🍰\nIngredientes")).toBe("Bolo mesclado");
    expect(headline("🍰")).toBeNull();
  });
  it("TikTok: legenda, autor e capa vêm da página", () => {
    const json = { __DEFAULT_SCOPE__: { "webapp.video-detail": { itemInfo: { itemStruct: { desc: "Bolo de cenoura", author: { uniqueId: "gui", nickname: "Gui" }, video: { cover: "https://x.tiktokcdn.com/a" } } } } } };
    expect(parseTikTokPage(`<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(json)}</script>`)).toEqual({ caption: "Bolo de cenoura", author: "Gui", cover: "https://x.tiktokcdn.com/a" });
    expect(parseTikTokPage("<html></html>")).toBeNull();
  });
});

describe("mesma receita no site do autor", () => {
  it("sites: os citados na legenda e o nome do perfil", () => {
    expect(candidateSites(post("Receita no blog www.docesdana.com.br/ ou contato@ana.com.br e instagram.com/ana", "docesdana_oficial"))).toEqual([
      { host: "www.docesdana.com.br", cited: true },
      { host: "docesdanaoficial.com.br", cited: false },
      { host: "docesdanaoficial.com", cited: false },
      { host: "docesdana.com", cited: false },
    ]);
  });
  it("busca pelo prato e pelos ingredientes, sem hashtags", () => {
    expect(postQueries(post("Aprenda a fazer!\nTorta de limão com morangos #chocolate"))).toEqual(["torta limao morango", "aprenda"]);
  });
  it("aceita a mesma receita", () => {
    expect(sameAsPost(recipe("Torta de limão fácil", ["4 limões", "1 lata de leite condensado"]), post("Torta de limão cremosa! Receita completa no blog"))).toBe(true);
  });
  it("recusa receita parecida", () => {
    const p = post("Bolo de chocolate fofinho com morangos");
    expect(sameAsPost(recipe("Bolo de chocolate", ["200 g de chocolate", "3 ovos"]), p)).toBe(false); // falta o morango
    expect(nameFits("Bolo de chocolate com café", post("Bolo de chocolate fofinho"))).toBe(false); // café a mais
    expect(nameFits("Pudim de café", post("Calda de café para bolos"))).toBe(false); // outro prato
  });
  it("post que não cita ingrediente não dá para conferir", () => {
    expect(foodsFit("3 ovos", post("O bolo mais fofinho do mundo #ovo"))).toBe(false);
  });
  it("autor: perfil ou nome igual ao canal", () => {
    expect(sameAuthor("Guia da Cozinha", post(""))).toBe(true);
    expect(sameAuthor("Cozinha", post(""))).toBe(false);
    expect(sameAuthor("Ana Dória", post("", "x", "ana doria"))).toBe(true);
  });
  it("perfis da página e do post", () => {
    expect(parseSite('<a href="https://www.instagram.com/GuiaDaCozinha/">i</a>').profiles).toEqual(["guiadacozinha"]);
    expect(postOf({ url: "https://www.tiktok.com/@Gui.na/video/1", platform: "tiktok", title: null, caption: "x", author: "Gui", thumbnailUrl: null })?.handle).toBe("gui.na");
  });
});
