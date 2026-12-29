"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Camera, ChevronRight, Keyboard, Link2, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { isNetworkError } from "@/lib/offline-list";
import { formatQty } from "@/lib/format";
import { guessSection, parseQuickAdd } from "@/lib/grocery";
import { todaySP } from "@/lib/dates";
import type { GrocerySection, Room } from "@/lib/types";
import { HomeItemEditor } from "@/app/(app)/casa/home-item-editor";
import { LoadError } from "@/app/(app)/hoje/parts";
import { TaskForm } from "@/app/(app)/hoje/task-editor";
import { useTasks } from "@/app/(app)/hoje/use-tasks";
import { useLists } from "@/app/(app)/mercado/use-lists";
import { emitChange } from "@/lib/changes";
import { Sheet } from "./sheet";
import { useHousehold } from "./household-provider";
import { useToast } from "./toast";

const TABS = [
  { id: "tarefa", label: "Tarefa" },
  { id: "mercado", label: "Mercado" },
  { id: "casa", label: "Casa" },
  { id: "receita", label: "Receita" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Abre no que combina com a tela em que a pessoa está */
const tabFor = (path: string): Tab => (path.startsWith("/mercado") ? "mercado" : path.startsWith("/casa") ? "casa" : path.startsWith("/receitas") ? "receita" : "tarefa");

/** Botão "Adicionar": no celular, o + ao lado da barra; no computador, no topo do menu. */
export function QuickAdd({ className, label = false }: { className: string; label?: boolean }) {
  const pathname = usePathname();
  const [tab, setTab] = useState<Tab | null>(null);
  const close = () => setTab(null);
  return (
    <>
      <button onClick={() => setTab(tabFor(pathname))} className={className} aria-label={label ? undefined : "Adicionar"}>
        <Plus className={label ? "size-4.5" : "size-6"} aria-hidden />
        {label && "Adicionar"}
      </button>
      <Sheet open={!!tab} title="Adicionar" onClose={close}>
        {tab && (
          <div className="space-y-5">
            <div role="group" aria-label="O que adicionar" className="grid grid-cols-4 gap-1.5">
              {TABS.map((t) => (
                <button key={t.id} type="button" aria-pressed={t.id === tab} onClick={() => setTab(t.id)} className={`pill pill-soft px-1 ${t.id === tab ? "pill-on" : ""}`}>{t.label}</button>
              ))}
            </div>
            {tab === "tarefa" ? <AddTask onDone={close} /> : tab === "mercado" ? <AddGrocery /> : tab === "casa" ? <AddHomeItem onDone={close} /> : <AddRecipe onDone={close} />}
          </div>
        )}
      </Sheet>
    </>
  );
}

const Loading = () => <div className="h-72 animate-pulse rounded-2xl bg-surface-2" aria-busy="true" />;

function AddTask({ onDone }: { onDone: () => void }) {
  const { household } = useHousehold();
  const api = useTasks(household.id);
  if (!api.data) return api.error ? <LoadError api={api} /> : <Loading />;
  return <TaskForm draft={{}} householdId={household.id} data={api.data} onSaved={() => emitChange("tarefas")} onClose={onDone} />;
}

function AddGrocery() {
  const { household } = useHousehold();
  const { lists, active } = useLists(household.id);
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [picked, setPicked] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const parsed = parseQuickAdd(text);
  const list = lists.find((l) => l.id === picked) ?? active;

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
    if (!parsed.name) return setMsg("Escreva o nome do item.");
    if (!list) return setMsg("As listas ainda estão carregando. Tente de novo em um instante.");
    setMsg("");
    // Mostra como adicionado na hora; desfaz se o servidor recusar
    const name = [parsed.name, formatQty(parsed.quantity, parsed.unit)].filter(Boolean).join(", ");
    const mark = `${name} em ${list.name}#${Date.now()}`;
    setAdded((a) => [mark, ...a]);
    setText("");
    const { error } = await createClient().rpc("add_grocery_item_to_list", {
      p_list: list.id,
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
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="qa" className="label">Item</label>
        <input id="qa" className="input" value={text} onChange={(e) => setText(e.target.value)} aria-describedby="qa-help" autoComplete="off" enterKeyHint="done" autoFocus />
        <p id="qa-help" className="help">Escreva a quantidade junto, como 2 kg de arroz.</p>
      </div>
      {lists.length > 1 && (
        <label className="block"><span className="label">Lista</span>
          <select className="input" value={list?.id ?? ""} onChange={(e) => setPicked(e.target.value)}>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      )}
      {msg && <p role="alert" className="alert-error">{msg}</p>}
      <button type="submit" className="btn-primary min-h-12 w-full">Adicionar à lista</button>
      <ul className="space-y-1 text-sm" aria-label="Adicionados agora" role="status">
        {added.map((a) => <li key={a} className="rounded-xl bg-surface-2 px-3 py-2">✓ {a.replace(/#\d+$/, "")}</li>)}
      </ul>
    </form>
  );
}

function AddHomeItem({ onDone }: { onDone: () => void }) {
  const { household } = useHousehold();
  const { show } = useToast();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  useEffect(() => {
    createClient()
      .from("rooms")
      .select("*")
      .eq("household_id", household.id)
      .order("position")
      .then(({ data }) => setRooms((data ?? []) as Room[]));
  }, [household.id]);
  if (!rooms) return <Loading />;
  return (
    <HomeItemEditor
      householdId={household.id}
      item={null}
      rooms={rooms}
      defaultRoom={null}
      onSave={async (draft) => {
        const { error } = await createClient().from("home_items").insert({ ...draft, bought_at: draft.status === "comprado" ? todaySP() : null, household_id: household.id });
        if (error) return ptError(error);
        emitChange("casa");
        show("Item adicionado em Casa");
        onDone();
      }}
    />
  );
}

const WAYS = [
  { href: "/receitas/nova", Icon: Link2, tone: "bg-lilac", title: "Colar um link", text: "Instagram, TikTok, YouTube ou site" },
  { href: "/receitas/nova?modo=foto", Icon: Camera, tone: "bg-peach", title: "Ler uma foto", text: "Livro, caderno ou embalagem" },
  { href: "/receitas/nova?modo=digitar", Icon: Keyboard, tone: "bg-sage", title: "Digitar", text: "Escreva do seu jeito" },
];

function AddRecipe({ onDone }: { onDone: () => void }) {
  return (
    <ul className="space-y-2">
      {WAYS.map(({ href, Icon, tone, title, text }) => (
        <li key={href}>
          <Link href={href} onClick={onDone} className="flex min-h-16 items-center gap-3 rounded-[20px] bg-surface-2 px-3 py-2">
            <span className={`grid size-11 shrink-0 place-items-center rounded-full ${tone}`}><Icon className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-sm text-muted">{text}</span></span>
            <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
