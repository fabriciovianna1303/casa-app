import { describe, expect, it } from "vitest";
import { embeddedVideos, hasVideo, recipeVideo, videoPlayer } from "@/lib/recipes/video";
import { parseRecipeJsonLd } from "@/lib/recipes/site";
import { filterByRating, ratingAt, ratingText, starsText } from "@/lib/recipes/rating";

describe("player do vídeo", () => {
  it.each([
    ["https://www.youtube.com/watch?v=E_oUjyNJCAc&t=3", "https://www.youtube-nocookie.com/embed/E_oUjyNJCAc", false],
    ["https://youtube.com/shorts/E_oUjyNJCAc?si=x", "https://www.youtube-nocookie.com/embed/E_oUjyNJCAc", true],
    ["//www.youtube.com/embed/E_oUjyNJCAc", "https://www.youtube-nocookie.com/embed/E_oUjyNJCAc", false],
    ["https://www.tiktok.com/@chef/video/7212345678901234567?lang=pt", "https://www.tiktok.com/player/v1/7212345678901234567", true],
    ["https://www.instagram.com/chef/reel/Dg3HF35RQ0X/?igsh=1", "https://www.instagram.com/p/Dg3HF35RQ0X/embed/", true],
    ["https://player.vimeo.com/video/123456789", "https://player.vimeo.com/video/123456789", false],
    ["https://geo.dailymotion.com/player/x7iwh.html?video=x84239d", "https://www.dailymotion.com/video/x84239d", false],
    ["https://site.com/v/torta.mp4?a=1", "https://site.com/v/torta.mp4?a=1", false],
  ])("%s", (url, src, vertical) => {
    const p = videoPlayer(url)!;
    expect(p.src.startsWith(src)).toBe(true);
    expect(p.vertical).toBe(vertical);
    // O endereço guardado precisa abrir o mesmo player depois
    expect(videoPlayer(p.url)?.src).toBe(p.src);
  });

  it.each([null, "", "javascript:alert(1)", "data:text/html,x", "https://youtube.com.golpe.com/watch?v=E_oUjyNJCAc", "https://www.youtube.com/@canal", "https://www.instagram.com/chef/", "https://vm.tiktok.com/ZM123/", "https://blog.com/receita", "https://a:b@site.com/x.mp4"])("não abre %s", (url) => {
    expect(videoPlayer(url)).toBeNull();
  });

  it("vídeo do site vem antes do link; sem vídeo, usa o próprio post", () => {
    expect(recipeVideo({ video_url: "https://vimeo.com/123456789", source_url: "https://youtu.be/E_oUjyNJCAc" })?.name).toBe("Vimeo");
    expect(recipeVideo({ video_url: null, source_url: "https://youtu.be/E_oUjyNJCAc" })?.name).toBe("YouTube");
    expect(hasVideo({ video_url: null, source_url: "https://blog.com/x", source_platform: "outro" })).toBe(false);
    expect(hasVideo({ video_url: null, source_url: "https://vm.tiktok.com/ZM1/", source_platform: "tiktok" })).toBe(true);
  });

  it("acha players na página e ignora scripts e outros iframes", () => {
    const html = `<script>"<iframe src='https://www.youtube.com/embed/AAAAAAAAAAA'>"</script><iframe src="https://ads.com/x"></iframe>
      <iframe class="a" data-src="https://www.youtube.com/embed/E_oUjyNJCAc?x=1&amp;y=2"></iframe><div class="player-item"
      data-video-id="x84239d" data-player-provider="dm"></div>`;
    expect(embeddedVideos(html)).toEqual(["https://www.youtube.com/watch?v=E_oUjyNJCAc", "https://www.dailymotion.com/video/x84239d"]);
  });

  it("lê o VideoObject da receita, com o player antes do arquivo", () => {
    const ld = (video: unknown) => `<script type="application/ld+json">${JSON.stringify({ "@type": "Recipe", name: "Bolo", recipeIngredient: ["1 ovo"], video })}</script>`;
    expect(parseRecipeJsonLd(ld({ "@type": "VideoObject", contentUrl: "https://s.com/a.mp4", embedUrl: "https://www.youtube.com/embed/E_oUjyNJCAc" }))?.video).toBe("https://www.youtube.com/watch?v=E_oUjyNJCAc");
    expect(parseRecipeJsonLd(ld([{ contentUrl: "https://s.com/a.mp4" }]))?.video).toBe("https://s.com/a.mp4");
    expect(parseRecipeJsonLd(ld({ embedUrl: "https://player.desconhecido.com/1" }))?.video).toBeNull();
  });
});

describe("notas", () => {
  it("toque: metade esquerda vale meia estrela, metade direita vale inteira", () => {
    expect([-0.1, 0.05, 0.15, 0.85, 0.95, 1.2].map(ratingAt)).toEqual([0, 0.5, 1, 4.5, 5, 5]);
  });
  it("texto em português", () => {
    expect([ratingText(4.5), starsText(1), starsText(0), starsText(4.5)]).toEqual(["4,5", "1 estrela", "0 estrelas", "4,5 estrelas"]);
  });
  it("filtra a partir da nota; sem nota não é zero", () => {
    const list = [5, 4.5, 4, 0, null].map((rating) => ({ rating }));
    const of = (f: string) => filterByRating(list, f).map((r) => r.rating);
    expect(of("")).toHaveLength(5);
    expect(of("4.5")).toEqual([5, 4.5]);
    expect(of("0")).toEqual([5, 4.5, 4, 0]);
    expect(of("sem")).toEqual([null]);
  });
});
