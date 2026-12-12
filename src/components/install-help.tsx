"use client";

import { useSyncExternalStore } from "react";
import { Share, SquarePlus } from "lucide-react";

const noop = () => () => {};

function useIsStandalone() {
  return useSyncExternalStore(
    noop,
    () =>
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    () => false,
  );
}

function useIsIos() {
  return useSyncExternalStore(noop, () => /iphone|ipad|ipod/i.test(navigator.userAgent), () => true);
}

export function InstallHelp() {
  const standalone = useIsStandalone();
  const ios = useIsIos();

  if (standalone) {
    return <p className="card bg-sage p-5 text-sm">Pronto: o Hestia já está instalado neste aparelho.</p>;
  }
  return (
    <ol className="card space-y-3 bg-sage p-5 text-sm">
      {ios ? (
        <>
          <li className="flex items-center gap-3"><span className="font-semibold">1.</span> Abra este site no Safari.</li>
          <li className="flex items-center gap-3"><span className="font-semibold">2.</span> Toque em <Share className="inline size-4" aria-label="Compartilhar" /> Compartilhar.</li>
          <li className="flex items-center gap-3"><span className="font-semibold">3.</span> Escolha <SquarePlus className="inline size-4" aria-hidden /> “Adicionar à Tela de Início”.</li>
          <li className="flex items-center gap-3"><span className="font-semibold">4.</span> Abra o Hestia pelo ícone novo.</li>
        </>
      ) : (
        <>
          <li><span className="font-semibold">1.</span> No Chrome ou Edge, abra o menu do navegador.</li>
          <li><span className="font-semibold">2.</span> Escolha “Instalar app” ou “Adicionar à tela inicial”.</li>
        </>
      )}
    </ol>
  );
}
