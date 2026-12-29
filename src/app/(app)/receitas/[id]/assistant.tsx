"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { Sheet } from "@/components/sheet";

export type ChatMessage = { role: "user" | "assistant"; text: string };
/** O servidor aceita até 13 mensagens; as mais antigas saem em pares */
const KEEP = 12;
const IDEAS = ["O que posso substituir?", "Como sei que está no ponto?", "Dá para congelar?"];

/** Conversa sobre a receita. Some ao sair da tela; nada fica guardado. */
export function Assistant({ open, onClose, recipeId, servings, messages, setMessages }: {
  open: boolean;
  onClose: () => void;
  recipeId: string;
  servings: number | null;
  messages: ChatMessage[];
  setMessages: (m: ChatMessage[]) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "nearest" });
  }, [open, messages, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError("");
    const next: ChatMessage[] = [...messages, { role: "user", text: q }];
    try {
      const r = await fetch("/api/receitas/assistente", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipeId, servings, messages: next.slice(-KEEP - 1) }) });
      const body = (await r.json().catch(() => ({}))) as { answer?: string; message?: string };
      if (!r.ok || !body.answer) throw new Error(body.message);
      setMessages([...next, { role: "assistant", text: body.answer }]);
      setText("");
    } catch (e) {
      setText(q);
      setError((!(e instanceof TypeError) && (e as Error).message) || "Sem resposta agora. Verifique a internet e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} title="Dúvidas da receita" onClose={onClose}>
      <div className="space-y-4" data-sheet-own>
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {IDEAS.map((i) => <button key={i} type="button" className="pill pill-soft" disabled={busy} onClick={() => ask(i)}>{i}</button>)}
          </div>
        )}
        <ul className="space-y-3" aria-live="polite">
          {messages.map((m, n) => (
            <li key={n} className={`rounded-2xl p-3 break-words whitespace-pre-wrap ${m.role === "user" ? "ml-10 bg-accent text-accent-fg" : "bg-surface-2"}`}>
              <span className="sr-only">{m.role === "user" ? "Você: " : "Assistente: "}</span>{m.text}
            </li>
          ))}
          {busy && <li className="text-sm text-muted">Pensando…</li>}
        </ul>
        {error && <p role="alert" className="alert-error">{error}</p>}
        <p className="label" aria-hidden>Pergunte sobre a receita</p>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
          <input className="input" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} aria-label="Pergunta" />
          <button className="btn-primary size-12 shrink-0 px-0" disabled={!text.trim() || busy} aria-label="Perguntar"><Send className="size-5" /></button>
        </form>
        <p ref={end} className="text-xs text-muted">Respostas de IA podem errar. Em caso de alergia, confira os rótulos.</p>
      </div>
    </Sheet>
  );
}
