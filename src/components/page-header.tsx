"use client";

import Link from "next/link";
import { ArrowLeft, Bell, Settings } from "lucide-react";
import { useUnreadAlerts } from "@/lib/use-unread-alerts";
import { Badge, Logo, unreadLabel } from "./app-nav";
import { useHousehold } from "./household-provider";

/** Topo das telas. Tela principal: logo (celular), sino e ajustes. Tela de dentro (`back`): seta de voltar no lugar deles. */
export function PageHeader({ title, back, children }: { title: string; back?: { href: string; label: string }; children?: React.ReactNode }) {
  const { household } = useHousehold();
  const unread = useUnreadAlerts(household.id);
  return (
    <header className="pt-safe sticky top-0 z-20 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-2 px-4 py-2 md:min-h-18 md:px-6">
        {back ? (
          <Link href={back.href} className="btn-icon -ml-2.5" aria-label={`Voltar para ${back.label}`}>
            <ArrowLeft className="size-5.5" aria-hidden />
          </Link>
        ) : (
          <Link href="/hoje" className="-ml-1 flex size-11 shrink-0 items-center justify-center rounded-xl md:hidden" aria-label="Hestia, ir para Hoje">
            <Logo />
          </Link>
        )}
        <h1 className="min-w-0 flex-1 truncate text-lg font-medium tracking-[-0.03em] min-[375px]:text-2xl md:text-[1.75rem]">{title}</h1>
        <div className="flex shrink-0 items-center max-[374px]:[&_.btn-icon]:w-10 md:gap-2">
          {children}
          {!back && (
            <>
              <Link href="/alertas" className="btn-icon relative md:hidden" aria-label={`Alertas${unreadLabel(unread)}`}>
                <Bell className="size-5" aria-hidden />
                <Badge n={unread} className="absolute top-0.5 right-0.5" />
              </Link>
              <Link href="/ajustes" aria-label="Ajustes" className="btn-icon md:hidden">
                <Settings className="size-5" aria-hidden />
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
