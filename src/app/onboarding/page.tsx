"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { rememberHousehold } from "@/components/household-provider";
import { StorePicker } from "@/components/store-picker";
import { InstallHelp } from "@/components/install-help";

type Step = 1 | 2 | 3;

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Sorocaba");
  const [cep, setCep] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => {
      if (!data.user) router.replace("/login?next=/onboarding");
    });
  }, [router]);

  async function createHousehold(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const digits = cep.replace(/\D/g, "");
    if (digits && digits.length !== 8) return setError("O CEP precisa ter 8 números.");
    setLoading(true);
    const { data, error } = await createClient().rpc("create_household", {
      p_name: name,
      p_city: city,
      p_cep: digits || null,
    });
    setLoading(false);
    if (error) return setError(ptError(error));
    rememberHousehold(data as string);
    setHouseholdId(data as string);
    setStep(2);
  }

  function openInvite() {
    const match = inviteLink.match(/convite\/([a-f0-9]{16,})/i) ?? inviteLink.trim().match(/^([a-f0-9]{16,})$/i);
    if (!match) return setError("Cole o link de convite completo que você recebeu.");
    router.push(`/convite/${match[1]}`);
  }

  return (
    <main className="pt-safe mx-auto min-h-dvh w-full max-w-md px-4 py-8">
      <ol className="mb-8 flex gap-2" aria-label={`Passo ${step} de 3`}>
        {[1, 2, 3].map((n) => (
          <li key={n} className={`h-2 flex-1 rounded-full ${n <= step ? "bg-accent" : "bg-foreground/10"}`} />
        ))}
      </ol>

      {step === 1 && (
        <div className="space-y-8">
          <div>
            <h1 className="headline text-4xl">Crie a sua casa</h1>
            <p className="text-muted">Tudo no app fica dentro da casa: lista, receitas, compras e o pet. Depois você convida quem mora com você.</p>
          </div>
          <form onSubmit={createHousehold} className="card space-y-4 p-5">
            <div>
              <label htmlFor="hname" className="label">Nome da casa</label>
              <input id="hname" className="input" placeholder="Ex.: Casa do Fabrício e da Ana" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
            </div>
            <div className="grid grid-cols-[1fr_9rem] gap-3">
              <div>
                <label htmlFor="city" className="label">Cidade</label>
                <input id="city" className="input" value={city} onChange={(e) => setCity(e.target.value)} required />
              </div>
              <div>
                <label htmlFor="cep" className="label">CEP</label>
                <input id="cep" className="input" inputMode="numeric" placeholder="00000-000" value={cep} onChange={(e) => setCep(e.target.value)} />
              </div>
            </div>
            <p className="text-xs text-muted">Cidade e CEP servem para buscar preços nos supermercados da sua região.</p>
            {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
            <button type="submit" disabled={loading} className="btn-primary w-full">{loading ? "Criando…" : "Criar casa"}</button>
          </form>

          <div className="card space-y-3 bg-lime p-5">
            <p className="font-medium">Recebeu um convite?</p>
            <input className="input" placeholder="Cole aqui o link do convite" value={inviteLink} onChange={(e) => setInviteLink(e.target.value)} aria-label="Link do convite" />
            <button type="button" onClick={openInvite} className="btn-secondary w-full">Entrar na casa</button>
          </div>
        </div>
      )}

      {step === 2 && householdId && (
        <div className="space-y-6">
          <div>
            <h1 className="headline text-4xl">Onde vocês compram?</h1>
            <p className="text-muted">Escolha os supermercados. Só eles aparecem nos preços. Dá para mudar depois em Ajustes.</p>
          </div>
          <StorePicker householdId={householdId} city={city} cep={cep} canEdit onSaved={() => setStep(3)} />
          <button onClick={() => setStep(3)} className="btn-ghost w-full">Pular por agora</button>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6">
          <div>
            <h1 className="headline text-4xl">Coloque o Hestia na tela inicial</h1>
            <p className="text-muted">Assim ele abre como app e, no iPhone, pode receber os alertas de preço e os lembretes do Salem.</p>
          </div>
          <InstallHelp />
          <p className="text-sm text-muted">Para convidar quem mora com você, abra Ajustes e toque em “Gerar link de convite”.</p>
          <button onClick={() => { router.replace("/mercado"); router.refresh(); }} className="btn-primary w-full">Começar a usar</button>
        </div>
      )}
    </main>
  );
}
