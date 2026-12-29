import type { Metadata } from "next";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = {
  title: "Ajustes",
  description: "Casa, pessoas, lojas, avisos e conta.",
};

export default function Page() {
  return <SettingsView />;
}
