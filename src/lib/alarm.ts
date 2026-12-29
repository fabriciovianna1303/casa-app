"use client";

let ctx: AudioContext | null = null;

/** O navegador só toca som depois de um toque na tela: chame ao iniciar o cronômetro. */
export function unlockAlarm() {
  try {
    ctx ??= new AudioContext();
    ctx.resume().catch(() => {});
  } catch {
    // sem áudio: sobra o aviso na tela e a vibração
  }
}

function beep() {
  navigator.vibrate?.([300, 150, 300]);
  if (!ctx) return;
  ctx.resume().catch(() => {});
  for (const at of [0, 0.25, 0.5]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime + at;
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  }
}

/** Toca até chamar a função devolvida. */
export function ringAlarm(): () => void {
  beep();
  const t = setInterval(beep, 1500);
  return () => {
    clearInterval(t);
    navigator.vibrate?.(0);
  };
}
