"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, ImageUp, Link2, ReceiptText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty } from "@/lib/format";
import { matchItem, matchStore, type Nfce } from "@/lib/nfce";
import type { GroceryItem, Store } from "@/lib/types";

type Result = Nfce & { url: string };
type Line = { idx: number; include: boolean; itemId: string };

const NONE = "";

/** Lê o QR Code do cupom (câmera, foto ou link), mostra os itens e grava os preços pagos. */
export function NfceImport({
  householdId,
  items,
  onSaved,
  onCancel,
}: {
  householdId: string;
  items: GroceryItem[];
  onSaved: (itemIds: string[], removeFromList: boolean) => void;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<"choose" | "camera" | "link">("choose");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nfce, setNfce] = useState<Result | null>(null);

  async function load(text: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/nfce", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: text }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Não deu para ler o cupom.");
      setNfce(data as Result);
    } catch (e) {
      setError((e as Error).message);
      setMode("choose");
    } finally {
      setBusy(false);
    }
  }

  async function fromPhoto(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    const text = await decodeImage(file).catch(() => null);
    setBusy(false);
    if (text) load(text);
    else setError("Não achei o QR Code na foto. Tente de novo mais perto, com o código inteiro e bem iluminado.");
  }

  if (nfce) return <Review householdId={householdId} items={items} nfce={nfce} onSaved={onSaved} onBack={() => setNfce(null)} />;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">O QR Code fica no fim do cupom fiscal. Os preços pagos de cada item entram de uma vez e viram a referência dos alertas.</p>
      {mode === "camera" ? (
        <CameraScanner onCode={(t) => { setMode("choose"); load(t); }} onCancel={() => setMode("choose")} />
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => setMode("camera")} disabled={busy} className="btn-secondary h-auto flex-col gap-1 py-3 text-sm">
            <Camera className="size-5" aria-hidden /> Câmera
          </button>
          <label className={`btn-secondary h-auto cursor-pointer flex-col gap-1 py-3 text-sm ${busy ? "opacity-50" : ""}`}>
            <ImageUp className="size-5" aria-hidden /> Foto
            <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Foto do QR Code do cupom" disabled={busy} onChange={(e) => fromPhoto(e.target.files?.[0])} />
          </label>
          <button type="button" onClick={() => setMode(mode === "link" ? "choose" : "link")} disabled={busy} className="btn-secondary h-auto flex-col gap-1 py-3 text-sm">
            <Link2 className="size-5" aria-hidden /> Link
          </button>
        </div>
      )}
      {mode === "link" && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (link.trim()) load(link);
          }}
        >
          <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Link do QR Code (sefaz…gov.br)" aria-label="Link da nota fiscal" inputMode="url" />
          <button className="btn-primary shrink-0" disabled={busy || !link.trim()}>Ler</button>
        </form>
      )}
      {busy && <p role="status" className="text-sm">Lendo o cupom na Sefaz…</p>}
      {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
      <button onClick={onCancel} className="btn-ghost w-full">Voltar</button>
    </div>
  );
}

async function decodeImage(file: File): Promise<string | null> {
  const bmp = await createImageBitmap(file);
  for (const max of [1600, 1000, 2400]) {
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0, w, h);
    const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "attemptBoth" });
    if (code?.data) return code.data;
  }
  return null;
}

function CameraScanner({ onCode, onCancel }: { onCode: (text: string) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let done = false;
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        timer = setInterval(() => {
          const v = video.current;
          if (!v || done || !v.videoWidth) return;
          const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
          if (code?.data) {
            done = true;
            onCode(code.data);
          }
        }, 250);
      } catch {
        setError("Não deu para abrir a câmera. Libere o acesso à câmera ou use a opção Foto.");
      }
    })();
    return () => {
      done = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-3xl bg-[#141414]">
        <video ref={video} className="aspect-square w-full object-cover" playsInline muted aria-label="Câmera para ler o QR Code" />
        <div className="pointer-events-none absolute inset-[18%] rounded-3xl border-2 border-white/80" aria-hidden />
      </div>
      {error ? <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p> : <p className="text-center text-sm text-muted">Aponte para o QR Code do cupom.</p>}
      <button onClick={onCancel} className="btn-secondary w-full">Cancelar</button>
    </div>
  );
}

function Review({
  householdId,
  items,
  nfce,
  onSaved,
  onBack,
}: {
  householdId: string;
  items: GroceryItem[];
  nfce: Result;
  onSaved: (itemIds: string[], removeFromList: boolean) => void;
  onBack: () => void;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState("outro");
  const [remove, setRemove] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  // Itens na lista primeiro (os do carrinho antes), depois o resto do histórico da casa
  const options = useMemo(
    () => [...items].sort((a, b) => Number(b.checked) - Number(a.checked) || Number(b.on_list) - Number(a.on_list) || a.name.localeCompare(b.name, "pt-BR")),
    [items],
  );
  const [lines, setLines] = useState<Line[]>(() => {
    const used = new Set<string>();
    return nfce.items.map((it, idx) => {
      const pool = options.filter((o) => !used.has(o.id));
      const m = matchItem(it.name, pool.filter((o) => o.on_list)) ?? matchItem(it.name, pool);
      if (m) used.add(m.id);
      return { idx, include: true, itemId: m?.id ?? NONE };
    });
  });

  useEffect(() => {
    createClient()
      .from("household_stores")
      .select("store:stores(*)")
      .eq("household_id", householdId)
      .then(({ data }) => {
        const list = ((data ?? []) as unknown as { store: Store }[]).map((r) => r.store).filter(Boolean);
        setStores(list);
        setStoreId(matchStore(nfce.store, list)?.id ?? "outro");
      });
  }, [householdId, nfce.store]);

  const chosen = lines.filter((l) => l.include);
  const linked = chosen.filter((l) => l.itemId !== NONE).length;
  const sum = chosen.reduce((s, l) => s + nfce.items[l.idx].total, 0);

  async function save() {
    setSaving(true);
    setMsg("");
    const supabase = createClient();
    const store = stores.find((s) => s.id === storeId) ?? null;
    const storeName = store?.name ?? nfce.store;
    const issuedAt = nfce.issuedAt ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const { data: receipt, error } = await supabase
      .from("receipts")
      .insert({
        household_id: householdId,
        access_key: nfce.accessKey,
        store_id: store?.id ?? null,
        store_name: storeName?.slice(0, 120) ?? null,
        cnpj: nfce.cnpj,
        issued_at: issuedAt,
        total: nfce.total,
        url: nfce.url,
      })
      .select("id")
      .single();
    if (error) {
      setSaving(false);
      return setMsg(error.code === "23505" ? "Este cupom já foi registrado." : ptError(error));
    }
    const rows = chosen.map((l) => {
      const it = nfce.items[l.idx];
      const item = items.find((i) => i.id === l.itemId);
      return {
        household_id: householdId,
        receipt_id: receipt.id,
        item_id: item?.id ?? null,
        item_name: item?.name ?? it.name,
        store_id: store?.id ?? null,
        store_name: storeName?.slice(0, 120) ?? null,
        price_paid: it.unitPrice,
        quantity: it.quantity,
        unit: it.unit.toLowerCase(),
        purchased_at: issuedAt,
      };
    });
    const { error: e2 } = rows.length ? await supabase.from("purchases").insert(rows) : { error: null };
    setSaving(false);
    if (e2) {
      await supabase.from("receipts").delete().eq("id", receipt.id);
      return setMsg(ptError(e2));
    }
    onSaved(rows.map((r) => r.item_id).filter((x): x is string => !!x), remove);
  }

  const date = nfce.issuedAt ? nfce.issuedAt.split("-").reverse().join("/") : null;

  return (
    <div className="space-y-4">
      <div className="card flex items-start gap-3 bg-sky p-4 text-foreground">
        <ReceiptText className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{nfce.store ?? "Cupom fiscal"}</p>
          <p className="text-sm text-foreground/70">
            {date && `${date} · `}
            {nfce.items.length} {nfce.items.length === 1 ? "item" : "itens"}
            {nfce.total != null && ` · ${formatBRL(nfce.total)}`}
          </p>
        </div>
      </div>

      <div>
        <label htmlFor="nfce-store" className="label">Loja</label>
        <select id="nfce-store" className="input" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="outro">{nfce.store ? `Outra: ${nfce.store}` : "Outra"}</option>
        </select>
      </div>

      <ul className="divide-y divide-border" aria-label="Itens do cupom">
        {lines.map((l) => {
          const it = nfce.items[l.idx];
          return (
            <li key={l.idx} className="space-y-2 py-3" data-testid="nfce-line">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 shrink-0 accent-[var(--foreground)]"
                  checked={l.include}
                  aria-label={`Registrar ${it.name}`}
                  onChange={() => setLines((all) => all.map((x) => (x.idx === l.idx ? { ...x, include: !x.include } : x)))}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium break-words">{it.name}</p>
                  <p className="text-xs text-muted">
                    {formatQty(it.quantity, it.unit.toLowerCase())} × {formatBRL(it.unitPrice)}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-medium">{formatBRL(it.total)}</p>
              </div>
              {l.include && (
                <select
                  className="chip w-full bg-transparent pr-2 text-sm"
                  value={l.itemId}
                  aria-label={`Item da lista para ${it.name}`}
                  onChange={(e) => setLines((all) => all.map((x) => (x.idx === l.idx ? { ...x, itemId: e.target.value } : x)))}
                >
                  <option value={NONE}>Só registrar o gasto (sem item da lista)</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                      {o.checked ? " (no carrinho)" : o.on_list ? " (na lista)" : ""}
                    </option>
                  ))}
                </select>
              )}
            </li>
          );
        })}
      </ul>

      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={remove} onChange={() => setRemove(!remove)} />
        Tirar da lista os itens que vieram no cupom
      </label>
      <p className="text-sm text-muted">
        {linked} de {chosen.length} {chosen.length === 1 ? "item ligado" : "itens ligados"} à lista · {formatBRL(sum)}
      </p>
      {msg && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{msg}</p>}
      <div className="flex gap-2">
        <button onClick={onBack} className="btn-secondary flex-1">Voltar</button>
        <button onClick={save} disabled={saving || chosen.length === 0} className="btn-primary flex-[2]">
          {saving ? "Salvando…" : "Registrar preços"}
        </button>
      </div>
    </div>
  );
}
