"use client";

import Link from "next/link";
import { Settings } from "lucide-react";
import { useHousehold } from "./household-provider";

export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  const { household } = useHousehold();
  return (
    <header className="pt-safe sticky top-0 z-20 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-2 px-4 md:px-6">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-xs text-muted md:hidden">
            <span className="size-1.5 rounded-full bg-foreground/50" aria-hidden />
            {household.name}
          </p>
          <h1 className="truncate text-2xl font-medium tracking-[-0.03em]">{title}</h1>
        </div>
        {children}
        <Link href="/ajustes" aria-label="Ajustes" className="btn-ghost size-11 px-0 md:hidden">
          <Settings className="size-5" aria-hidden />
        </Link>
      </div>
    </header>
  );
}

const TONES = {
  peach: "bg-peach",
  sage: "bg-sage",
  lilac: "bg-lilac",
  lime: "bg-lime",
  slate: "bg-slate",
} as const;

export function ComingSoon({
  title,
  phase,
  text,
  tone = "slate",
}: {
  title: string;
  phase: string;
  text: string;
  tone?: keyof typeof TONES;
}) {
  return (
    <>
      <PageHeader title={title} />
      <div className="mx-auto max-w-5xl px-4 pb-6 md:px-6">
        <div className={`card ${TONES[tone]} flex min-h-72 flex-col justify-between p-6 md:p-8`}>
          <p className="flex items-center gap-2 text-sm">
            <span className="size-1.5 rounded-full bg-foreground" aria-hidden /> {phase}
          </p>
          <p className="headline max-w-xl text-4xl md:text-5xl">
            Em breve<span className="text-foreground/45">, {text}</span>
          </p>
        </div>
      </div>
    </>
  );
}
