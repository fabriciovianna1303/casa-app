"use client";

import { useState } from "react";
import { AttachmentField } from "@/components/attachment-field";
import { parseDecimal } from "@/lib/format";
import { PRIORITIES } from "@/lib/home";
import type { HomeItem, HomePriority, Room } from "@/lib/types";

export type HomeItemDraft = Pick<HomeItem, "name" | "room_id" | "priority" | "estimated_price" | "store_url" | "photo_path" | "note" | "status">;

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
  onSave: (draft: HomeItemDraft) => Promise<void> | void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [room, setRoom] = useState(item?.room_id ?? defaultRoom ?? "");
  const [priority, setPriority] = useState<HomePriority>(item?.priority ?? "quero");
  const [price, setPrice] = useState(item?.estimated_price != null ? String(item.estimated_price).replace(".", ",") : "");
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
        const link = url.trim();
        const fixed = link && !/^https?:\/\//i.test(link) ? `https://${link}` : link;
        if (fixed) {
          try {
            new URL(fixed);
          } catch {
            return setMsg("Link inválido.");
          }
        }
        await onSave({
          name: name.trim(),
          room_id: room || null,
          priority,
          estimated_price: parseDecimal(price),
          store_url: fixed || null,
          photo_path: photo,
          note: note.trim() || null,
          status: bought ? "comprado" : "a_comprar",
        });
      }}
    >
      <div>
        <label htmlFor="hname" className="label">O que comprar</label>
        <input id="hname" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: cortina blackout" required autoFocus={!item} />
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
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="hprice" className="label">Preço estimado</label>
          <input id="hprice" className="input" inputMode="decimal" placeholder="R$ 0,00" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div>
          <label htmlFor="hurl" className="label">Link da loja</label>
          <input id="hurl" className="input" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        </div>
      </div>
      <AttachmentField householdId={householdId} folder="casa" value={photo} onChange={setPhoto} label="Foto" accept="image/*" />
      <div>
        <label htmlFor="hnote" className="label">Observação</label>
        <input id="hnote" className="input" placeholder="Medidas, cor, modelo…" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {item && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={bought} onChange={(e) => setBought(e.target.checked)} />
          Já compramos
        </label>
      )}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <div className="flex gap-2">
        {onDelete && <button type="button" onClick={onDelete} className="btn-secondary flex-1 text-danger">Apagar</button>}
        <button type="submit" className="btn-primary flex-1">Salvar</button>
      </div>
    </form>
  );
}
