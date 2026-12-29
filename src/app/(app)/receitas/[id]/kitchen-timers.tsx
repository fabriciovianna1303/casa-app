"use client";

import { useEffect, useState } from "react";
import { BellRing, Pause, Play, Plus, Timer, X } from "lucide-react";
import { ringAlarm, unlockAlarm } from "@/lib/alarm";
import { addMinute, clockText, isRinging, startTimer, timeLeft, timeText, togglePause, type KitchenTimer, type StepTime } from "@/lib/recipes/timers";

const clock = () => Date.now();

type SetTimers = (change: (list: KitchenTimer[]) => KitchenTimer[]) => void;

const rangeText = (t: StepTime) => (t.upTo ? `${timeText(t.seconds)} a ${timeText(t.upTo)}` : timeText(t.seconds));

/** Botões para ligar os tempos escritos no passo, ou um tempo escolhido na hora. */
export function StepTimers({ step, times, timers, setTimers }: { step: number; times: StepTime[]; timers: KitchenTimer[]; setTimers: SetTimers }) {
  const [custom, setCustom] = useState(false);
  const [minutes, setMinutes] = useState("");

  function start(id: string, time: StepTime) {
    unlockAlarm();
    const now = clock();
    setTimers((list) => [...list.filter((t) => t.id !== id), startTimer(id, step, time, now)]);
  }
  const value = Number(minutes.replace(",", "."));
  const valid = value > 0 && value <= 24 * 60;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {times.map((t) => {
        const id = `${step}:${t.seconds}-${t.upTo ?? ""}`;
        if (timers.some((x) => x.id === id)) return null;
        return (
          <button key={id} className="btn-primary min-h-12" onClick={() => start(id, t)}>
            <Timer className="size-5" aria-hidden /> Marcar {rangeText(t)}
          </button>
        );
      })}
      {custom ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            start(`${step}:livre-${Date.now()}`, { seconds: Math.max(1, Math.round(value * 60)), upTo: null });
            setCustom(false);
            setMinutes("");
          }}
        >
          <span className="text-sm font-medium" aria-hidden>Minutos</span>
          <input className="input w-24" inputMode="decimal" autoFocus value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutos" />
          <button className="btn-primary min-h-12" disabled={!valid}>Iniciar</button>
          <button type="button" className="btn-icon" onClick={() => setCustom(false)} aria-label="Cancelar cronômetro"><X className="size-5" /></button>
        </form>
      ) : (
        <button className="btn-secondary min-h-12" onClick={() => setCustom(true)}>
          <Plus className="size-4" aria-hidden /> {times.length ? "Outro tempo" : "Cronômetro"}
        </button>
      )}
    </div>
  );
}

/** Cronômetros ligados, visíveis em qualquer passo. Toca até alguém parar. */
export function RunningTimers({ timers, setTimers }: { timers: KitchenTimer[]; setTimers: SetTimers }) {
  const [now, setNow] = useState(clock);
  const counting = timers.some((t) => t.endsAt != null);
  const ringing = timers.some((t) => isRinging(t, now));

  useEffect(() => {
    if (!counting) return;
    const tick = () => setNow(clock());
    const t = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [counting]);

  useEffect(() => (ringing ? ringAlarm() : undefined), [ringing]);

  if (!timers.length) return null;
  const change = (id: string, fn: (t: KitchenTimer, now: number) => KitchenTimer) => {
    unlockAlarm();
    const at = clock();
    setNow(at);
    setTimers((list) => list.map((t) => (t.id === id ? fn(t, at) : t)));
  };
  const remove = (id: string) => setTimers((list) => list.filter((t) => t.id !== id));

  return (
    <div className="border-t border-border px-4 pt-3">
      <ul className="max-h-[30dvh] space-y-2 overflow-y-auto" aria-label="Cronômetros">
        {timers.map((t) => {
          const name = `passo ${t.step + 1}`;
          if (isRinging(t, now)) {
            return (
              <li key={t.id} role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl bg-lime p-3">
                <BellRing className="size-6 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Passo {t.step + 1}: {timeText(t.seconds)}. Tempo!</span>
                  {t.upTo && <span className="block text-sm">A receita diz até {timeText(t.upTo)}: confira o ponto.</span>}
                </span>
                <button className="btn-secondary min-h-12" onClick={() => change(t.id, addMinute)}>+1 min</button>
                <button className="btn-primary min-h-12" onClick={() => remove(t.id)}>Parar</button>
              </li>
            );
          }
          return (
            <li key={t.id} className="flex items-center gap-1 rounded-2xl bg-surface py-1.5 pr-1.5 pl-4">
              <span className="min-w-0 flex-1">
                <span className="block text-2xl font-medium tabular-nums" role="timer">{clockText(timeLeft(t, now))}</span>
                <span className="block text-sm text-muted">Passo {t.step + 1}{t.endsAt == null ? ", pausado" : ""}</span>
              </span>
              <button className="btn-ghost min-h-11 px-3" onClick={() => change(t.id, addMinute)} aria-label={`Mais 1 minuto no ${name}`}>+1 min</button>
              <button className="btn-icon" onClick={() => change(t.id, togglePause)} aria-label={`${t.endsAt == null ? "Continuar" : "Pausar"} cronômetro do ${name}`}>
                {t.endsAt == null ? <Play className="size-5" /> : <Pause className="size-5" />}
              </button>
              <button className="btn-icon" onClick={() => remove(t.id)} aria-label={`Tirar cronômetro do ${name}`}><X className="size-5" /></button>
            </li>
          );
        })}
      </ul>
      <p className="pt-2 text-sm text-muted">O alarme toca com esta tela aberta.</p>
    </div>
  );
}
