import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata = { title: "Entrar", description: "Entre ou crie a sua conta no Hestia." };

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
