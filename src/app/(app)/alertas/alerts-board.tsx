"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Bell, BellOff, Cat, Share, ShoppingBasket, SquarePlus, X } from "lucide-react";
import { ALERTS_READ_EVENT } from "@/lib/use-unread-alerts";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { currentSubscription, disablePush, enablePush, PushError, pushSupport, type PushSupport } from "@/lib/push-client";
import type { Alert, AlertPrefs } from "@/lib/types";

const TZ = "America/Sao_Paulo";
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const timeText = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

function dayLabel(key: string) {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86400_000).toISOString());
  if (key === today) return "Hoje";
  if (key === yesterday) return "Ontem";
  const [y, m, d] = key.split("-");
  return `${d}/${m}${y === today.slice(0, 4) ? "" : `/${y}`}`;
}

const STYLE: Record<Alert["kind"], { bg: string; icon: React.ReactNode; label: string }> = {
  price_down: { bg: "bg-sage", icon: <ArrowDown className="size-4" aria-hidden />, label: "Queda de preço" },
  price_up: { bg: "bg-peach", icon: <ArrowUp className="size-4" aria-hidden />, label: "Alta de preço" },
  basket_down: { bg: "bg-sage", icon: <ShoppingBasket className="size-4" aria-hidden />, label: "Cesta do setor mais barata" },
  basket_up: { bg: "bg-peach", icon: <ShoppingBasket className="size-4" aria-hidden />, label: "Cesta do setor mais cara" },
  pet_due: { bg: "bg-lilac", icon: <Cat className="size-4" aria-hidden />, label: "Lembrete" },
  home_price_down: { bg: "bg-peach", icon: <ArrowDown className="size-4" aria-hidden />, label: "Casa: baixou de preço" },
  pet_overdue: { bg: "bg-lilac", icon: <Cat className="size-4" aria-hidden />, label: "Lembrete atrasado" },
};

export function AlertsBoard() {
  const { household } = useHousehold();
  return <Inner key={household.id} />;
}

function Inner() {
  const { household, role, user, reload } = useHousehold();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());
  // Momento da leitura anterior: o que chegou depois aparece como novo nesta visita
  const [readBefore, setReadBefore] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("alert_reads")
      .select("read_at")
      .eq("household_id", household.id)
      .maybeSingle()
      .then(async ({ data }) => {
        setReadBefore(data?.read_at ?? null);
        await supabase.rpc("mark_alerts_read", { p_household: household.id });
        window.dispatchEvent(new Event(ALERTS_READ_EVENT));
      });
  }, [household.id]);
  const isNew = (a: Alert) => readBefore !== undefined && (readBefore === null ? now - Date.parse(a.created_at) < 7 * 86400_000 : Date.parse(a.created_at) > Date.parse(readBefore));

  const load = useCallback(async () => {
    const { data, error } = await createClient()
      .from("alerts")
      .select("id, household_id, kind, title, body, url, pct, created_at")
      .eq("household_id", household.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) setError(ptError(error));
    else setAlerts((data ?? []) as Alert[]);
    setLoading(false);
  }, [household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const supabase = createClient();
    const ch = supabase
      .channel(`alerts:${household.id}:${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "alerts", filter: `household_id=eq.${household.id}` }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [household.id, load]);

  const groups = useMemo(() => {
    const m = new Map<string, Alert[]>();
    for (const a of alerts) {
      const k = dayKey(a.created_at);
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return [...m.entries()];
  }, [alerts]);

  const week = alerts.filter((a) => now - Date.parse(a.created_at) < 7 * 86400_000);
  const downs = week.filter((a) => a.kind.endsWith("_down")).length;
  const ups = week.filter((a) => a.kind.endsWith("_up")).length;
  const pets = week.filter((a) => a.kind.startsWith("pet")).length;

  async function remove(id: string) {
    setAlerts((a) => a.filter((x) => x.id !== id));
    const { error } = await createClient().from("alerts").delete().eq("id", id);
    if (error) {
      setError(ptError(error));
      load();
    }
  }

  return (
    <>
      <PageHeader title="Alertas" />
      <div className="mx-auto max-w-5xl space-y-3 px-4 md:px-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <section className="card flex flex-col justify-between gap-5 bg-lime p-5 text-foreground lg:col-span-3 md:p-6" aria-label="Resumo dos alertas">
            <p className="flex items-center gap-2 text-sm">
              <span className="size-1.5 rounded-full bg-[#141414]" aria-hidden /> Últimos 7 dias
            </p>
            <p className="headline text-5xl md:text-6xl">
              {week.length} <span className="text-foreground/55">{week.length === 1 ? "alerta" : "alertas"}</span>
            </p>
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="chip border-[#141414]/15">{downs} {downs === 1 ? "queda" : "quedas"}</span>
              <span className="chip border-[#141414]/15">{ups} {ups === 1 ? "alta" : "altas"}</span>
              <span className="chip border-[#141414]/15">{pets} do Salem</span>
            </div>
          </section>
          <DeviceCard className="lg:col-span-2" />
        </div>

        <Settings householdId={household.id} userId={user.id} isOwner={role === "owner"} threshold={household.alert_threshold ?? 5} onThreshold={reload} />

        {error && (
          <p role="alert" className="rounded-2xl bg-peach p-3 text-sm" onClick={() => setError("")}>
            {error}
          </p>
        )}

        {loading ? (
          <div className="h-32 animate-pulse rounded-[28px] bg-surface" />
        ) : alerts.length === 0 ? (
          <div className="card space-y-2 p-6">
            <p className="text-lg font-medium tracking-[-0.02em]">Nenhum alerta ainda</p>
            <p className="text-sm text-muted">
              Aparecem aqui quedas e altas de {String(household.alert_threshold ?? 5).replace(".", ",")}% ou mais em relação ao preço que vocês pagaram, nos itens com
              preço monitorado, quando a soma de um setor inteiro muda nessa proporção, e os lembretes do Salem.
            </p>
          </div>
        ) : (
          groups.map(([day, list]) => (
            <section key={day} className="card p-2" aria-label={dayLabel(day)}>
              <h2 className="px-3 pt-3 pb-2 text-lg font-medium tracking-[-0.02em]">{dayLabel(day)}</h2>
              <ul>
                {list.map((a) => (
                  <li key={a.id} className="flex items-start gap-1 rounded-2xl hover:bg-surface-2" data-testid="alert">
                    <Link href={a.url} className="flex min-h-14 flex-1 items-start gap-3 px-3 py-2.5">
                      <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-foreground ${STYLE[a.kind].bg}`} title={STYLE[a.kind].label}>
                        {STYLE[a.kind].icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 font-medium">
                          {isNew(a) && <span className="size-2 shrink-0 rounded-full bg-up" aria-hidden />}
                          {a.title}
                          {isNew(a) && <span className="sr-only">(novo)</span>}
                        </span>
                        <span className="block text-sm text-muted">{a.body}</span>
                      </span>
                      <span className="shrink-0 pt-0.5 text-xs text-muted">{timeText(a.created_at)}</span>
                    </Link>
                    <button onClick={() => remove(a.id)} className="btn-ghost size-11 shrink-0 px-0 text-muted" aria-label={`Apagar alerta ${a.title}`}>
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </>
  );
}

function DeviceCard({ className = "" }: { className?: string }) {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const s = pushSupport();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- só existe no navegador
    setSupport(s);
    if (s === "ok") currentSubscription().then((sub) => setOn(!!sub && Notification.permission === "granted"));
  }, []);

  async function turnOn() {
    setBusy(true);
    setMsg("");
    try {
      await enablePush();
      setOn(true);
      const { data } = await createClient().functions.invoke("alertas", { body: { action: "test" } });
      setMsg(data?.sent ? "Pronto. Mandamos um aviso de teste." : "Avisos ligados.");
    } catch (e) {
      setMsg(e instanceof PushError ? e.message : "Não deu para ligar os avisos. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    await disablePush().catch(() => {});
    setOn(false);
    setMsg("Avisos desligados neste aparelho.");
    setBusy(false);
  }

  async function sendTest() {
    setBusy(true);
    const { data, error } = await createClient().functions.invoke("alertas", { body: { action: "test" } });
    setMsg(error || !data?.sent ? "O aviso não chegou ao aparelho. Desligue e ligue de novo." : "Aviso de teste enviado.");
    setBusy(false);
  }

  return (
    <section className={`card flex flex-col gap-3 p-5 ${className}`} aria-label="Avisos neste aparelho" data-testid="device-card">
      <p className="flex items-center gap-2 text-lg font-medium tracking-[-0.02em]">
        {on ? <Bell className="size-5" aria-hidden /> : <BellOff className="size-5" aria-hidden />} Avisos neste aparelho
      </p>
      {support === null ? null : support === "ios-browser" ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted">No iPhone, os avisos só funcionam com o Hestia na Tela de Início:</p>
          <ol className="space-y-1.5">
            <li className="flex items-center gap-2">
              <span className="chip size-7 justify-center px-0">1</span> Toque em <Share className="size-4" aria-label="Compartilhar" /> no Safari
            </li>
            <li className="flex items-center gap-2">
              <span className="chip size-7 justify-center px-0">2</span> Escolha <SquarePlus className="size-4" aria-hidden /> Adicionar à Tela de Início
            </li>
            <li className="flex items-center gap-2">
              <span className="chip size-7 justify-center px-0">3</span> Abra o Hestia pelo ícone e volte aqui
            </li>
          </ol>
        </div>
      ) : support === "unsupported" ? (
        <p className="text-sm text-muted">Este navegador não recebe avisos. Use o Safari no iPhone (pela Tela de Início), o Chrome ou o Edge.</p>
      ) : on ? (
        <>
          <p className="text-sm text-muted">Ligados. Os avisos chegam entre 8h e 21h.</p>
          <div className="flex gap-2">
            <button onClick={sendTest} disabled={busy} className="btn-secondary flex-1">Enviar teste</button>
            <button onClick={turnOff} disabled={busy} className="btn-ghost flex-1">Desligar</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">Receba quedas e altas de preço e os lembretes do Salem, mesmo com o app fechado.</p>
          <button onClick={turnOn} disabled={busy} className="btn-primary">{busy ? "Ligando…" : "Ligar avisos"}</button>
        </>
      )}
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </section>
  );
}

const THRESHOLDS = [5, 10, 15, 20];

function Settings({
  householdId,
  userId,
  isOwner,
  threshold,
  onThreshold,
}: {
  householdId: string;
  userId: string;
  isOwner: boolean;
  threshold: number;
  onThreshold: () => Promise<void>;
}) {
  const [prefs, setPrefs] = useState<AlertPrefs | null>(null);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(Number(threshold));

  useEffect(() => {
    createClient()
      .from("alert_prefs")
      .select("*")
      .eq("household_id", householdId)
      .eq("user_id", userId)
      .maybeSingle()
      .then(({ data }) => setPrefs((data as AlertPrefs) ?? { user_id: userId, household_id: householdId, price: true, pet: true }));
  }, [householdId, userId]);

  async function toggle(field: "price" | "pet") {
    if (!prefs) return;
    const next = { ...prefs, [field]: !prefs[field] };
    setPrefs(next);
    const { error } = await createClient().from("alert_prefs").upsert({ household_id: householdId, user_id: userId, price: next.price, pet: next.pet });
    if (error) {
      setError(ptError(error));
      setPrefs(prefs);
    }
  }

  async function pick(v: number) {
    const before = limit;
    setLimit(v);
    const { error } = await createClient().rpc("set_alert_threshold", { p_household: householdId, p_threshold: v });
    if (error) {
      setError(ptError(error));
      setLimit(before);
    } else onThreshold();
  }

  return (
    <section className="card grid grid-cols-1 gap-4 p-5 lg:grid-cols-2 md:p-6" aria-label="O que avisar">
      <div className="space-y-2">
        <p className="text-sm font-medium">O que avisar você</p>
        {(
          [
            ["price", "Quedas e altas de preço"],
            ["pet", "Lembretes do Salem"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex min-h-11 items-center justify-between gap-3">
            <span>{label}</span>
            <input type="checkbox" role="switch" className="size-5 accent-[var(--foreground)]" checked={prefs?.[k] ?? true} disabled={!prefs} onChange={() => toggle(k)} />
          </label>
        ))}
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Avisar a partir de</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Variação mínima">
          {THRESHOLDS.map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={limit === v}
              disabled={!isOwner}
              onClick={() => pick(v)}
              className={`chip min-h-10 px-4 ${limit === v ? "border-transparent bg-[#141414] text-white" : ""}`}
            >
              {v}%
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">
          {isOwner ? "Vale para a casa toda. Compara o preço atual com o último preço pago." : "Só quem criou a casa muda este limite."}
        </p>
      </div>
      {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm lg:col-span-2">{error}</p>}
    </section>
  );
}
