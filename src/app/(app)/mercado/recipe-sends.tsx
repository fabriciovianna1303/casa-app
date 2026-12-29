"use client";

import { useCallback, useEffect, useState } from "react";
import { ChefHat, Undo2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatShortDay, todaySP } from "@/lib/dates";
import { undoMessage, type SendUndo } from "@/lib/recipes/parts";
import { formatAmount, pluralUnit } from "@/lib/recipes/scale";
import { Sheet } from "@/components/sheet";

type Send = {
  id: string;
  title: string;
  created_at: string;
  items: { id: number; quantity: number | null; unit: string | null; applied: boolean; item: { name: string } | null }[];
};

/** Ingrediente em duas linhas da receita (óleo da massa e do recheio), sem quantidade para comprar, aparece uma vez só */
const shown = (items: Send["items"]) =>
  [...items].sort((a, b) => a.id - b.id).filter((i, n, all) => i.quantity != null || !all.some((x, k) => x.item?.name === i.item?.name && (x.quantity != null || k < n)));

/** Botão "Receitas" da lista: de qual receita veio cada item, com desfazer. Some quando nenhum item veio de receita. */
export function RecipeSends({ listId, version }: { listId: string; /** Muda quando a lista muda, para buscar de novo */ version: unknown }) {
  const [data, setData] = useState<{ list: string; sends: Send[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await createClient()
      .from("recipe_sends")
      .select("id, title, created_at, items:recipe_send_items(id, quantity, unit, applied, item:grocery_items(name))")
      .eq("list_id", listId)
      .order("created_at", { ascending: false });
    // Sem internet a lista continua funcionando; só a origem não aparece
    if (!error) setData({ list: listId, sends: ((data ?? []) as unknown as Send[]).filter((s) => s.items.length) });
  }, [listId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    load();
  }, [load, version]);

  const sends = data?.list === listId ? data.sends : [];

  async function undo(s: Send) {
    if (busy || !confirm(`Tirar da lista o que veio de “${s.title}”? O que já foi marcado como comprado fica.`)) return;
    setBusy(s.id);
    setMsg(null);
    const { data, error } = await createClient().rpc("undo_recipe_send", { p_send: s.id });
    setBusy(null);
    setMsg(error ? { text: ptError(error), bad: true } : { text: undoMessage((data ?? []) as SendUndo[], s.title), bad: false });
    load();
  }

  return (
    <>
      {sends.length > 0 && (
        <button onClick={() => { setMsg(null); setOpen(true); }} className="chip min-h-11 shrink-0 bg-surface" aria-label={`Receitas nesta lista: ${sends.length}`}>
          <ChefHat className="size-4" aria-hidden /> Receitas <span className="text-xs text-muted">{sends.length}</span>
        </button>
      )}
      <Sheet open={open} title="Receitas nesta lista" onClose={() => setOpen(false)}>
        <div className="space-y-4">
          {msg && <p role={msg.bad ? "alert" : "status"} className={`rounded-2xl p-3 text-sm ${msg.bad ? "bg-peach" : "bg-lime"} text-foreground`}>{msg.text}</p>}
          {sends.length === 0 && <p className="text-sm text-muted">Nenhum item desta lista veio de receita.</p>}
          <ul className="space-y-3">
            {sends.map((s) => (
              <li key={s.id} className="rounded-3xl bg-surface-2 p-4" aria-label={s.title}>
                <p className="font-medium break-words">{s.title}</p>
                <p className="text-sm text-muted">Enviada em {formatShortDay(todaySP(new Date(s.created_at)))}</p>
                <ul className="mt-2 space-y-1 text-sm">
                  {shown(s.items).map((i) => (
                    <li key={i.id} className="flex justify-between gap-3">
                      <span className="min-w-0 break-words">{i.item?.name}</span>
                      <span className="text-right text-muted tabular-nums">
                        {i.quantity != null && `${formatAmount(i.quantity, i.unit)} ${pluralUnit(i.unit ?? "", i.quantity)}`}
                        {!i.applied && <span className="block">não somou: outra unidade</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="btn-secondary mt-3 w-full" disabled={!!busy} onClick={() => undo(s)} aria-label={`Desfazer envio de ${s.title}`}>
                  <Undo2 className="size-4" aria-hidden /> {busy === s.id ? "Desfazendo…" : "Desfazer envio"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Sheet>
    </>
  );
}
