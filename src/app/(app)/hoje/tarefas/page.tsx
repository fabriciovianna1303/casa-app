import type { Metadata } from "next";
import { TasksView } from "./tasks-view";

export const metadata: Metadata = {
  title: "Tarefas",
  description: "Tarefas da casa por dia, com repetição e rodízio entre as pessoas.",
};

export default function Page() {
  return <TasksView />;
}
