import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pages: Record<string, string> = {};
vi.mock("server-only", () => ({}));
vi.mock("@/lib/safe-fetch", () => {
  class SafeFetchError extends Error {}
  return {
    SafeFetchError,
    safeFetch: vi.fn(async (url: string) => {
      if (!(url in pages)) throw new SafeFetchError("A loja respondeu 403.");
      const to = pages[url].startsWith("->") ? pages[url].slice(2) : url;
      return { url: to, type: "text/html; charset=utf-8", body: Buffer.from(pages[to] ?? ""), truncated: false };
    }),
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    from: (t: string) =>
      t === "households"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "casa" } }) }) }) }
        : { select: () => ({ eq: () => ({ eq: () => ({ gte: async () => ({ count: 0 }) }) }) }), insert: async () => ({}) },
    storage: { from: () => ({ upload: async () => ({ error: null }) }) },
  }),
}));

import { POST } from "@/app/api/receitas/extrair/route";

const recipe = (name: string) => `<script type="application/ld+json">{"@type":"Recipe","name":"${name}","recipeIngredient":["3 ovos","200 g de fubá"],"recipeInstructions":["Misture.","Asse."]}</script>`;
const DRAFT = { is_recipe: true, title: "Da IA", servings: null, total_minutes: null, ingredients: [], steps: [], tips: [], tags: [], category: null, uncertain_fields: [] };
const gemini: string[] = [];
let net: Record<string, string>;

const read = async (url: string) => (await POST(new Request("http://x/api", { method: "POST", body: JSON.stringify({ householdId: "casa", url }) }))).json();

beforeEach(() => {
  for (const k of Object.keys(pages)) delete pages[k];
  gemini.length = 0;
  net = {};
  vi.stubEnv("GEMINI_API_KEY", "teste");
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("generateContent")) {
      gemini.push(String(init?.body));
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(DRAFT) }] } }] });
    }
    const hit = Object.keys(net).find((k) => u.startsWith(k));
    return hit ? new Response(net[hit]) : new Response("", { status: 404 });
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("rota de leitura de receitas", () => {
  it("manda a receita do site para a IA", async () => {
    pages["https://blog.com/bolo"] = recipe("Bolo de fubá");
    const r = await read("http://blog.com/bolo");
    expect(r).toMatchObject({ status: "ok", draft: { title: "Da IA" }, source: { platform: "outro", title: "Bolo de fubá" } });
    expect(gemini[0]).toContain("200 g de fubá");
  });

  it("sem IA, monta a receita com os dados do site", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    pages["https://blog.com/bolo"] = recipe("Bolo de fubá");
    const r = await read("https://blog.com/bolo");
    expect(r.status).toBe("ok");
    expect(r.draft.ingredients[1]).toMatchObject({ quantity: 200, unit: "g", item: "fubá" });
  });

  it("IA que não responde: usa os dados do site em até 20 s, começando pelo modelo leve", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      pages["https://blog.com/bolo"] = recipe("Bolo de fubá");
      const models: string[] = [];
      const start = Date.now();
      const limits: number[] = [];
      vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => { limits.push(ms); return new AbortController().signal; });
      vi.stubGlobal("fetch", async (url: string) => {
        models.push(url);
        vi.setSystemTime(Date.now() + limits.at(-1)!);
        throw new Error("tempo esgotado");
      });
      const r = await read("https://blog.com/bolo");
      expect(r).toMatchObject({ status: "ok", draft: { title: "Bolo de fubá" } });
      expect(models).toHaveLength(2);
      expect(models[0]).toContain("flash-lite");
      expect(Date.now() - start).toBeLessThanOrEqual(21_000);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("vídeo da página: só entra se o título for o da receita", async () => {
    const dm = (id: string) => `<div class="player-item" data-video-id="${id}"\n data-player-provider="dm"></div>`;
    pages["https://blog.com/torta"] = dm("x111111") + dm("x84239d") + recipe("Torta de frango");
    net["https://www.dailymotion.com/services/oembed?format=json&url=" + encodeURIComponent("https://www.dailymotion.com/video/x111111")] = JSON.stringify({ title: "Bolo de cenoura" });
    net["https://www.dailymotion.com/services/oembed?format=json&url=" + encodeURIComponent("https://www.dailymotion.com/video/x84239d")] = JSON.stringify({ title: "Torta de frango — Receitas" });
    expect((await read("https://blog.com/torta")).source.videoUrl).toBe("https://www.dailymotion.com/video/x84239d");
    net = {};
    expect((await read("https://blog.com/torta")).source.videoUrl).toBeNull();
  });

  describe("fotos e prints", () => {
    const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const send = async (files: Uint8Array<ArrayBuffer>[], extra: Record<string, string> = {}) => {
      const form = new FormData();
      form.set("householdId", "casa");
      for (const [k, v] of Object.entries(extra)) form.set(k, v);
      files.forEach((f, i) => form.append("photos", new File([f], `${i}.jpg`, { type: "image/jpeg" })));
      const res = await POST(new Request("http://x/api", { method: "POST", body: form }));
      return { http: res.status, ...(await res.json()) };
    };

    it("manda todas as imagens para a IA, na ordem", async () => {
      expect(await send([JPG, new Uint8Array([...JPG, 9])])).toMatchObject({ http: 200, status: "ok", source: null, photoPath: null });
      const parts = JSON.parse(gemini[0]).contents[0].parts;
      expect(parts.slice(0, 2).map((p: { inlineData: { mimeType: string; data: string } }) => p.inlineData)).toEqual([
        { mimeType: "image/jpeg", data: Buffer.from(JPG).toString("base64") },
        { mimeType: "image/jpeg", data: Buffer.from([...JPG, 9]).toString("base64") },
      ]);
      expect(parts[2].text).toContain("imagens acima");
    });

    it("link bloqueado com print: lê o print e guarda o link", async () => {
      const r = await send([JPG], { url: "https://bloqueado.com/bolo" });
      expect(r).toMatchObject({ status: "ok", source: { url: "https://bloqueado.com/bolo" } });
      expect(gemini).toHaveLength(1);
    });

    it("recusa arquivo que não é imagem, imagem pesada e imagens demais, sem gastar leitura", async () => {
      const text = new TextEncoder().encode("<script>oi</script>");
      const big = new Uint8Array(700 * 1024);
      big.set(JPG);
      for (const files of [[text], [big], Array(7).fill(JPG)]) expect((await send(files)).http).toBe(400);
      expect(gemini).toHaveLength(0);
    });
  });

  it("site que bloqueia pede para colar", async () => {
    const r = await read("https://fechado.com/bolo");
    expect(r).toMatchObject({ status: "needs_text", message: expect.stringContaining("não deixa o app ler") });
    expect(gemini).toHaveLength(0);
  });

  const youtube = (desc: string) => {
    net["https://www.youtube.com/oembed"] = JSON.stringify({ title: "Bolo de fubá cremoso", author_name: "Ana" });
    net["https://www.youtube.com/watch"] = `"shortDescription":${JSON.stringify(desc)}`;
  };

  it("segue o link da descrição e não assiste ao vídeo", async () => {
    youtube("Receita completa: https://blog.com/bolo");
    pages["https://blog.com/bolo"] = recipe("Bolo de fubá cremoso");
    const r = await read("https://youtu.be/abc");
    expect(r.source.caption).toContain("https://blog.com/bolo");
    expect(gemini[0]).toContain("200 g de fubá");
    expect(gemini[0]).not.toContain("fileUri");
  });

  it("link para outra receita é ignorado e o vídeo é lido", async () => {
    youtube("Veja também: https://blog.com/torta");
    pages["https://blog.com/torta"] = recipe("Torta de limão");
    await read("https://youtu.be/abc");
    expect(gemini[0]).toContain("fileUri");
    expect(gemini[0]).not.toContain("200 g de fubá");
  });

  it("resolve link curto do TikTok", async () => {
    pages["https://vm.tiktok.com/ZZ/"] = "->https://www.tiktok.com/@ana/video/99";
    net["https://www.tiktok.com/oembed"] = JSON.stringify({ title: "3 ovos, 200 g de fubá, 1 xícara de leite. Misture e asse." });
    expect((await read("https://vm.tiktok.com/ZZ/")).source.url).toBe("https://www.tiktok.com/@ana/video/99");
  });

  describe("Reel sem a receita na legenda", () => {
    const REEL = "https://www.instagram.com/reel/abc/";
    const reel = (caption: string) => { net[REEL] = `<meta property="og:description" content="10 likes, 2 comments - docesdana no March 3, 2026: &quot;${caption}&quot;">`; };
    const search = (q: string, rows: { url: string; title: string }[]) => { pages[`https://docesdana.com.br/wp-json/wp/v2/posts?per_page=10&orderby=relevance&_fields=link,title&search=${encodeURIComponent(q)}`] = JSON.stringify(rows.map((r) => ({ link: r.url, title: { rendered: r.title } }))); };
    const own = '<a href="https://instagram.com/docesdana">Instagram</a>';

    it("acha a receita escrita no site do autor e avisa de onde veio", async () => {
      reel("Bolo de fubá cremoso! Quem quer?");
      search("bolo fuba", [{ url: "https://docesdana.com.br/bolo", title: "Bolo de fub&#225; cremoso" }, { url: "https://docesdana.com.br/torta", title: "Torta de limão" }]);
      pages["https://docesdana.com.br/bolo"] = own + recipe("Bolo de fubá cremoso");
      expect(await read(REEL)).toMatchObject({ status: "ok", foundAt: "https://docesdana.com.br/bolo", source: { author: "docesdana", platform: "instagram" } });
      expect(gemini[0]).toContain("200 g de fubá");
    });

    it("recusa site que não aponta para o perfil e resultado ambíguo", async () => {
      reel("Bolo de fubá cremoso! Quem quer?");
      search("bolo fuba", [{ url: "https://docesdana.com.br/bolo", title: "Bolo de fubá" }]);
      pages["https://docesdana.com.br/bolo"] = recipe("Bolo de fubá");
      expect((await read(REEL)).foundAt).toBeUndefined();
      search("bolo fuba", [{ url: "https://docesdana.com.br/bolo", title: "Bolo de fubá" }, { url: "https://docesdana.com.br/bolo-2", title: "Bolo de fubá cremoso" }]);
      pages["https://docesdana.com.br/bolo"] = own + recipe("Bolo de fubá");
      pages["https://docesdana.com.br/bolo-2"] = own + recipe("Bolo de fubá cremoso");
      expect((await read(REEL)).foundAt).toBeUndefined();
    });

    it("não achou em lugar nenhum: pede o vídeo", async () => {
      reel("Bolo de fubá cremoso! Quem quer?");
      expect(await read(REEL)).toMatchObject({ status: "not_recipe", message: expect.stringMatching(/YouTube do autor.*Envie o vídeo/) });
    });

    it("com a chave do YouTube, assiste ao vídeo do canal do autor", async () => {
      vi.stubEnv("YOUTUBE_API_KEY", "teste");
      reel("Bolo de fubá cremoso! Quem quer?");
      net["https://www.googleapis.com/youtube/v3/search"] = JSON.stringify({ items: [
        { id: { videoId: "outro" }, snippet: { title: "Bolo de fubá cremoso", channelTitle: "Outra pessoa" } },
        { id: { videoId: "certo" }, snippet: { title: "Bolo de fubá cremoso", channelTitle: "Doces da Ná" } },
      ] });
      await read(REEL);
      expect(gemini[0]).toContain("watch?v=certo");
    });
  });
});
