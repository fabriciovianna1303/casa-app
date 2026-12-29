import type { Metadata } from "next";
import { Suspense } from "react";
import { WeekView } from "./week-view";

export const metadata: Metadata = {
  title: "Cardápio da semana",
  description: "Planeje as refeições da semana e envie os ingredientes para a lista.",
};

export default function Page() {
  return (
    <Suspense>
      <WeekView />
    </Suspense>
  );
}
