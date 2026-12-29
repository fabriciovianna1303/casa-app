"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Play } from "lucide-react";
import { attachmentUrl } from "@/lib/attachments";
import type { VideoPlayer } from "@/lib/recipes/video";

/** Vídeo da receita, tocado do lugar onde foi publicado (o app não guarda cópia). */
export function RecipeVideo({ video, title, photoPath }: { video: VideoPlayer; title: string; photoPath: string | null }) {
  const [failed, setFailed] = useState(false);
  const [poster, setPoster] = useState<string | null>(null);
  const outside = video.kind === "link";
  useEffect(() => {
    let alive = true;
    if (outside && photoPath) attachmentUrl(photoPath).then((u) => alive && setPoster(u));
    return () => {
      alive = false;
    };
  }, [outside, photoPath]);
  const frame = `w-full overflow-hidden rounded-2xl bg-black ${video.vertical ? "mx-auto aspect-[9/16] max-w-80" : "aspect-video"}`;
  return (
    <section className="card space-y-4 p-5 md:p-6" aria-label="Vídeo da receita" data-testid="recipe-video">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-lg font-medium tracking-[-0.02em]">Vídeo</h3>
        {!outside && <a href={video.url} target="_blank" rel="noreferrer" className="flex min-h-9 items-center gap-1.5 text-sm text-muted underline-offset-4 hover:underline">
          <ExternalLink className="size-4 shrink-0" aria-hidden /> {video.kind === "file" ? "Abrir o vídeo" : `Abrir no ${video.name}`}
        </a>}
      </div>
      {failed ? (
        <p className="rounded-2xl bg-surface-2 p-4 text-sm text-muted">O site não deixou tocar o vídeo aqui. Use o link acima para abrir.</p>
      ) : outside ? (
        <a href={video.url} target="_blank" rel="noreferrer" className={`${frame} relative block`} aria-label={`Assistir ao vídeo de ${title} no ${video.name}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- link assinado e temporário do Storage */}
          {poster && <img src={poster} alt="" className="size-full object-cover opacity-75" />}
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-white text-[#141414]"><Play className="ml-1 size-7 fill-current" aria-hidden /></span>
            <span className="rounded-full bg-black/75 px-4 py-1.5 text-sm font-medium text-white">Assistir no {video.name}</span>
          </span>
        </a>
      ) : video.kind === "file" ? (
        <video src={video.src} controls playsInline preload="metadata" className={`${frame} object-contain`} onError={() => setFailed(true)} />
      ) : (
        <iframe
          src={video.src}
          title={`Vídeo: ${title}`}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className={`${frame} border-0`}
        />
      )}
    </section>
  );
}
