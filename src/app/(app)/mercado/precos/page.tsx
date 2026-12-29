import type { Metadata } from "next";
import { PricesBoard } from "./prices-board";

export const metadata: Metadata = {
  title: "Preços monitorados",
  description: "Compare os preços dos produtos nas suas lojas.",
};

export default function Page() {
  return <PricesBoard />;
}
