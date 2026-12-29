"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Play } from "lucide-react";
import { attachmentUrl } from "@/lib/attachments";
import { RECIPE_CATEGORIES, guessCategory } from "@/lib/recipes/categories";
import { hasVideo, recipeVideo } from "@/lib/recipes/video";
import type { Recipe } from "@/lib/types";

const PLATFORM: Record<string, { name: string; tone: string }> = {
  instagram: { name: "Instagram", tone: "bg-lilac" },
  tiktok: { name: "TikTok", tone: "bg-sky" },
  youtube: { name: "YouTube", tone: "bg-peach" },
  outro: { name: "Link", tone: "bg-sage" },
};

const savedOn = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit" }).format(new Date(iso));

/** Acervo dos vídeos salvos, por tipo de receita. A miniatura abre o vídeo no app de origem. */
export function VideoShelf({ recipes, ingredients }: { recipes: Recipe[]; ingredients: Map<string, string[]> }) {
  const groups = useMemo(() => {
    const withLink = recipes.filter(hasVideo);
    return RECIPE_CATEGORIES.map((c) => ({
      ...c,
      items: withLink.filter((r) => (r.category ?? guessCategory(r.title, r.tags, ingredients.get(r.id) ?? [])) === c.id),
    })).filter((g) => g.items.length);
  }, [recipes, ingredients]);

  if (!groups.length) {
    return <p className="px-1 text-sm text-muted">Nenhum vídeo por aqui. Cole o link de um Reels, TikTok, YouTube ou site em “Nova receita”.</p>;
  }

  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.id} aria-label={g.label} className="space-y-3">
          <h2 className="flex items-center gap-2 px-1 text-lg font-medium tracking-[-0.02em]">
            <span aria-hidden>{g.icon}</span> {g.label}
            <span className="text-sm font-normal text-muted">{g.items.length}</span>
          </h2>
          <ul className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 lg:grid-cols-4 xl:grid-cols-5">
            {g.items.map((r) => (
              <VideoCard key={r.id} recipe={r} icon={g.icon} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function VideoCard({ recipe, icon }: { recipe: Recipe; icon: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (recipe.photo_path) attachmentUrl(recipe.photo_path).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [recipe.photo_path]);
  const video = recipeVideo(recipe);
  const p = video && recipe.source_platform === "outro" ? { name: video.kind === "file" ? "Vídeo" : video.name, tone: "bg-sage" } : PLATFORM[recipe.source_platform ?? "outro"] ?? PLATFORM.outro;
  return (
    <li className="w-36 shrink-0 snap-start md:w-auto" data-testid="video-card">
      {/* Link normal (sem JS): no iPhone/Android o sistema abre direto no app do Instagram, TikTok ou YouTube */}
      <a
        href={video?.url ?? recipe.source_url!}
        target="_blank"
        rel="noopener noreferrer"
        className={`relative block aspect-[9/16] overflow-hidden rounded-[22px] ${p.tone}`}
        aria-label={`Abrir o vídeo de ${recipe.title} no ${p.name}`}
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- link assinado e temporário do Storage
          <img src={url} alt="" className="size-full object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center text-5xl" aria-hidden>{icon}</span>
        )}
        <span className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 to-transparent" aria-hidden />
        <span className="absolute top-2 left-2 rounded-full bg-surface/90 px-2 py-0.5 text-[11px] font-medium text-foreground">{p.name}</span>
        <span className="absolute right-2 bottom-2 flex size-9 items-center justify-center rounded-full bg-white/90 text-[#141414]" aria-hidden>
          <Play className="size-4 fill-current" />
        </span>
      </a>
      <Link href={`/receitas/${recipe.id}`} className="mt-2 block space-y-1 px-1">
        <span className="line-clamp-2 text-sm leading-tight font-medium">{recipe.title}</span>
        <span className="block text-xs text-muted">salvo em {savedOn(recipe.created_at)}</span>
      </Link>
    </li>
  );
}
