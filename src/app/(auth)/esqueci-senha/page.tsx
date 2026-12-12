"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/confirm?next=/redefinir-senha`,
    });
    if (error) setError(ptError(error));
    else setSent(true);
    setLoading(false);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold">Recuperar senha</h1>
        <p className="text-sm text-muted">Enviamos um link para você criar uma nova senha.</p>
      </div>
      {sent ? (
        <p role="status" className="rounded-xl bg-accent/10 p-3 text-sm">
          Se existir uma conta com {email}, o link chega em alguns minutos. Confira também o spam.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="email" className="label">E-mail</label>
            <input id="email" type="email" inputMode="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          {error && <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">{error}</p>}
          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? "Enviando…" : "Enviar link"}
          </button>
        </form>
      )}
      <p className="text-center text-sm">
        <Link href="/login" className="text-accent hover:underline">Voltar para o login</Link>
      </p>
    </div>
  );
}
