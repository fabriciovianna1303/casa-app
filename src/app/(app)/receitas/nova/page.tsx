import type { Metadata } from "next";
import { NewRecipe } from "./new-recipe";

export const metadata: Metadata = {
  title: "Nova receita",
  description: "Adicione uma receita por link, foto ou digitando.",
};

export default function Page() {
  return <NewRecipe />;
}
