import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hestia",
    short_name: "Hestia",
    description: "Mercado, preços, receitas, compras da casa e cuidados com o pet.",
    lang: "pt-BR",
    start_url: "/hoje",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#e6e6eb",
    theme_color: "#141414",
    // Android e Chrome: o Hestia aparece no "Compartilhar"; o link do vídeo abre a nova receita, que já começa a ler
    share_target: { action: "/receitas/nova", method: "GET", params: { title: "title", text: "text", url: "url" } },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
