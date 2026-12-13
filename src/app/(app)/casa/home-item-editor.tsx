"use client";

import { useState } from "react";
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
  // Marca que veio de um link: um link novo pode trocá-la; uma marca digitada à mão fica
  const [autoBrand, setAutoBrand] = useState<string | null>(null);
  const [room, setRoom] = useState(item?.room_id ?? defaultRoom ?? "");
  const [priority, setPriority] = useState<HomePriority>(item?.priority ?? "quero");
  const [price, setPrice] = useState(item?.estimated_price != null ? Number(item.estimated_price).toFixed(2).replace(".", ",") : "");
  const [storeName, setStoreName] = useState(item?.store_name ?? null);
  const [readAt, setReadAt] = useState(item?.price_read_at ?? null);
  const [reading, setReading] = useState(false);
  const [info, setInfo] = useState("");
  const [saving, setSaving] = useState(false);
  // Nome que veio de um link: um link novo pode trocá-lo; um nome digitado à mão fica como está
  const [autoName, setAutoName] = useState<string | null>(null);

  async function readLink(target = url) {
    if (!target.trim()) return setMsg("Cole o link da página do produto.");
    setReading(true);
    setMsg("");
    setInfo("");
    try {
      const res = await fetch("/api/casa/ler-link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ householdId, url: target.trim() }) });
      const data = (await res.json()) as ReadLinkResponse | { message: string };
      if (!res.ok || !("product" in data)) return setMsg(("message" in data && data.message) || "Não deu para ler o link.");
      setUrl(data.url);
      if (data.product.name && (!name.trim() || name === autoName)) {
        setName(data.product.name);
        setAutoName(data.product.name);
      }
      if (data.product.brand && (!brand.trim() || brand === autoBrand)) {
        setBrand(data.product.brand);
        setAutoBrand(data.product.brand);
      }
      if (data.product.price != null) {
        setPrice(data.product.price.toFixed(2).replace(".", ","));
        setReadAt(data.readAt);
      }
      setStoreName(data.product.store);
      if (data.photoPath) setPhoto(data.photoPath);
      setInfo(data.message ?? `Lido em ${data.product.store ?? "loja"}${data.product.brand ? ` · marca ${data.product.brand}` : ""}.`);
    } catch {
      setMsg("Sem conexão para ler o link agora.");
    } finally {
      setReading(false);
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
              const pasted = e.clipboardData.getData("text").trim();
              if (/^https?:\/\/\S+\.\S+/i.test(pasted) && !reading) {
                e.preventDefault();
                setUrl(pasted);
                readLink(pasted);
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
        <button type="submit" className="btn-primary flex-1" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button>
      </div>
    </form>
  );
}
