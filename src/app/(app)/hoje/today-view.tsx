"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, Cat, ChefHat, Home, Plus, ShoppingCart } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatBRL } from "@/lib/format";
import { relativeDays, todaySP } from "@/lib/dates";
import { kindLabel } from "@/lib/pets";
import { plural } from "@/lib/today";
import { buildDay, type DayMeal, type Routine } from "@/lib/tasks";
import type { Alert, Meal, PetReminder } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { PageHeader } from "@/components/page-header";
import { useLists } from "../mercado/use-lists";
import { DayCard, Entry, entryKey, NextCard, useClock } from "./day-card";
import { HojeTabs, LoadError, NoticeBar } from "./parts";
import { RoutineSheet, TaskSheet, type Draft } from "./task-editor";
import { useTasks } from "./use-tasks";

type HomeSummary = { open: number; total: number };
type Around = { day: string; alerts: Alert[]; home: HomeSummary; meals: DayMeal[]; pets: PetReminder[] };

/** Linha do dia: tarefas, rotinas e cardápio por período; ao lado, o que não tem hora, as compras e os alertas. */
export function TodayView() {
  const { household } = useHousehold();
  return <TodayInner key={household.id} />;
}

function TodayInner() {
  const { household } = useHousehold();
  const lists = useLists(household.id);
  const api = useTasks(household.id);
  const [around, setAround] = useState<Around | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [routine, setRoutine] = useState<Routine | null>(null);
  // O relógio redesenha a tela: à meia-noite, o dia vira sozinho
  useClock();
  const today = todaySP();

  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    (async () => {
      const [a, h, m, p] = await Promise.all([
        supabase.from("alerts").select("id, household_id, kind, title, body, url, pct, created_at").eq("household_id", household.id).order("created_at", { ascending: false }).limit(3),
        supabase.from("home_items").select("estimated_price").eq("household_id", household.id).eq("status", "a_comprar"),
        supabase.from("meal_plans").select("id, meal, recipe_id, recipe:recipes(title)").eq("household_id", household.id).eq("day", today),
        supabase.from("pet_reminders").select("*").eq("household_id", household.id).eq("due", true).order("next_date"),
      ]);
      if (!alive) return;
      const rows = (h.data ?? []) as { estimated_price: number | null }[];
      const meals = (m.data ?? []) as unknown as { id: string; meal: Meal; recipe_id: string; recipe: { title: string } | null }[];
      setAround({
        day: today,
        alerts: (a.data ?? []) as Alert[],
        home: { open: rows.length, total: rows.reduce((s, r) => s + Number(r.estimated_price ?? 0), 0) },
        meals: meals.map((x) => ({ id: x.id, meal: x.meal, recipe_id: x.recipe_id, title: x.recipe?.title ?? "Receita" })),
        pets: (p.data ?? []) as PetReminder[],
      });
    })();
    return () => {
      alive = false;
    };
  }, [household.id, today]);

  const { data } = api;
  const day = useMemo(
    () => data && buildDay(data.tasks, data.routines, data.completions, around?.day === today ? around.meals : [], today),
    [data, around, today],
  );
  const active = lists.active;
  const c = active ? lists.counts.get(active.id) : undefined;
  const toBuy = (c?.total ?? 0) - (c?.checked ?? 0);
  const home = around?.home;
  const shared = data && { api, data, today, onEdit: setDraft };

  return (
    <>
      <PageHeader title="Hoje">
        {data && <button className="btn-primary max-md:size-11 max-md:px-0" onClick={() => setDraft({})}><Plus className="size-4" aria-hidden /><span className="max-md:sr-only">Nova tarefa</span></button>}
      </PageHeader>
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        <HojeTabs />
        <LoadError api={api} />
        <NoticeBar api={api} />
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-4">
            {day && shared ? <DayCard day={day} onEditRoutine={setRoutine} {...shared} /> : !api.error && <div className="card h-96 animate-pulse" aria-busy="true" />}
            {data && data.tasks.length === 0 && (
              <Link href="/hoje/tarefas" className="card flex items-center gap-3 p-5">
                <span className="flex-1"><span className="block font-medium">Comece pelas tarefas da casa</span><span className="block text-sm text-muted">Elas aparecem aqui no dia certo, com a vez de cada um.</span></span>
                <ArrowRight className="size-4.5 shrink-0" aria-hidden />
              </Link>
            )}
          </div>

          <div className="space-y-4">
            {day?.next && data && <NextCard next={day.next} api={api} data={data} />}
            {day && shared && (day.untimed.length > 0 || !!around?.pets.length) && (
              <section className="card px-5 pt-5 pb-3" aria-label="Sem horário">
                <h2 className="mb-1 text-lg font-medium tracking-[-0.02em]">Sem horário</h2>
                {day.untimed.map((e) => <Entry key={entryKey(e)} entry={e} untimed onEditRoutine={setRoutine} {...shared} />)}
                {around?.pets.map((p) => (
                  <Link key={p.event_id} href="/salem" className="flex min-h-14 items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{p.title || kindLabel(p.kind)}</span>
                      <span className={`block text-sm ${p.overdue ? "font-medium text-danger" : "text-muted"}`}>{p.pet_name}, {p.overdue ? "venceu" : "vence"} {relativeDays(p.next_date, today)}</span>
                    </span>
                    <Cat className="size-5 shrink-0" aria-hidden />
                  </Link>
                ))}
                {day.untimed.length > 0 && <p className="py-2 text-sm text-muted">Toque na tarefa para dar um horário.</p>}
              </section>
            )}

            <div className="grid grid-cols-2 gap-4">
              <Link href="/mercado" className="card flex flex-col gap-2 bg-sage p-4 transition hover:opacity-95" aria-label="Abrir a lista do Mercado">
                <ShoppingCart className="size-5" aria-hidden />
                <span className="text-2xl font-medium tracking-[-0.03em]">{active ? plural(toBuy, "item", "itens") : "…"}</span>
                <span className="text-sm break-words">{active?.name ?? "Mercado"}{(c?.checked ?? 0) > 0 ? `, ${c!.checked} no carrinho` : ""}</span>
              </Link>
              <Link href="/casa" className="card flex flex-col gap-2 bg-peach p-4 transition hover:opacity-95" aria-label="Abrir as compras da casa">
                <Home className="size-5" aria-hidden />
                <span className="text-2xl font-medium tracking-[-0.03em]">{home ? plural(home.open, "item", "itens") : "…"}</span>
                <span className="text-sm break-words">Para a casa{home && home.total > 0 ? `, ${formatBRL(home.total)}` : ""}</span>
              </Link>
            </div>

            <section className="card p-2" aria-label="Alertas recentes">
              <h2 className="flex items-center gap-2 px-3 pt-3 pb-2 text-lg font-medium tracking-[-0.02em]">
                <Bell className="size-4" aria-hidden /> <span className="flex-1">Alertas</span>
                <Link href="/alertas" className="text-sm font-normal text-muted underline-offset-4 hover:underline">Ver todos</Link>
              </h2>
              {!around ? (
                <div className="m-3 h-16 animate-pulse rounded-2xl bg-surface-2" />
              ) : around.alerts.length === 0 ? (
                <p className="px-3 pb-4 text-sm text-muted">Nada de novo: nenhum preço mudou e nenhum cuidado do Salem está para vencer.</p>
              ) : (
                <ul>
                  {around.alerts.map((a) => (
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

            <nav className="grid gap-2" aria-label="Atalhos">
              <Link href="/receitas/nova" className="chip min-h-12 justify-center bg-surface"><ChefHat className="size-4" aria-hidden /> Nova receita</Link>
              <Link href="/salem" className="chip min-h-12 justify-center bg-surface"><Cat className="size-4" aria-hidden /> Cuidados do Salem</Link>
              <Link href="/mercado/precos" className="chip min-h-12 justify-center bg-surface">Preços monitorados</Link>
            </nav>
          </div>
        </div>
      </div>
      {data && <TaskSheet draft={draft} householdId={household.id} data={data} onSaved={api.load} onClose={() => setDraft(null)} />}
      <RoutineSheet routine={routine} onSaved={api.load} onClose={() => setRoutine(null)} />
    </>
  );
}
