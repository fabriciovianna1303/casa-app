import { ReceiptDetail } from "./receipt-detail";

export const metadata = { title: "Compra", description: "Itens, preços e loja de uma compra registrada." };

// A página só monta a tela (os dados vêm do navegador): pode ser gerada uma vez e servida sem função no servidor
export function generateStaticParams() {
  return [];
}

export default function Page() {
  return <ReceiptDetail />;
}
