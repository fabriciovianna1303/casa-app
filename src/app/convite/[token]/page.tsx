"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { rememberHousehold } from "@/components/household-provider";

type Preview = { household_name: string; city: string | null; valid: boolean } | null;

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | undefined>(undefined);
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => setSignedIn(Boolean(data.user)));
    supabase.rpc("invite_preview", { p_token: token }).then(({ data }) => {
      setPreview(((data as Preview[] | null) ?? [])[0] ?? null);
    });
  }, [token]);

  async function join() {
    setJoining(true);
    setError("");
    const { data, error } = await createClient().rpc("accept_invite", { p_token: token });
    if (error) {
      setError(ptError(error));
      setJoining(false);
      return;
    }
    rememberHousehold(data as string);
    router.replace("/mercado");
    router.refresh();
  }

  const next = encodeURIComponent(`/convite/${token}`);

  return (
    <main className="pt-safe mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10"><div className="card bg-lilac p-6">
      {preview === undefined ? (
        <div className="h-32 animate-pulse rounded-2xl bg-surface-2" />
      ) : !preview ? (
        <div className="space-y-4 text-center">
          <h1 className="text-2xl font-medium tracking-[-0.03em]">Convite não encontrado</h1>
          <p className="text-muted">Confira se o link está completo ou peça um novo para quem convidou você.</p>
          <Link href="/" className="btn-secondary">Ir para o app</Link>
        </div>
      ) : !preview.valid ? (
        <div className="space-y-4 text-center">
          <h1 className="text-2xl font-medium tracking-[-0.03em]">Convite expirado</h1>
          <p className="text-muted">Este link para “{preview.household_name}” não vale mais. Peça um novo; cada link dura 7 dias.</p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="text-center">
            <p className="text-sm text-muted">Você foi convidado para</p>
            <h1 className="headline text-5xl">{preview.household_name}</h1>
            {preview.city && <p className="text-sm text-muted">{preview.city}</p>}
          </div>
          {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
          {signedIn ? (
            <button onClick={join} disabled={joining} className="btn-primary w-full">
              {joining ? "Entrando…" : "Entrar na casa"}
            </button>
          ) : (
            <div className="space-y-3">
              <Link href={`/login?modo=cadastro&next=${next}`} className="btn-primary w-full">Criar conta e entrar</Link>
              <Link href={`/login?next=${next}`} className="btn-secondary w-full">Já tenho conta</Link>
            </div>
          )}
        </div>
      )}
      </div>
    </main>
  );
}
