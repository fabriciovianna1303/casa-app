"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Cat, ChefHat, Home, Settings, ShoppingCart, Sun } from "lucide-react";
import { useUnreadAlerts } from "@/lib/use-unread-alerts";
import { useHousehold } from "./household-provider";
import { QuickAdd } from "./quick-add";
import { SlidingPill } from "./sliding-pill";
import type { Track } from "@/lib/sliding-pill";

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

export function Logo({ className = "size-9" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- ícone pequeno e já no tamanho certo
  return <img src="/icons/icon-192.png" alt="" className={`${className} rounded-[9px]`} />;
}

const activeTab = (pathname: string) => TABS.findIndex((t) => pathname.startsWith(t.href));

// Medidas dos itens abaixo: cinco colunas iguais na barra; min-h-11 com space-y-1 no menu lateral.
const BOTTOM_TRACK: Track = { axis: "x", unit: "%", size: 20, step: 20, total: 100, radius: "22px" };
const SIDE_TRACK: Track = { axis: "y", unit: "rem", size: 2.75, step: 3, total: 3 * TABS.length - 0.25, radius: "1.375rem" };
const BOTTOM_ITEM = "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-[22px] text-[10px] font-medium tracking-tight min-[375px]:text-xs";
const SIDE_ITEM = "flex min-h-11 items-center gap-3 rounded-full px-4 text-[0.9375rem] font-medium tracking-tight";

export function BottomNav() {
  const active = activeTab(usePathname());
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] md:hidden">
      <div className="pointer-events-auto mx-auto flex max-w-lg items-center gap-2">
        <nav aria-label="Navegação principal" className="glass min-w-0 flex-1 rounded-[28px] p-1.25">
          <div className="relative">
            <ul className="grid grid-cols-5">
              {TABS.map(({ href, label, Icon }, i) => (
                <li key={href} className="min-w-0">
                  <Link href={href} aria-current={i === active ? "page" : undefined} className={`${BOTTOM_ITEM} text-foreground/80`}>
                    <Icon className="size-5.5" strokeWidth={1.75} aria-hidden />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
            <SlidingPill track={BOTTOM_TRACK} active={active} className="grid grid-cols-5">
              {TABS.map(({ href, label, Icon }) => (
                <li key={href} className={`min-w-0 ${BOTTOM_ITEM}`}>
                  <Icon className="size-5.5" strokeWidth={2.25} />
                  {label}
                </li>
              ))}
            </SlidingPill>
          </div>
        </nav>
        <QuickAdd className="btn-primary size-14 shrink-0 px-0 shadow-[0_8px_30px_rgba(0,0,0,0.18)]" />
      </div>
    </div>
  );
}

/** Menu lateral de vidro: as manchas usam as cores do app e ficam presas ao painel. */
export function SideNav() {
  const pathname = usePathname();
  const { household, memberships, switchHousehold } = useHousehold();
  const unread = useUnreadAlerts(household.id);
  const item = ({ href, label, Icon }: { href: string; label: string; Icon: typeof Bell }) => {
    const active = pathname.startsWith(href);
    // Nos cinco principais quem pinta o ativo é a pílula; Alertas e Ajustes pintam o próprio fundo.
    const filled = active && !TABS.some((t) => t.href === href);
    return (
      <li key={href}>
        <Link
          href={href}
          aria-current={active ? "page" : undefined}
          className={`${SIDE_ITEM} transition ${filled ? "bg-accent text-accent-fg" : "text-foreground hover:bg-foreground/[0.07]"}`}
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
  };
  return (
    <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 p-4 md:block">
      <div className="relative h-full overflow-hidden rounded-[28px]">
        <div aria-hidden className="absolute -left-16 top-6 size-64 rounded-full bg-lilac blur-2xl" />
        <div aria-hidden className="absolute -right-10 top-1/3 size-56 rounded-full bg-peach opacity-75 blur-3xl" />
        <div aria-hidden className="absolute -left-14 bottom-2 size-60 rounded-full bg-sage blur-2xl" />
        <div className="glass relative flex h-full flex-col gap-4 overflow-y-auto rounded-[28px] p-4">
          <Link href="/hoje" className="flex min-h-11 shrink-0 items-center gap-3 rounded-2xl px-2 text-xl font-medium tracking-[-0.03em]" aria-label="Hestia, ir para Hoje">
            <Logo /> Hestia
          </Link>
          {memberships.length > 1 && (
            <select aria-label="Casa atual" className="input shrink-0" value={household.id} onChange={(e) => switchHousehold(e.target.value)}>
              {memberships.map((m) => (
                <option key={m.household.id} value={m.household.id}>{m.household.name}</option>
              ))}
            </select>
          )}
          <QuickAdd label className="btn-primary min-h-12 w-full shrink-0" />
          <nav aria-label="Navegação principal">
            <div className="relative">
              <ul className="space-y-1">{TABS.map(item)}</ul>
              <SlidingPill track={SIDE_TRACK} active={activeTab(pathname)} className="space-y-1">
                {TABS.map(({ href, label, Icon }) => (
                  <li key={href} className={SIDE_ITEM}>
                    <Icon className="size-5" />
                    {label}
                  </li>
                ))}
              </SlidingPill>
            </div>
          </nav>
          <ul className="mt-auto space-y-1 border-t border-foreground/10 pt-3">
            {[ALERTS_LINK, { href: "/ajustes", label: "Ajustes", Icon: Settings }].map(item)}
          </ul>
        </div>
      </div>
    </aside>
  );
}
