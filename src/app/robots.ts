import type { MetadataRoute } from "next";

/** Só a página inicial e as páginas legais aparecem em buscadores; o resto é privado de cada casa. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/$", "/login", "/privacidade", "/termos"], disallow: "/" },
  };
}
