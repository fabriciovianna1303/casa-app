import type { Metadata } from "next";
import { AlertsBoard } from "./alerts-board";

export const metadata: Metadata = {
  title: "Alertas",
  description: "Mudanças de preço e cuidados do pet que estão para vencer.",
};

export default function Page() {
  return <AlertsBoard />;
}
