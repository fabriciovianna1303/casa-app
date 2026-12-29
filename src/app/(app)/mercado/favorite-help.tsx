"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { favoriteHref } from "@/lib/cart-favorite";

/** Como instalar o favorito que põe a lista inteira no carrinho do site. */
export function FavoriteHelp({ storeName }: { storeName: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(favoriteHref());
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <details className="mt-2 rounded-xl bg-surface p-3 text-sm">
      <summary className="cursor-pointer font-medium">Como instalar o favorito (uma vez só)</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted">
        <li>Toque em <strong>Copiar código do favorito</strong>.</li>
        <li>No Safari, abra qualquer site e salve nos Favoritos (botão de compartilhar → Adicionar aos Favoritos), com o nome “Hestia: pôr no carrinho”.</li>
        <li>Abra os Favoritos, toque em <strong>Editar</strong>, escolha o favorito novo e troque o endereço pelo código copiado.</li>
        <li>Pronto: no site do {storeName}, já logado, abra os Favoritos e toque nele.</li>
      </ol>
      <button type="button" onClick={copy} className="btn-secondary mt-3 w-full">
        <Copy className="size-4" aria-hidden /> {copied ? "Código copiado" : "Copiar código do favorito"}
      </button>
      <p className="mt-2 text-xs text-muted">O favorito só roda no site do mercado, só adiciona os itens desta lista e não envia nada para o Hestia.</p>
    </details>
  );
}
