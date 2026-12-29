import type { Metadata } from "next";
import { TodayView } from "./today-view";

export const metadata: Metadata = {
  title: "Hoje",
  description: "O dia da casa: tarefas, rotinas, cardápio e o que falta comprar.",
};

export default function Page() {
  return <TodayView />;
}
