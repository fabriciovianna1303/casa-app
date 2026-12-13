"use client";

import { useRef, useState } from "react";
import { AttachmentField } from "@/components/attachment-field";
import { parseDecimal } from "@/lib/format";

const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
import { PRIORITIES } from "@/lib/home";
import { Link2 } from "lucide-react";
import type { ReadLinkResponse } from "@/app/api/casa/ler-link/route";
import type { HomeItem, HomePriority, Room } from "@/lib/types";

export type HomeItemDraft = Pick<HomeItem, "name" | "room_id" | "priority" | "estimated_price" | "store_url" | "photo_path" | "note" | "status" | "store_name" | "price_read_at" | "brand">;

export function HomeItemEditor({
  householdId,
  item,
  rooms,
  defaultRoom,
  onSave,
  onDelete,
}: {
  householdId: string;
  item: HomeItem | null;
  rooms: Room[];
  defaultRoom: string | null;
  /** Devolve a mensagem de erro (o painel fica aberto e mostra) ou nada se salvou. */
  onSave: (draft: HomeItemDraft) => Promise<string | void> | string | void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [brand, setBrand] = useState(item?.brand ?? "");
  const [room, setRoom] = useState(item?.room_id ?? defaultRoom ?? "");
  const [priority, setPriority] = useState<HomePriority>(item?.priority ?? "quero");
  const [price, setPrice] = useState(item?.estimated_price != null ? Number(item.estimated_price).toFixed(2).replace(".", ",") : "");
  const [storeName, setStoreName] = useState(item?.store_name ?? null);
  const [readAt, setReadAt] = useState(item?.price_read_at ?? null);
  const [reading, setReading] = useState(false);
  const [info, setInfo] = useState("");
  const [saving, setSaving] = useState(false);

  // Leitura em andamento: um link novo (colado ou "Ler de novo") cancela a anterior e só a última vale
  const pending = useRef<AbortController | null>(null);
  // Valores que vieram do último link (um link novo pode trocá-los; o que a pessoa digitou fica)
  const auto = useRef<{ name: string | null; brand: string | null; photo: string | null }>({ name: null, brand: null, photo: null });
  /** Troca o campo pelo valor do link só se estiver vazio ou ainda com o valor do link anterior (lido na hora, não no clique) */
  const fill = (key: "name" | "brand", value: string) => (cur: string) => {
    if (cur.trim() && cur !== auto.current[key]) return cur;
    auto.current[key] = value;
    return value;
  };

  async function readLink(target = url) {
    if (!target.trim()) return setMsg("Cole o link da página do produto.");
    pending.current?.abort();
    const ctrl = new AbortController();
    pending.current = ctrl;
    // O servidor desiste em ~22 s; aqui um pouco mais, para nunca ficar "Lendo…" para sempre
    const timer = setTimeout(() => ctrl.abort(), 28_000);
    setReading(true);
    setMsg("");
    setInfo("");
    try {
      const res = await fetch("/api/casa/ler-link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ householdId, url: target.trim() }), signal: ctrl.signal });
      // Resposta que não é JSON (504 da hospedagem, página de erro): não é "sem conexão"
      const data = (await res.json().catch(() => ({ message: res.status >= 500 ? "A loja demorou demais para responder. Preencha nome e preço à mão; o link fica guardado." : "Não deu para ler o link." }))) as ReadLinkResponse | { message: string };
      if (pending.current !== ctrl) return; // chegou depois de um link mais novo
      if (!res.ok || !("product" in data)) return setMsg(("message" in data && data.message) || "Não deu para ler o link.");
      setUrl(data.url);
      // Funções de atualização: o que a pessoa digitou ENQUANTO lia não é sobrescrito
      if (data.product.name) setName(fill("name", data.product.name));
      if (data.product.brand) setBrand(fill("brand", data.product.brand));
      if (data.product.price != null) {
        // Preço lido sempre atualiza (é para isso o "Ler de novo")
        setPrice(data.product.price.toFixed(2).replace(".", ","));
        setReadAt(data.readAt);
      } else {
        // Sem preço neste link: o "Preço lido no link em … · loja" antigo seria de outro link/loja
        setReadAt(null);
      }
      setStoreName(data.product.store);
      const newPhoto = data.photoPath;
      setPhoto((cur) => (newPhoto && (!cur || cur === auto.current.photo) ? newPhoto : !newPhoto && cur === auto.current.photo ? null : cur));
      auto.current.photo = newPhoto;
      setInfo(data.message ?? `Lido em ${data.product.store ?? "loja"}${data.product.brand ? ` · marca ${data.product.brand}` : ""}.`);
    } catch {
      if (pending.current !== ctrl) return; // cancelada por um link mais novo
      setMsg(ctrl.signal.aborted ? "A leitura demorou demais. Preencha nome e preço à mão; o link fica guardado." : "Sem conexão para ler o link agora.");
    } finally {
      clearTimeout(timer);
      if (pending.current === ctrl) {
        pending.current = null;
        setReading(false);
      }
    }
  }
  const [url, setUrl] = useState(item?.store_url ?? "");
  const [photo, setPhoto] = useState(item?.photo_path ?? null);
  const [note, setNote] = useState(item?.note ?? "");
  const [bought, setBought] = useState(item?.status === "comprado");
  const [msg, setMsg] = useState("");

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving) return;
        // Salvar no meio da leitura guardaria o item sem preço/foto e a foto lida depois ficaria solta no Storage
        if (reading) return setMsg("Espere terminar a leitura do link.");
        if (!name.trim()) return setMsg("Escreva o modelo ou o nome do item.");
        if (price.trim() && parseDecimal(price) == null) return setMsg("Preço inválido. Use só números, como 1.299,90.");
        setMsg("");
        const link = url.trim();
        const fixed = link && !/^https?:\/\//i.test(link) ? `https://${link}` : link;
        if (fixed) {
          try {
            new URL(fixed);
          } catch {
            return setMsg("Link inválido.");
          }
        }
        setSaving(true);
        const err = await onSave({
          name: name.trim(),
          brand: brand.trim().slice(0, 40) || null,
          room_id: room || null,
          priority,
          estimated_price: parseDecimal(price),
          store_url: fixed || null,
          photo_path: photo,
          note: note.trim() || null,
          status: bought ? "comprado" : "a_comprar",
          store_name: fixed ? storeName : null,
          price_read_at: fixed ? readAt : null,
        });
        setSaving(false);
        if (err) setMsg(err);
      }}
    >
      <div className="rounded-3xl bg-surface-2 p-3">
        <label htmlFor="hurl" className="label">Link do produto</label>
        <div className="flex gap-2">
          <input id="hurl" className="input min-w-0 flex-1 bg-surface" inputMode="url" placeholder="Cole o link da loja" value={url}
            onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => {
              // Link colado (mesmo por cima de outro): lê nome, preço e foto na hora
              // Também com texto em volta ("Olha isso: https://…", comum no WhatsApp) e mesmo durante outra leitura
              const pasted = e.clipboardData.getData("text").trim();
              const found = pasted.match(/https?:\/\/\S+\.\S+/i)?.[0];
              if (found) {
                e.preventDefault();
                setUrl(found);
                readLink(found);
              }
            }}
          />
          <button type="button" onClick={() => readLink()} disabled={reading || !url.trim()} className="btn-primary shrink-0 px-4">
            <Link2 className="size-4" aria-hidden /> {reading ? "Lendo…" : readAt || info ? "Ler de novo" : "Ler"}
          </button>
        </div>
        <p className="mt-1.5 text-xs text-muted" aria-live="polite">{info || "Ao colar o link, o app lê nome, preço e foto da página e guarda a data da leitura."}</p>
      </div>
      <div>
        <label htmlFor="hbrand" className="label">Marca <span className="text-muted">(opcional)</span></label>
        <input id="hbrand" className="input" value={brand} maxLength={40} onChange={(e) => setBrand(e.target.value)} placeholder="Ex.: Brastemp" autoComplete="off" />
      </div>
      <div>
        <label htmlFor="hname" className="label">Modelo</label>
        <input id="hname" className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Geladeira Frost Free Inox 385L" autoFocus={!item} />
      </div>
      <div>
        <label htmlFor="hroom" className="label">Cômodo</label>
        <select id="hroom" className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
          <option value="">Sem cômodo</option>
          {rooms.map((r) => <option key={r.id} value={r.id}>{r.icon} {r.name}</option>)}
        </select>
      </div>
      <fieldset>
        <legend className="label">Prioridade</legend>
        <div className="flex gap-2" role="radiogroup">
          {PRIORITIES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={priority === p.id}
              onClick={() => setPriority(p.id)}
              className={`chip min-h-11 flex-1 justify-center ${priority === p.id ? "border-transparent bg-accent text-accent-fg" : ""}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="hprice" className="label">Preço estimado</label>
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm text-muted">R$</span>
          <input id="hprice" className="input pl-11" inputMode="decimal" placeholder="0,00" value={price} onChange={(e) => { setPrice(e.target.value); setReadAt(null); }} />
        </div>
        {readAt && <p className="mt-1.5 text-xs text-muted" data-testid="price-read-at">Preço lido no link em {formatDateTime(readAt)}{storeName ? ` · ${storeName}` : ""}</p>}
        {item?.previous_price != null && item.estimated_price != null && Number(item.previous_price) !== Number(item.estimated_price) && (
          <p className="mt-1 text-xs text-muted">Preço anterior: {Number(item.previous_price).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
        )}
        {item?.store_url && <p className="mt-1 text-xs text-muted">O app confere este preço no link uma vez por dia e avisa quando baixar.{item.price_error ? ` Última tentativa: ${item.price_error}` : ""}</p>}
      </div>
      <AttachmentField householdId={householdId} folder="casa" value={photo} onChange={setPhoto} label="Foto" accept="image/*" />
      <div>
        <label htmlFor="hnote" className="label">Observação</label>
        <input id="hnote" className="input" placeholder="Medidas, cor, modelo…" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {item && <p className="text-xs text-muted">Adicionado em {formatDateTime(item.created_at)}</p>}
      {item && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={bought} onChange={(e) => setBought(e.target.checked)} />
          Já compramos
        </label>
      )}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <div className="flex gap-2">
        {onDelete && <button type="button" onClick={onDelete} className="btn-secondary flex-1 text-danger">Apagar</button>}
        <button type="submit" className="btn-primary flex-1" disabled={saving || reading}>{saving ? "Salvando…" : reading ? "Lendo o link…" : "Salvar"}</button>
      </div>
    </form>
  );
}
