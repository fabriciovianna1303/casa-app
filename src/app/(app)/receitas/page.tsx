import type { Metadata } from "next";
import { RecipeList } from "./recipe-list";

export const metadata: Metadata = {
  title: "Receitas",
  description: "As receitas da casa, com ingredientes, custo e modo cozinha.",
};

export default function Page() {
  return <RecipeList />;
}
