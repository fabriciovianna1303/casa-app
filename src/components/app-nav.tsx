"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Cat, ChefHat, Home, Settings, ShoppingCart } from "lucide-react";
import { useHousehold } from "./household-provider";

export const TABS = [
  { href: "/mercado", label: "Mercado", Icon: ShoppingCart },
  { href: "/receitas", label: "Receitas", Icon: ChefHat },
  { href: "/casa", label: "Casa", Icon: Home },
  { href: "/salem", label: "Salem", Icon: Cat },
  { href: "/alertas", label: "Alertas", Icon: Bell },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navegação principal"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur md:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {TABS.map(({ href, label, Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  active ? "text-accent" : "text-muted"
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
  );
}

export function SideNav() {
  const pathname = usePathname();
  const { household, memberships, switchHousehold } = useHousehold();
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-border bg-surface p-4 md:flex">
      <div className="mb-6 flex items-center gap-2 px-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="size-8 rounded-lg" />
        <span className="text-lg font-semibold">Casa</span>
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
        <p className="mb-4 truncate px-2 text-sm text-muted">{household.name}</p>
      )}
      <ul className="space-y-1">
        {[...TABS, { href: "/ajustes", label: "Ajustes", Icon: Settings }].map(({ href, label, Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium ${
                  active ? "bg-accent/10 text-accent" : "text-foreground hover:bg-surface-2"
                }`}
              >
                <Icon className="size-5" aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
