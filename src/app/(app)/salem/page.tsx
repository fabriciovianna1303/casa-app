import type { Metadata } from "next";
import { PetView } from "./pet-view";

export const metadata: Metadata = {
  title: "Salem",
  description: "Vacinas, remédios, consultas e lembretes do pet.",
};

export default function Page() {
  return <PetView />;
}
