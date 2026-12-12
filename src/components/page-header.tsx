"use client";

import Link from "next/link";
import { Settings } from "lucide-react";
import { useHousehold } from "./household-provider";

export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  const { household } = useHousehold();
  return (
    <header className="pt-safe sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex min-h-14 max-w-3xl items-center gap-2 px-4">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{title}</h1>
          <p className="truncate text-xs text-muted md:hidden">{household.name}</p>
        </div>
        {children}
        <Link href="/ajustes" aria-label="Ajustes" className="btn-ghost size-11 px-0 md:hidden">
          <Settings className="size-5" aria-hidden />
        </Link>
      </div>
    </header>
  );
}

export function ComingSoon({ title, phase, text }: { title: string; phase: string; text: string }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="mx-auto max-w-3xl p-6">
        <div className="card p-6 text-center">
          <p className="text-sm font-medium text-accent">{phase}</p>
          <p className="mt-2 text-muted">{text}</p>
        </div>
      </div>
    </>
  );
}
