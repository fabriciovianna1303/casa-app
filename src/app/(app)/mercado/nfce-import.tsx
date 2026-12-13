"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, FileUp, ImageUp, Link2, Pencil, ReceiptText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty } from "@/lib/format";
import { matchItem, matchStore, type Nfce, type NfceItem } from "@/lib/nfce";
import { describeReceiptItem, packLabel, packToListQty, parseSize, tidyBrand } from "@/lib/nfce-product";
import { parsePack } from "@/lib/prices";
import { guessSection } from "@/lib/grocery";
import { qrFromFile } from "@/lib/receipt-file";
import type { GroceryItem, GrocerySection, Store } from "@/lib/types";

type ProductRef = { brand: string | null; name: string | null; quantity: string | null };
type Result = Omit<Nfce, "items"> & { url: string; items: (NfceItem & { ref?: ProductRef })[] };
/** itemId: produto da lista; NEW: cria na lista geral; NONE: só registra o gasto. */
type Line = { idx: number; include: boolean; itemId: string; product: string; brand: string; variety: string; size: string; ean: string | null; byWeight: boolean; open: boolean };

const NONE = "";
const NEW = "novo";

/** Lê o QR Code do cupom (câmera, foto, PDF ou link), mostra os itens com marca e tamanho e grava a compra. */
export function NfceImport({
  householdId,
  items,
  onSaved,
  onCancel,
  allowRemove = true,
}: {
  householdId: string;
  items: GroceryItem[];
  onSaved: (itemIds: string[], removeFromList: boolean, receiptId: string) => void;
  onCancel: () => void;
  /** Mostrar "Tirar da lista os itens que vieram no cupom" (só faz sentido com uma lista aberta). */
  allowRemove?: boolean;
}) {
  const [mode, setMode] = useState<"choose" | "camera" | "link">("choose");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState<"" | "file" | "sefaz">("");
  const [error, setError] = useState("");
  const [nfce, setNfce] = useState<Result | null>(null);

  async function load(text: string) {
    setBusy("sefaz");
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
      setBusy("");
    }
  }

  async function fromFile(file: File | undefined, kind: "photo" | "file") {
    if (!file) return;
    setBusy("file");
    setError("");
    let text: string | null = null;
    try {
      text = await qrFromFile(file);
    } catch (e) {
      setBusy("");
      return setError((e as Error).message || "Não deu para abrir o arquivo.");
    }
    setBusy("");
    if (text) load(text);
    else
      setError(
        kind === "photo"
          ? "Não achei o QR Code na foto. Tente de novo mais perto, com o código inteiro e bem iluminado."
          : "Não achei o QR Code da nota neste arquivo. Envie o PDF do cupom (NFC-e) ou uma foto em que o QR Code apareça inteiro.",
      );
  }

  if (nfce) return <Review householdId={householdId} items={items} nfce={nfce} onSaved={onSaved} onBack={() => setNfce(null)} allowRemove={allowRemove} />;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        O QR Code fica no fim do cupom fiscal. Também dá para enviar o PDF da nota que chega por e-mail ou uma foto do cupom inteiro. Cada item entra com marca e tamanho, e o cupom fica guardado em Compras.
      </p>
      {mode === "camera" ? (
        <CameraScanner onCode={(t) => { setMode("choose"); load(t); }} onCancel={() => setMode("choose")} />
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button type="button" onClick={() => setMode("camera")} disabled={!!busy} className="btn-secondary h-auto flex-col gap-1 py-3 text-sm">
            <Camera className="size-5" aria-hidden /> Câmera
          </button>
          <label className={`btn-secondary h-auto cursor-pointer flex-col gap-1 py-3 text-sm ${busy ? "opacity-50" : ""}`}>
            <ImageUp className="size-5" aria-hidden /> Foto
            <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Foto do QR Code do cupom" disabled={!!busy} onChange={(e) => { fromFile(e.target.files?.[0], "photo"); e.target.value = ""; }} />
          </label>
          <label className={`btn-secondary h-auto cursor-pointer flex-col gap-1 py-3 text-sm ${busy ? "opacity-50" : ""}`} data-testid="nfce-file">
            <FileUp className="size-5" aria-hidden /> PDF ou imagem
            <input type="file" accept="application/pdf,.pdf,image/*" className="sr-only" aria-label="Arquivo da nota fiscal (PDF ou imagem do cupom)" disabled={!!busy} onChange={(e) => { fromFile(e.target.files?.[0], "file"); e.target.value = ""; }} />
          </label>
          <button type="button" onClick={() => setMode(mode === "link" ? "choose" : "link")} disabled={!!busy} className="btn-secondary h-auto flex-col gap-1 py-3 text-sm">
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
          <button className="btn-primary shrink-0" disabled={!!busy || !link.trim()}>Ler</button>
        </form>
      )}
      {busy && <p role="status" className="text-sm">{busy === "file" ? "Procurando o QR Code no arquivo…" : "Lendo o cupom na Sefaz…"}</p>}
      {error && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{error}</p>}
      <button onClick={onCancel} className="btn-ghost w-full">Voltar</button>
    </div>
  );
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
  allowRemove,
}: {
  householdId: string;
  items: GroceryItem[];
  nfce: Result;
  onSaved: (itemIds: string[], removeFromList: boolean, receiptId: string) => void;
  onBack: () => void;
  allowRemove: boolean;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [sections, setSections] = useState<GrocerySection[]>([]);
  const [storeId, setStoreId] = useState("outro");
  const [remove, setRemove] = useState(allowRemove);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  // Itens na lista primeiro (os do carrinho antes), depois o resto do histórico da casa
  const options = useMemo(
    () => [...items].sort((a, b) => Number(b.checked) - Number(a.checked) || Number(b.on_list) - Number(a.on_list) || a.name.localeCompare(b.name, "pt-BR")),
    [items],
  );
  const [lines, setLines] = useState<Line[]>(() => {
    const used = new Set<string>();
    // Marcas que a casa já usa ajudam a achar a marca no nome abreviado do cupom
    const brands = [...new Set(items.flatMap((i) => [i.preferred_brand ?? "", ...(i.accepted_brands ?? [])]).filter((b) => b.trim().length >= 2))];
    return nfce.items.map((it, idx) => {
      const pool = options.filter((o) => !used.has(o.id));
      const m = matchItem(it.name, pool.filter((o) => o.on_list)) ?? matchItem(it.name, pool);
      if (m) used.add(m.id);
      const d = describeReceiptItem(it.name, { code: it.code, unit: it.unit, listName: m?.name ?? null, brands });
      const byWeight = /^(KG|G)$/i.test(it.unit);
      // Pelo código de barras (quando a base pública conhece o produto): marca e tamanho confirmados
      const brand = d.brand ?? tidyBrand(it.ref?.brand) ?? "";
      const pack = d.pack ?? (!byWeight && it.ref?.quantity ? parsePack(it.ref.quantity) : null);
      return {
        idx,
        include: true,
        itemId: m?.id ?? NEW,
        product: d.product,
        brand,
        variety: d.variety ?? "",
        size: packLabel(pack),
        ean: d.ean,
        byWeight,
        open: false,
      };
    });
  });
  const setLine = (idx: number, patch: Partial<Line>) => setLines((all) => all.map((x) => (x.idx === idx ? { ...x, ...patch } : x)));

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("household_stores")
      .select("store:stores(*)")
      .eq("household_id", householdId)
      .then(({ data }) => {
        const list = ((data ?? []) as unknown as { store: Store }[]).map((r) => r.store).filter(Boolean);
        setStores(list);
        setStoreId(matchStore(nfce.store, list)?.id ?? "outro");
      });
    supabase
      .from("grocery_sections")
      .select("*")
      .eq("household_id", householdId)
      .then(({ data }) => setSections((data ?? []) as GrocerySection[]));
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
      return setMsg(error.code === "23505" ? "Este cupom já foi registrado. Ele está em Mercado > Compras." : ptError(error));
    }

    const details = chosen.map((l) => {
      const pack = l.byWeight ? null : parseSize(l.size);
      return { l, it: nfce.items[l.idx], pack, brand: tidyBrand(l.brand), variety: l.variety.trim().slice(0, 40) || null };
    });

    // Produtos novos entram na lista geral (catálogo), sem ir para a lista de compras
    const created = new Map<number, GroceryItem>();
    for (const d of details.filter((x) => x.l.itemId === NEW)) {
      const name = d.l.product.trim().slice(0, 120);
      if (!name) continue;
      const size = packToListQty(d.pack);
      const existing = items.find((i) => i.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
      if (existing) {
        created.set(d.l.idx, existing);
        continue;
      }
      const { data, error: e } = await supabase
        .from("grocery_items")
        .insert({
          household_id: householdId,
          name,
          on_list: false,
          section_id: guessSection(name, sections),
          preferred_brand: d.brand,
          variety: d.variety,
          quantity: size?.quantity ?? null,
          unit: size?.unit ?? null,
        })
        .select("*")
        .single();
      if (data) created.set(d.l.idx, data as GroceryItem);
      else if (e?.code === "23505") {
        const { data: again } = await supabase.from("grocery_items").select("*").eq("household_id", householdId).ilike("name", name.replace(/[%_]/g, "\\$&")).limit(1);
        if (again?.[0]) created.set(d.l.idx, again[0] as GroceryItem);
      }
    }

    const rows = details.map(({ l, it, pack, brand, variety }) => {
      const item = items.find((i) => i.id === l.itemId) ?? created.get(l.idx) ?? null;
      return {
        household_id: householdId,
        receipt_id: receipt.id,
        item_id: item?.id ?? null,
        item_name: (item?.name ?? (l.product.trim() || it.name)).slice(0, 120),
        receipt_name: it.name.slice(0, 200),
        ean: l.ean,
        brand: brand?.slice(0, 80) ?? null,
        variety,
        pack_qty: pack?.qty ?? null,
        pack_unit: pack?.unit ?? null,
        store_id: store?.id ?? null,
        store_name: storeName?.slice(0, 120) ?? null,
        price_paid: it.unitPrice,
        quantity: it.quantity,
        unit: it.unit.toLowerCase(),
        purchased_at: issuedAt,
      };
    });
    const { error: e2 } = rows.length ? await supabase.from("purchases").insert(rows) : { error: null };
    if (e2) {
      setSaving(false);
      await supabase.from("receipts").delete().eq("id", receipt.id);
      return setMsg(ptError(e2));
    }

    // O que foi comprado passa a ser a referência do produto na lista geral: marca (troca pela nova), tipo e tamanho.
    // A busca de preço nas lojas usa esses dados, então o preço automático é refeito para esses produtos.
    const updated: string[] = [];
    for (const { l, pack, brand, variety } of details) {
      const item = items.find((i) => i.id === l.itemId);
      if (!item) continue;
      const patch: Record<string, unknown> = {};
      if (brand && brand !== item.preferred_brand) patch.preferred_brand = brand;
      if (variety && variety !== item.variety) patch.variety = variety;
      const size = packToListQty(pack);
      if (size && (Number(item.quantity) !== size.quantity || item.unit !== size.unit)) Object.assign(patch, size);
      if (!Object.keys(patch).length) continue;
      patch.auto_checked_at = null;
      const { error: e3 } = await supabase.from("grocery_items").update(patch).eq("id", item.id);
      if (!e3) updated.push(item.id);
    }
    if (updated.length || created.size) {
      // Sem esperar: escolhe de novo o produto de cada loja com a marca e o tamanho comprados
      supabase.functions.invoke("precos", { body: { action: "auto", householdId } }).catch(() => {});
    }
    setSaving(false);
    onSaved(rows.map((r) => r.item_id).filter((x): x is string => !!x), allowRemove && remove, receipt.id);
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

      <p className="text-sm text-muted">
        Confira marca, tipo e tamanho de cada item. Eles atualizam o produto na sua lista geral e deixam a busca nos mercados mais precisa.
      </p>

      <ul className="divide-y divide-border" aria-label="Itens do cupom">
        {lines.map((l) => {
          const it = nfce.items[l.idx];
          const summary = [l.brand.trim() || null, l.variety.trim() || null, l.byWeight ? "a granel" : l.size.trim() || null].filter(Boolean).join(" · ");
          return (
            <li key={l.idx} className="space-y-2 py-3" data-testid="nfce-line">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 shrink-0 accent-[var(--foreground)]"
                  checked={l.include}
                  aria-label={`Registrar ${it.name}`}
                  onChange={() => setLine(l.idx, { include: !l.include })}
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
                <div className="space-y-2 pl-8">
                  <select
                    className="chip w-full bg-transparent pr-2 text-sm"
                    value={l.itemId}
                    aria-label={`Produto da lista para ${it.name}`}
                    onChange={(e) => {
                      const id = e.target.value;
                      const item = items.find((i) => i.id === id);
                      const d = describeReceiptItem(it.name, { code: it.code, unit: it.unit, listName: item?.name ?? null });
                      setLine(l.idx, { itemId: id, product: item?.name ?? d.product, variety: l.variety || d.variety || "" });
                    }}
                  >
                    <option value={NEW}>Novo na lista geral: {l.product}</option>
                    <option value={NONE}>Só registrar o gasto</option>
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.checked ? " (no carrinho)" : o.on_list ? " (na lista)" : ""}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-xs text-muted" data-testid="nfce-detail">
                      {summary || "Sem marca e tamanho"}
                    </p>
                    <button
                      type="button"
                      className="btn-ghost min-h-9 shrink-0 gap-1 px-2 text-xs"
                      aria-expanded={l.open}
                      aria-label={`Editar marca, tipo e tamanho de ${it.name}`}
                      onClick={() => setLine(l.idx, { open: !l.open })}
                    >
                      <Pencil className="size-3.5" aria-hidden /> {l.open ? "Fechar" : "Editar"}
                    </button>
                  </div>
                  {l.open && (
                    <div className="grid grid-cols-2 gap-2">
                      {l.itemId === NEW && (
                        <label className="col-span-2 text-xs">
                          <span className="label">Produto</span>
                          <input className="input" value={l.product} onChange={(e) => setLine(l.idx, { product: e.target.value })} maxLength={120} />
                        </label>
                      )}
                      <label className="text-xs">
                        <span className="label">Marca</span>
                        <input className="input" value={l.brand} onChange={(e) => setLine(l.idx, { brand: e.target.value })} maxLength={60} placeholder="Ex.: Camil" />
                      </label>
                      <label className="text-xs">
                        <span className="label">Tipo</span>
                        <input className="input" value={l.variety} onChange={(e) => setLine(l.idx, { variety: e.target.value })} maxLength={40} placeholder="Ex.: integral" />
                      </label>
                      {!l.byWeight && (
                        <label className="col-span-2 text-xs">
                          <span className="label">Tamanho da embalagem</span>
                          <input className="input" value={l.size} onChange={(e) => setLine(l.idx, { size: e.target.value })} maxLength={20} placeholder="Ex.: 5 kg, 500 g, 1 L, 12 un" />
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {allowRemove && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-[var(--foreground)]" checked={remove} onChange={() => setRemove(!remove)} />
          Tirar da lista os itens que vieram no cupom
        </label>
      )}
      <p className="text-sm text-muted">
        {linked} de {chosen.length} {chosen.length === 1 ? "item ligado" : "itens ligados"} à lista geral · {formatBRL(sum)}
      </p>
      {msg && <p role="alert" className="rounded-2xl bg-peach p-3 text-sm">{msg}</p>}
      <div className="flex gap-2">
        <button onClick={onBack} className="btn-secondary flex-1">Voltar</button>
        <button onClick={save} disabled={saving || chosen.length === 0} className="btn-primary flex-[2]">
          {saving ? "Salvando…" : "Registrar compra"}
        </button>
      </div>
    </div>
  );
}
