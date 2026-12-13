"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

const MINE = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const EVERY = 5 * 60 * 1000;

/**
 * O app instalado no celular fica aberto por dias com a versão antiga na memória.
 * Ao voltar para o app (e a cada 5 min), confere a versão publicada; se mudou, recarrega sozinho
 * quando não há nenhum painel aberto, ou mostra um aviso para não perder o que está sendo digitado.
 */
export function UpdateChecker() {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (MINE === "dev") return;
    let busy = false;
    async function check() {
      if (busy || document.visibilityState !== "visible" || !navigator.onLine) return;
      busy = true;
      try {
        const r = await fetch("/api/versao", { cache: "no-store" });
        const { build } = (await r.json()) as { build?: string };
        if (!build || build === "dev" || build === MINE) return;
        if (!document.querySelector("dialog[open]")) window.location.reload();
        else setStale(true);
      } catch {
        // sem rede: tenta de novo depois
      } finally {
        busy = false;
      }
    }
    check();
    const onVisible = () => check();
    document.addEventListener("visibilitychange", onVisible);
    const t = setInterval(check, EVERY);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(t);
    };
  }, []);

  if (!stale) return null;
  return (
    <div role="status" className="fixed inset-x-4 top-3 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-full bg-foreground px-5 py-3 text-sm text-background shadow-lg">
      <span className="flex-1">Nova versão do app disponível.</span>
      <button onClick={() => window.location.reload()} className="flex items-center gap-1 rounded-full bg-lime px-3 py-1 font-medium text-foreground">
        <RefreshCw className="size-3.5" aria-hidden /> Atualizar
      </button>
    </div>
  );
}
