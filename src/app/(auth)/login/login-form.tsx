"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { safeNext } from "@/lib/paths";
import { GoogleButton } from "@/components/google-button";

// Provedor Google configurado no Supabase; NEXT_PUBLIC_GOOGLE_LOGIN=off esconde o botão se precisar.
const GOOGLE_ON = process.env.NEXT_PUBLIC_GOOGLE_LOGIN !== "off";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [mode, setMode] = useState<"entrar" | "cadastrar">(
    params.get("modo") === "cadastro" ? "cadastrar" : "entrar",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(params.get("erro") ?? "");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    const supabase = createClient();
    if (mode === "entrar") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(ptError(error));
      else {
        router.replace(next);
        router.refresh();
      }
    } else {
      if (password.length < 8) {
        setError("A senha precisa ter pelo menos 8 caracteres.");
        setLoading(false);
        return;
      }
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: name.trim() },
          emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent(next)}`,
        },
      });
      if (error) setError(ptError(error));
      else if (data.session) {
        router.replace(next);
        router.refresh();
      } else {
        setInfo(`Enviamos um link de confirmação para ${email}. Abra o e-mail para ativar a conta.`);
      }
    }
    setLoading(false);
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 rounded-full bg-surface-2 p-1 text-sm font-medium" role="tablist">
        {(["entrar", "cadastrar"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setError("");
              setInfo("");
            }}
            className={`min-h-10 rounded-full ${mode === m ? "bg-accent text-accent-fg" : "text-muted"}`}
          >
            {m === "entrar" ? "Entrar" : "Criar conta"}
          </button>
        ))}
      </div>

      {GOOGLE_ON && (
        <>
          <GoogleButton next={next} onError={setError} />
          <div className="flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-border" /> ou com e-mail <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}

      <form onSubmit={submit} className="space-y-4">
        {mode === "cadastrar" && (
          <div>
            <label htmlFor="name" className="label">Seu nome</label>
            <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
          </div>
        )}
        <div>
          <label htmlFor="email" className="label">E-mail</label>
          <input id="email" type="email" inputMode="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </div>
        <div>
          <label htmlFor="password" className="label">Senha</label>
          <input
            id="password"
            type="password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "entrar" ? "current-password" : "new-password"}
            minLength={mode === "cadastrar" ? 8 : undefined}
            required
          />
          {mode === "cadastrar" && <p className="mt-1 text-xs text-muted">Mínimo de 8 caracteres.</p>}
        </div>

        {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm text-danger">{error}</p>}
        {info && <p role="status" className="rounded-2xl bg-sage p-3 text-sm">{info}</p>}

        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? "Aguarde…" : mode === "entrar" ? "Entrar" : "Criar conta"}
        </button>
      </form>

      {mode === "entrar" && (
        <p className="text-center text-sm">
          <Link href="/esqueci-senha" className="underline underline-offset-4">Esqueci minha senha</Link>
        </p>
      )}
      <p className="text-center text-xs text-muted">
        Ao continuar, você concorda com os <Link href="/termos" className="underline">termos de uso</Link> e a{" "}
        <Link href="/privacidade" className="underline">política de privacidade</Link>.
      </p>
    </div>
  );
}
