import { Suspense } from "react";
import { WeekView } from "./week-view";

export default function Page() {
  return (
    <Suspense>
      <WeekView />
    </Suspense>
  );
}
