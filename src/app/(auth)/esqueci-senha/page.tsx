import type { Metadata } from "next";
import { ForgotPasswordView } from "./forgot-password-view";

export const metadata: Metadata = {
  title: "Esqueci a senha",
  description: "Receba por e-mail um link para criar uma nova senha.",
};

export default function Page() {
  return <ForgotPasswordView />;
}
