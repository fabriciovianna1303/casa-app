"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("A senha precisa ter pelo menos 8 caracteres.");
    if (password !== confirm) return setError("As senhas não são iguais.");
    setLoading(true);
    const { error } = await createClient().auth.updateUser({ password });
    setLoading(false);
    if (error) return setError(ptError(error));
    router.replace("/mercado?senha=ok");
    router.refresh();
  }

  return (
    <main className="pt-safe mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10"><div className="card p-6">
      <h1 className="text-2xl font-medium tracking-[-0.03em]">Definir nova senha</h1>
      <p className="mb-5 text-sm text-muted">Escolha uma senha com pelo menos 8 caracteres.</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="pw" className="label">Nova senha</label>
          <input id="pw" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
        </div>
        <div>
          <label htmlFor="pw2" className="label">Repita a senha</label>
          <input id="pw2" type="password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        </div>
        {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? "Salvando…" : "Salvar nova senha"}
        </button>
      </form>
      </div>
    </main>
  );
}
