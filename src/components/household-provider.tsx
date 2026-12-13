"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import type { Household, Membership, Role } from "@/lib/types";
import { isNetworkError } from "@/lib/offline-list";

const KEY = "casa:household";

type Ctx = {
  user: User;
  memberships: Membership[];
  household: Household;
  role: Role;
  switchHousehold: (id: string) => void;
  reload: () => Promise<void>;
};

const HouseholdContext = createContext<Ctx | null>(null);

export function useHousehold() {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error("useHousehold fora do HouseholdProvider");
  return ctx;
}

export function rememberHousehold(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {}
}

export function HouseholdProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const apply = useCallback((list: Membership[]) => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {}
    const active = list.find((m) => m.household.id === saved) ?? list[0];
    rememberHousehold(active.household.id);
    setActiveId(active.household.id);
    setMemberships(list);
  }, []);

  const load = useCallback(async () => {
    const supabase = createClient();
    // Abre na hora com a sessão e as casas guardadas no aparelho; a conferência no servidor vem por trás
    const { data: local } = await supabase.auth.getSession();
    const localUser = local.session?.user ?? null;
    if (localUser) {
      try {
        const cached = JSON.parse(localStorage.getItem(`casa:casas:${localUser.id}`) ?? "null") as Membership[] | null;
        if (cached?.length) {
          setUser(localUser);
          apply(cached);
        }
      } catch {}
    }
    const { data: auth, error: authError } = await supabase.auth.getUser();
    let currentUser = auth.user;
    // Sem internet: usa a sessão guardada no aparelho para abrir a lista offline
    if (!currentUser && (isNetworkError(authError) || !navigator.onLine)) currentUser = localUser;
    if (!currentUser) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
      return;
    }
    setUser(currentUser);
    const cacheKey = `casa:casas:${currentUser.id}`;
    const { data, error } = await supabase
      .from("members")
      .select("role, household:households(id, name, city, state, cep, created_at, alert_threshold)")
      .eq("user_id", currentUser.id)
      .order("created_at");
    let list: Membership[];
    if (error) {
      let cached: Membership[] | null = null;
      try {
        cached = JSON.parse(localStorage.getItem(cacheKey) ?? "null");
      } catch {}
      if (!cached?.length) {
        setError("Não foi possível carregar sua casa. Verifique a conexão.");
        return;
      }
      list = cached;
    } else {
      list = (data ?? []).filter((m) => m.household) as unknown as Membership[];
      try {
        localStorage.setItem(cacheKey, JSON.stringify(list));
      } catch {}
    }
    if (list.length === 0) {
      router.replace("/onboarding");
      return;
    }
    apply(list);
  }, [router, pathname, apply]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
    // Só no primeiro carregamento; trocas de rota não recarregam a casa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<Ctx | null>(() => {
    if (!user || !memberships || !activeId) return null;
    const current = memberships.find((m) => m.household.id === activeId) ?? memberships[0];
    return {
      user,
      memberships,
      household: current.household,
      role: current.role,
      switchHousehold: (id: string) => {
        rememberHousehold(id);
        setActiveId(id);
      },
      reload: load,
    };
  }, [user, memberships, activeId, load]);

  if (error) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p>{error}</p>
        <button className="btn-primary" onClick={() => { setError(""); load(); }}>Tentar de novo</button>
      </div>
    );
  }
  if (!value) {
    return (
      <div className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <div className="size-8 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        <span className="sr-only">Carregando…</span>
      </div>
    );
  }
  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}
