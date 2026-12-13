"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChefHat, Home, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { isNetworkError } from "@/lib/offline-list";
import { formatQty } from "@/lib/format";
import { guessSection, parseQuickAdd } from "@/lib/grocery";
import type { GrocerySection } from "@/lib/types";
import { useLists } from "@/app/(app)/mercado/use-lists";
import { Sheet } from "./sheet";
import { useHousehold } from "./household-provider";

/** Páginas em que o botão não aparece: o Mercado já tem o campo de adicionar, e as telas de formulário ficam livres. */
const HIDE = ["/mercado", "/receitas/nova", "/ajustes"];

/** Botão "+" fixo (só no celular): adiciona um item à lista aberta do Mercado de qualquer tela. */
export function QuickAdd() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  if (HIDE.some((h) => pathname === h || pathname.startsWith(`${h}/`)) || /^\/receitas\/[^/]+\/cozinhar/.test(pathname)) return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="btn-primary fixed right-4 bottom-24 z-30 size-14 px-0 shadow-[0_8px_30px_rgba(0,0,0,0.18)] md:hidden"
        aria-label="Adicionar item"
      >
        <Plus className="size-6" aria-hidden />
      </button>
      <Sheet open={open} title="Adicionar" onClose={() => setOpen(false)}>
        <AddForm onDone={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const { household } = useHousehold();
  const { active } = useLists(household.id);
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const parsed = parseQuickAdd(text);

  useEffect(() => {
    createClient()
      .from("grocery_sections")
      .select("*")
      .eq("household_id", household.id)
      .order("position")
      .then(({ data }) => setSections((data ?? []) as GrocerySection[]));
  }, [household.id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed.name) return;
    if (!active) return setMsg("Carregando as listas… tente de novo em um instante.");
    setMsg("");
    // Mostra como adicionado na hora; desfaz se o servidor recusar
    const label = [parsed.name, formatQty(parsed.quantity, parsed.unit)].filter(Boolean).join(" · ");
    const mark = `${label}#${Date.now()}`;
    setAdded((a) => [mark, ...a]);
    setText("");
    const { error } = await createClient().rpc("add_grocery_item_to_list", {
      p_list: active.id,
      p_name: parsed.name,
      p_section: guessSection(parsed.name, sections),
      p_quantity: parsed.quantity,
      p_unit: parsed.unit,
    });
    if (error) {
      setAdded((a) => a.filter((x) => x !== mark));
      setMsg(`${parsed.name}: ${isNetworkError(error) ? "sem internet. Abra o Mercado para adicionar sem conexão." : ptError(error)}`);
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-2">
        <label htmlFor="qa" className="label">Item para {active ? `“${active.name}”` : "a lista"}</label>
        <div className="flex gap-2">
          <input id="qa" className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: 2 kg arroz" autoComplete="off" enterKeyHint="done" autoFocus />
          <button type="submit" className="btn-primary size-12 shrink-0 px-0" aria-label="Adicionar à lista" disabled={!parsed.name}>
            <Plus className="size-5" aria-hidden />
          </button>
        </div>
        {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      </form>
      {added.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label="Adicionados agora" role="status">
          {added.map((a) => <li key={a} className="rounded-xl bg-surface-2 px-3 py-2">✓ {a.replace(/#\d+$/, "")}</li>)}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2 border-t border-border pt-4">
        <Link href="/casa" onClick={onDone} className="chip min-h-12 justify-center"><Home className="size-4" aria-hidden /> Item da casa</Link>
        <Link href="/receitas/nova" onClick={onDone} className="chip min-h-12 justify-center"><ChefHat className="size-4" aria-hidden /> Nova receita</Link>
      </div>
    </div>
  );
}
