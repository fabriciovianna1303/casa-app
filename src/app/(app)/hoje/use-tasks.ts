"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { todaySP } from "@/lib/dates";
import { weekStart } from "@/lib/recipes/week";
import { dueLabel, type Completion, type Person, type Routine, type Task } from "@/lib/tasks";
import type { Room } from "@/lib/types";

export type TasksData = { tasks: Task[]; routines: Routine[]; rooms: Room[]; people: Person[]; completions: Completion[] };
export type Notice = { text: string; undo: string | null };

/** Tarefas da casa, com o histórico desta semana. Recarrega ao voltar para o app: outra pessoa pode ter concluído algo. */
export function useTasks(householdId: string) {
  const [data, setData] = useState<TasksData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const monday = weekStart(todaySP());
    const [t, r, o, m, c] = await Promise.all([
      // Das que não se repetem, só as abertas e as feitas nesta semana
      supabase.from("tasks").select("*").eq("household_id", householdId).or(`done_at.is.null,done_at.gte.${monday}`).order("due_on"),
      supabase.from("routines").select("id, household_id, name, start_time").eq("household_id", householdId).order("start_time"),
      supabase.from("rooms").select("*").eq("household_id", householdId).order("position"),
      supabase.from("members").select("user_id, profile:profiles(display_name)").eq("household_id", householdId).order("created_at"),
      supabase.from("task_completions").select("id, task_id, done_by, done_on, created_at").eq("household_id", householdId).gte("done_on", monday).order("created_at"),
    ]);
    const failed = t.error ?? r.error ?? o.error ?? m.error ?? c.error;
    if (failed) return setError(ptError(failed));
    const members = (m.data ?? []) as unknown as { user_id: string; profile: { display_name: string | null } | null }[];
    setError("");
    setData({
      tasks: (t.data ?? []) as Task[],
      routines: (r.data ?? []) as Routine[],
      rooms: (o.data ?? []) as Room[],
      people: members.map((x) => ({ id: x.user_id, name: x.profile?.display_name?.trim().split(/\s+/)[0] || "Sem nome" })),
      completions: (c.data ?? []) as Completion[],
    });
  }, [householdId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const people = data?.people;
  return useMemo(() => {
    async function run(id: string, call: () => Promise<Notice | null>) {
      setBusy(id);
      setNotice(null);
      try {
        setNotice(await call());
      } catch (e) {
        setNotice({ text: ptError(e), undo: null });
      }
      await load();
      setBusy(null);
    }
    return {
      data, error, notice, busy, load, setNotice,
      complete: (task: Task) =>
        run(task.id, async () => {
          const { data: r, error } = await createClient().rpc("complete_task", { p_task: task.id, p_due: task.due_on });
          if (error) throw error;
          const res = r as { completion: string; next_due: string | null; turn_user: string | null };
          const who = people?.find((p) => p.id === res.turn_user)?.name;
          const next = res.next_due ? ` Próxima vez: ${dueLabel(res.next_due, todaySP()).toLowerCase()}${who ? `, com ${who}` : ""}.` : "";
          return { text: `“${task.name}” concluída.${next}`, undo: res.completion };
        }),
      undo: (completion: string) =>
        run(completion, async () => {
          const { error } = await createClient().rpc("undo_task_completion", { p_completion: completion });
          if (error) throw error;
          return null;
        }),
    };
  }, [data, error, notice, busy, load, people]);
}

export type TasksApi = ReturnType<typeof useTasks>;
