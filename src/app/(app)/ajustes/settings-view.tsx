"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Copy, LogOut, Share2, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { clearLocalData } from "@/lib/offline-list";
import { ptError } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { useHousehold } from "@/components/household-provider";
import { useToast } from "@/components/toast";
import { PageHeader } from "@/components/page-header";
import { IfoodStores, useIfoodStores } from "@/components/ifood-stores";
import { Sheet } from "@/components/sheet";
import { StorePicker } from "@/components/store-picker";
import { InstallHelp } from "@/components/install-help";
import type { Invite, Role } from "@/lib/types";

type MemberRow = { user_id: string; role: Role; profile: { display_name: string | null } | null };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="px-1 text-xl font-medium tracking-[-0.03em]">{title}</h2>
      {children}
    </section>
  );
}

export function SettingsView() {
  const { household } = useHousehold();
  return <Settings key={household.id} />;
}

function IfoodSettings({ householdId }: { householdId: string }) {
  return <IfoodStores ifood={useIfoodStores(householdId)} />;
}

function Settings() {
  const router = useRouter();
  const { user, household, role, memberships, switchHousehold, reload } = useHousehold();
  const isOwner = role === "owner";
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [ifoodOpen, setIfoodOpen] = useState(false);
  const [name, setName] = useState(household.name);
  const [city, setCity] = useState(household.city ?? "");
  const [cep, setCep] = useState(household.cep ?? "");
  const { show } = useToast();
  const fail = (text: string) => show({ tone: "erro", text });

  const load = useCallback(async () => {
    const supabase = createClient();
    const [m, i] = await Promise.all([
      supabase.from("members").select("user_id, role, profile:profiles(display_name)").eq("household_id", household.id).order("created_at"),
      supabase
        .from("invites")
        .select("*")
        .eq("household_id", household.id)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }),
    ]);
    setMembers((m.data ?? []) as unknown as MemberRow[]);
    setInvites((i.data ?? []) as Invite[]);
  }, [household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load]);

  const inviteUrl = (t: string) => `${window.location.origin}/convite/${t}`;

  async function createInvite() {
    const { data, error } = await createClient()
      .from("invites")
      .insert({ household_id: household.id })
      .select()
      .single();
    if (error) return fail(ptError(error));
    await load();
    shareInvite(data as Invite);
  }

  async function shareInvite(inv: Invite) {
    const url = inviteUrl(inv.token);
    const text = `Entre na nossa casa no app Hestia: ${url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Convite para ${household.name}`, text, url });
        return;
      } catch {
        /* cancelado: copia abaixo */
      }
    }
    await navigator.clipboard?.writeText(url);
    show("Link copiado. Cole no WhatsApp ou iMessage.");
  }

  async function revokeInvite(id: string) {
    const { error } = await createClient().from("invites").update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (error) fail(ptError(error));
    else show("Convite cancelado");
    load();
  }

  async function saveHousehold(e: React.FormEvent) {
    e.preventDefault();
    const digits = cep.replace(/\D/g, "");
    if (digits && digits.length !== 8) return fail("O CEP precisa ter 8 números.");
    const { error } = await createClient()
      .from("households")
      .update({ name: name.trim(), city: city.trim() || null, cep: digits || null })
      .eq("id", household.id);
    if (error) return fail(ptError(error));
    show("Casa atualizada");
    reload();
  }

  async function removeMember(userId: string) {
    const self = userId === user.id;
    if (!confirm(self ? "Sair desta casa?" : "Remover esta pessoa da casa?")) return;
    const { error } = await createClient().from("members").delete().eq("household_id", household.id).eq("user_id", userId);
    if (error) return fail(ptError(error));
    if (self) {
      await reload();
      router.replace("/mercado");
    } else {
      show("Pessoa removida");
      load();
    }
  }

  async function exportData() {
    const { data, error } = await createClient().rpc("export_household", { p_household: household.id });
    if (error) return fail(ptError(error));
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `casa-${household.name.toLowerCase().replace(/\W+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function deleteHousehold() {
    if (!confirm(`Excluir “${household.name}” e tudo o que tem nela? Não dá para desfazer.`)) return;
    const { error } = await createClient().from("households").delete().eq("id", household.id);
    if (error) return fail(ptError(error));
    try { localStorage.removeItem("casa:household"); } catch {}
    window.location.href = "/mercado";
  }

  async function deleteAccount() {
    if (!confirm("Excluir sua conta? Casas em que você é o único dono serão apagadas junto. Não dá para desfazer.")) return;
    const supabase = createClient();
    const { error } = await supabase.rpc("delete_my_account");
    if (error) return fail(ptError(error));
    await supabase.auth.signOut();
    clearLocalData();
    window.location.href = "/login";
  }

  return (
    <>
      <PageHeader title="Ajustes" />
      <div className="mx-auto max-w-2xl space-y-8 px-4 pt-1 pb-6 md:px-6">
        {memberships.length > 1 && (
          <Section title="Casa atual">
            <select className="input" value={household.id} onChange={(e) => switchHousehold(e.target.value)} aria-label="Trocar de casa">
              {memberships.map((m) => <option key={m.household.id} value={m.household.id}>{m.household.name}</option>)}
            </select>
          </Section>
        )}

        <Section title="Pessoas da casa">
          <ul className="card divide-y divide-border px-1">
            {members.map((m) => (
              <li key={m.user_id} className="flex min-h-14 items-center gap-3 px-4">
                <span className="flex-1">
                  {m.profile?.display_name ?? "Sem nome"}
                  {m.user_id === user.id && <span className="text-muted"> (você)</span>}
                  <span className="block text-xs text-muted">{m.role === "owner" ? "Dono" : "Membro"}</span>
                </span>
                {(isOwner && m.user_id !== user.id) || (m.user_id === user.id && !isOwner) ? (
                  <button onClick={() => removeMember(m.user_id)} className="btn-ghost text-danger">
                    {m.user_id === user.id ? "Sair" : "Remover"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          <button onClick={createInvite} className="btn-primary w-full"><Share2 className="size-4" aria-hidden /> Gerar link de convite</button>
          {invites.length > 0 && (
            <ul className="space-y-2">
              {invites.map((inv) => (
                <li key={inv.id} className="card flex items-center gap-2 p-3 text-sm">
                  <span className="flex-1 text-muted">Link ativo até {formatDate(inv.expires_at)}</span>
                  <button onClick={() => shareInvite(inv)} className="btn-icon" aria-label="Compartilhar link"><Copy className="size-4" /></button>
                  <button onClick={() => revokeInvite(inv.id)} className="btn-ghost text-danger">Cancelar</button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Supermercados">
          <div className="card p-4">
            <StorePicker householdId={household.id} city={household.city} cep={household.cep} canEdit={isOwner} />
          </div>
          <button type="button" onClick={() => setIfoodOpen(true)} className="btn-secondary min-h-12 w-full" data-testid="ifood-settings">Mercados do iFood</button>
        </Section>

        <Section title="Dados da casa">
          <form onSubmit={saveHousehold} className="card space-y-4 p-5">
            <div>
              <label htmlFor="n" className="label">Nome</label>
              <input id="n" className="input" value={name} onChange={(e) => setName(e.target.value)} disabled={!isOwner} required />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
              <div>
                <label htmlFor="c" className="label">Cidade</label>
                <input id="c" className="input" value={city} onChange={(e) => setCity(e.target.value)} disabled={!isOwner} />
              </div>
              <div>
                <label htmlFor="cep" className="label">CEP</label>
                <input id="cep" className="input" inputMode="numeric" value={cep} onChange={(e) => setCep(e.target.value)} disabled={!isOwner} />
              </div>
            </div>
            {isOwner && <button className="btn-primary min-h-12 w-full">Salvar</button>}
          </form>
        </Section>

        <Section title="Instalar no celular">
          <InstallHelp />
        </Section>

        <Section title="Conta">
          <div className="card divide-y divide-border px-1">
            <p className="px-4 py-3 text-sm text-muted">{user.email}</p>
            <Link href="/onboarding" className="flex min-h-12 items-center px-4 text-sm">Criar outra casa</Link>
            <button onClick={exportData} className="flex min-h-12 w-full items-center px-4 text-left text-sm">Exportar dados da casa (JSON)</button>
            <form action="/auth/sair" method="post" onSubmit={clearLocalData}>
              <button className="flex min-h-12 w-full items-center gap-2 px-4 text-left text-sm"><LogOut className="size-4" aria-hidden /> Sair</button>
            </form>
          </div>
          <div className="card divide-y divide-border px-1">
            {isOwner && (
              <button onClick={deleteHousehold} className="flex min-h-12 w-full items-center gap-2 px-4 text-left text-sm text-danger">
                <Trash2 className="size-4" aria-hidden /> Excluir esta casa
              </button>
            )}
            <button onClick={deleteAccount} className="flex min-h-12 w-full items-center gap-2 px-4 text-left text-sm text-danger">
              <Trash2 className="size-4" aria-hidden /> Excluir minha conta
            </button>
          </div>
          <p className="px-1 text-xs text-muted">
            <Link href="/termos" className="underline">Termos de uso</Link> · <Link href="/privacidade" className="underline">Privacidade</Link>
          </p>
        </Section>
      </div>
      <Sheet open={ifoodOpen} title="Mercados do iFood" onClose={() => setIfoodOpen(false)}>
        {ifoodOpen && <IfoodSettings householdId={household.id} />}
      </Sheet>
    </>
  );
}
