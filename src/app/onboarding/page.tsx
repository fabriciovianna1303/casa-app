import type { Metadata } from "next";
import { OnboardingView } from "./onboarding-view";

export const metadata: Metadata = {
  title: "Primeiros passos",
  description: "Crie a sua casa no Hestia e escolha as lojas da região.",
};

export default function Page() {
  return <OnboardingView />;
}
