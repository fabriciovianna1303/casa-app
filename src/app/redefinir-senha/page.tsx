import type { Metadata } from "next";
import { ResetPasswordView } from "./reset-password-view";

export const metadata: Metadata = {
  title: "Nova senha",
  description: "Crie uma nova senha para entrar no Hestia.",
};

export default function Page() {
  return <ResetPasswordView />;
}
