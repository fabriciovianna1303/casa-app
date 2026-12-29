"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";

export type Toast = { text: string; tone?: "ok" | "erro"; action?: { label: string; run: () => void } };
type Show = (t: Toast | string) => void;

const ToastContext = createContext<{ show: Show; hide: () => void } | null>(null);

/** Avisos curtos de sucesso ou erro, sempre no mesmo lugar. Só um por vez: o novo troca o anterior. */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast fora do ToastProvider");
  return ctx;
}

export const TOAST_MS = 5000;
/** Com "Desfazer" (ou erro para ler), fica mais tempo */
export const TOAST_ACTION_MS = 7000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<(Toast & { key: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const count = useRef(0);

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setToast(null);
  }, []);
  const show = useCallback<Show>((t) => {
    const next = typeof t === "string" ? { text: t } : t;
    clearTimeout(timer.current);
    setToast({ ...next, key: ++count.current });
    timer.current = setTimeout(() => setToast(null), next.action || next.tone === "erro" ? TOAST_ACTION_MS : TOAST_MS);
  }, []);
  const value = useMemo(() => ({ show, hide }), [show, hide]);
  const Icon = toast?.tone === "erro" ? CircleAlert : CircleCheck;

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+6rem)] z-40 flex justify-center md:bottom-6 md:left-72">
        {toast && (
          <div key={toast.key} className="pointer-events-auto flex min-h-13 w-full max-w-md items-center gap-3 rounded-[20px] bg-foreground py-1 pr-2 pl-4 text-[0.9375rem] text-background shadow-lg">
            <Icon className="size-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 py-2 break-words">{toast.text}</span>
            {toast.action && (
              <button className="min-h-11 shrink-0 rounded-full px-3 font-semibold text-lime" onClick={() => { const run = toast.action!.run; hide(); run(); }}>
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
