"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, Undo2 } from "lucide-react";
import type { Person } from "@/lib/tasks";
import type { TasksApi } from "./use-tasks";

const VIEWS = [
  { href: "/hoje", label: "Dia" },
  { href: "/hoje/tarefas", label: "Tarefas" },
];

export function HojeTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Partes de Hoje" className="grid grid-cols-2 gap-1 rounded-full bg-surface p-1 md:w-64">
      {VIEWS.map((v) => (
        <Link key={v.href} href={v.href} aria-current={pathname === v.href ? "page" : undefined} className={`flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-medium ${pathname === v.href ? "bg-accent text-accent-fg" : "hover:bg-surface-2"}`}>
          {v.label}
        </Link>
      ))}
    </nav>
  );
}

const TONES = ["bg-sky", "bg-peach", "bg-sage", "bg-lime"];
export const personTone = (people: Person[], id: string) => TONES[Math.max(0, people.findIndex((p) => p.id === id)) % TONES.length];

/** Inicial de quem é a vez. Sem ninguém definido, não mostra nada. */
export function Avatar({ people, id }: { people: Person[]; id: string | null }) {
  const p = people.find((x) => x.id === id);
  if (!p) return null;
  return (
    <span role="img" aria-label={p.name} title={p.name} className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-medium ${personTone(people, p.id)}`}>
      {p.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Círculo de concluir: área de toque de 44px */
export function CheckButton({ done, busy, label, onClick }: { done: boolean; busy: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={label} disabled={busy} onClick={onClick} className="-mr-2.5 grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-40">
      <span className={`grid size-6.5 place-items-center rounded-full border ${done ? "border-transparent bg-foreground text-background" : "border-foreground/45"}`}>
        {done && <Check className="size-4" aria-hidden />}
      </span>
    </button>
  );
}

export function NoticeBar({ api }: { api: TasksApi }) {
  const { notice, busy } = api;
  return (
    <div role="status">
      {notice && (
        <p className="flex min-h-13 items-center gap-2 rounded-full bg-lime py-1 pr-1.5 pl-5 text-sm">
          <span className="min-w-0 flex-1">{notice.text}</span>
          {notice.undo && (
            <button className="btn-ghost shrink-0 px-3" disabled={!!busy} onClick={() => api.undo(notice.undo!)}>
              <Undo2 className="size-4" aria-hidden /> Desfazer
            </button>
          )}
        </p>
      )}
    </div>
  );
}

export function LoadError({ api }: { api: TasksApi }) {
  if (!api.error) return null;
  return (
    <div role="alert" className="card flex flex-wrap items-center gap-3 p-5">
      <p className="flex-1 text-sm text-danger">{api.error}</p>
      <button className="btn-secondary" onClick={api.load}>Tentar de novo</button>
    </div>
  );
}
