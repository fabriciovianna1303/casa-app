"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, ChefHat, Cat, Home, ShoppingCart } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatBRL } from "@/lib/format";
import { greeting, longDate, plural } from "@/lib/today";
import type { Alert } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { useLists } from "../mercado/use-lists";

type HomeSummary = { open: number; total: number };

/** Resumo do dia: o que falta comprar, o que mudou nos preços e nos cuidados do Salem, e atalhos. */
export function TodayView() {
  const { household } = useHousehold();
  return <TodayInner key={household.id} />;
}

function TodayInner() {
  const { household } = useHousehold();
  const lists = useLists(household.id);
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [home, setHome] = useState<HomeSummary | null>(null);
  const now = new Date();

  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    (async () => {
      const [a, h] = await Promise.all([
        supabase.from("alerts").select("id, household_id, kind, title, body, url, pct, created_at").eq("household_id", household.id).order("created_at", { ascending: false }).limit(3),
        supabase.from("home_items").select("estimated_price").eq("household_id", household.id).eq("status", "a_comprar"),
      ]);
      if (!alive) return;
      setAlerts(a.error ? [] : ((a.data ?? []) as Alert[]));
      const rows = (h.data ?? []) as { estimated_price: number | null }[];
      setHome({ open: rows.length, total: rows.reduce((s, r) => s + Number(r.estimated_price ?? 0), 0) });
    })();
    return () => {
      alive = false;
    };
  }, [household.id]);

  const active = lists.active;
  const c = active ? lists.counts.get(active.id) : undefined;
  const toBuy = (c?.total ?? 0) - (c?.checked ?? 0);

  return (
    <>
      <PageHeader title="Hoje" />
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        <section className="card bg-slate p-5 md:p-6" aria-label="Resumo do dia">
          <p className="text-sm text-foreground/70">{longDate(now)}</p>
          <p className="headline mt-2 text-4xl md:text-5xl">
            {greeting(now)}<span className="text-foreground/55">, {household.name}.</span>
          </p>
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Link href="/mercado" className="card flex flex-col justify-between gap-4 bg-sage p-5 transition hover:opacity-95" aria-label="Abrir a lista do Mercado">
            <p className="flex items-center gap-2 text-sm"><ShoppingCart className="size-4" aria-hidden /> {active?.name ?? "Mercado"}</p>
            <p className="headline text-4xl">
              {active ? toBuy : "…"} <span className="text-foreground/55">{toBuy === 1 ? "item" : "itens"} a comprar</span>
            </p>
            <p className="flex items-center gap-1 text-sm">{(c?.checked ?? 0) > 0 ? `${c!.checked} já no carrinho · ` : ""}Abrir lista <ArrowRight className="size-4" aria-hidden /></p>
          </Link>

          <Link href="/casa" className="card flex flex-col justify-between gap-4 bg-peach p-5 transition hover:opacity-95" aria-label="Abrir as compras da casa">
            <p className="flex items-center gap-2 text-sm"><Home className="size-4" aria-hidden /> Compras da casa</p>
            <p className="headline text-4xl">
              {home ? plural(home.open, "item", "itens") : "…"} <span className="text-foreground/55">{home && home.total > 0 ? `· ${formatBRL(home.total)}` : "a comprar"}</span>
            </p>
            <p className="flex items-center gap-1 text-sm">Ver por cômodo <ArrowRight className="size-4" aria-hidden /></p>
          </Link>
        </div>

        <section className="card p-2" aria-label="Alertas recentes">
          <h2 className="flex items-center gap-2 px-3 pt-3 pb-2 text-lg font-medium tracking-[-0.02em]">
            <Bell className="size-4" aria-hidden /> <span className="flex-1">Alertas</span>
            <Link href="/alertas" className="text-sm font-normal text-muted underline-offset-4 hover:underline">Ver todos</Link>
          </h2>
          {alerts === null ? (
            <div className="m-3 h-16 animate-pulse rounded-2xl bg-surface-2" />
          ) : alerts.length === 0 ? (
            <p className="px-3 pb-4 text-sm text-muted">Nada de novo: nenhum preço mudou e nenhum cuidado do Salem está para vencer.</p>
          ) : (
            <ul>
              {alerts.map((a) => (
                <li key={a.id}>
                  <Link href={a.url || "/alertas"} className="block rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                    <span className="block">{a.title}</span>
                    <span className="block text-sm text-muted">{a.body}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <nav className="grid grid-cols-2 gap-2 lg:grid-cols-3" aria-label="Atalhos">
          <Link href="/receitas/nova" className="chip min-h-12 justify-center bg-surface"><ChefHat className="size-4" aria-hidden /> Nova receita</Link>
          <Link href="/salem" className="chip min-h-12 justify-center bg-surface"><Cat className="size-4" aria-hidden /> Cuidados do Salem</Link>
          <Link href="/mercado/precos" className="chip col-span-2 min-h-12 justify-center bg-surface lg:col-span-1">Preços monitorados</Link>
        </nav>
      </div>
    </>
  );
}
