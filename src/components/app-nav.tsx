"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Cat, ChefHat, Home, Settings, ShoppingCart, Sun } from "lucide-react";
import { useUnreadAlerts } from "@/lib/use-unread-alerts";
import { useHousehold } from "./household-provider";
import { QuickAdd } from "./quick-add";

export const TABS = [
  { href: "/hoje", label: "Hoje", Icon: Sun },
  { href: "/casa", label: "Casa", Icon: Home },
  { href: "/mercado", label: "Mercado", Icon: ShoppingCart },
  { href: "/receitas", label: "Receitas", Icon: ChefHat },
  { href: "/salem", label: "Salem", Icon: Cat },
] as const;

/** Alertas ficam fora da barra de baixo: no celular viram o sino do topo; no computador, um item do menu lateral. */
export const ALERTS_LINK = { href: "/alertas", label: "Alertas", Icon: Bell } as const;

export function Badge({ n, className = "" }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span aria-hidden className={`flex h-5 min-w-5 items-center justify-center rounded-full bg-up px-1.5 text-[11px] leading-none font-semibold text-white ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export const unreadLabel = (n: number) => (n ? `, ${n} ${n === 1 ? "alerta novo" : "alertas novos"}` : "");

export function BottomNav() {
  const pathname = usePathname();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-background via-background/90 to-transparent px-3 pt-6 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] md:hidden">
      <div className="pointer-events-auto mx-auto flex max-w-lg items-center gap-2">
      <nav aria-label="Navegação principal" className="min-w-0 flex-1">
      <ul className="grid grid-cols-5 gap-0.5 rounded-[28px] bg-surface/95 p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.08)] backdrop-blur-md">
        {TABS.map(({ href, label, Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-[22px] text-[11px] font-medium tracking-tight transition ${
                  active ? "bg-accent text-accent-fg" : "text-muted"
                }`}
              >
                <Icon className="size-6" strokeWidth={active ? 2.25 : 1.75} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
      </nav>
      <QuickAdd />
      </div>
    </div>
  );
}

export function SideNav() {
  const pathname = usePathname();
  const { household, memberships, switchHousehold } = useHousehold();
  const unread = useUnreadAlerts(household.id);
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col p-4 md:flex">
      <div className="mb-6 flex items-center gap-2 px-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="size-8 rounded-lg" />
        <span className="text-xl font-medium tracking-[-0.03em]">Hestia</span>
      </div>
      {memberships.length > 1 ? (
        <select
          aria-label="Casa atual"
          className="input mb-4 text-sm"
          value={household.id}
          onChange={(e) => switchHousehold(e.target.value)}
        >
          {memberships.map((m) => (
            <option key={m.household.id} value={m.household.id}>{m.household.name}</option>
          ))}
        </select>
      ) : (
        <p className="mb-4 flex items-center gap-1.5 truncate px-2 text-sm text-muted">
          <span className="size-1.5 rounded-full bg-foreground/50" aria-hidden />
          {household.name}
        </p>
      )}
      <ul className="space-y-1">
        {[...TABS, ALERTS_LINK, { href: "/ajustes", label: "Ajustes", Icon: Settings }].map(({ href, label, Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-full px-4 text-sm font-medium tracking-tight ${
                  active ? "bg-accent text-accent-fg" : "text-foreground hover:bg-surface"
                }`}
              >
                <Icon className="size-5" aria-hidden />
                <span className="flex-1">{label}</span>
                {href === "/alertas" && (
                  <>
                    <Badge n={unread} />
                    {unread > 0 && <span className="sr-only">{unreadLabel(unread)}</span>}
                  </>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
