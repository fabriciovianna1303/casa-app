import type { Metadata } from "next";
import { RecipeView } from "./recipe-view";

export const metadata: Metadata = {
  title: "Receita",
  description: "Ingredientes, custo estimado e modo de preparo.",
};

// A página só monta a tela (os dados vêm do navegador): pode ser gerada uma vez e servida sem função no servidor
export function generateStaticParams() {
  return [];
}

export default function Page() {
  return <RecipeView />;
}
