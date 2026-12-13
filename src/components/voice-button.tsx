"use client";

import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";

type Rec = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
};
type RecCtor = new () => Rec;

function recognizer(): RecCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Botão de microfone: escuta em português e devolve o texto falado. Some quando o navegador não tem reconhecimento de voz. */
export function VoiceButton({ onText, onError }: { onText: (text: string) => void; onError?: (msg: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Rec | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- só no navegador
    setSupported(!!recognizer());
    return () => rec.current?.stop();
  }, []);

  if (!supported) return null;

  function toggle() {
    if (listening) return rec.current?.stop();
    const Ctor = recognizer();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "pt-BR";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const text = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").trim();
      if (text) onText(text);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") onError?.("Permita o microfone para adicionar falando.");
      else if (e.error !== "no-speech" && e.error !== "aborted") onError?.("Não deu para ouvir agora. Tente de novo.");
    };
    r.onend = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={`btn-secondary size-12 shrink-0 px-0 ${listening ? "animate-pulse border-transparent bg-accent text-accent-fg" : ""}`}
      aria-label={listening ? "Parar de ouvir" : "Adicionar falando"}
      aria-pressed={listening}
    >
      <Mic className="size-5" aria-hidden />
    </button>
  );
}
