"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import type { Store } from "@/lib/types";

/** Lista o catálogo de supermercados e grava os escolhidos pela casa. */
export function StorePicker({
  householdId,
  city,
  canEdit,
  onSaved,
}: {
  householdId: string;
  city: string | null;
  canEdit: boolean;
  onSaved?: () => void;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [request, setRequest] = useState("");

  useEffect(() => {
    const supabase = createClient();
    Promise.all([
      supabase.from("stores").select("*").order("name"),
      supabase.from("household_stores").select("store_id").eq("household_id", householdId),
    ]).then(([s, hs]) => {
      setStores((s.data ?? []) as Store[]);
      setSelected(new Set((hs.data ?? []).map((r) => r.store_id as string)));
      setLoading(false);
    });
  }, [householdId]);

  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
  const inCity = (s: Store) => !city || s.cities.some((c) => norm(c) === norm(city));
  const local = stores.filter(inCity);
  const others = stores.filter((s) => !inCity(s));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setMsg("");
    const supabase = createClient();
    const { data: current } = await supabase.from("household_stores").select("store_id").eq("household_id", householdId);
    const had = new Set((current ?? []).map((r) => r.store_id as string));
    const add = [...selected].filter((id) => !had.has(id));
    const remove = [...had].filter((id) => !selected.has(id));
    const errors = [];
    if (add.length) {
      const { error } = await supabase.from("household_stores").insert(add.map((store_id) => ({ household_id: householdId, store_id })));
      if (error) errors.push(error);
    }
    if (remove.length) {
      const { error } = await supabase.from("household_stores").delete().eq("household_id", householdId).in("store_id", remove);
      if (error) errors.push(error);
    }
    setSaving(false);
    if (errors.length) setMsg(ptError(errors[0]));
    else {
      setMsg("Supermercados salvos.");
      onSaved?.();
    }
  }

  async function sendRequest() {
    if (!request.trim()) return;
    const { error } = await createClient()
      .from("store_requests")
      .insert({ household_id: householdId, store_name: request.trim(), city });
    setMsg(error ? ptError(error) : "Pedido registrado. Avisaremos quando a rede entrar no app.");
    if (!error) setRequest("");
  }

  if (loading) return <div className="h-24 animate-pulse rounded-2xl bg-surface-2" />;

  const row = (s: Store) => (
    <label key={s.id} className="flex min-h-14 items-center gap-3 rounded-2xl bg-surface-2 px-4">
      <input
        type="checkbox"
        className="size-5 accent-[var(--foreground)]"
        checked={selected.has(s.id)}
        onChange={() => toggle(s.id)}
        disabled={!canEdit}
      />
      <span className="flex-1">
        <span className="font-medium">{s.name}</span>
        <span className="block text-xs text-muted">{s.cities.join(", ")}</span>
      </span>
      {s.status !== "active" && <span className="rounded-full bg-lime px-2.5 py-1 text-xs text-[#141414]">preços em breve</span>}
    </label>
  );

  return (
    <div className="space-y-3">
      {local.length > 0 ? (
        <div className="space-y-2">{local.map(row)}</div>
      ) : (
        <p className="text-sm text-muted">Ainda não temos redes cadastradas em {city}. Peça a sua abaixo.</p>
      )}
      {others.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-2 text-muted">Redes de outras cidades ({others.length})</summary>
          <div className="mt-2 space-y-2">{others.map(row)}</div>
        </details>
      )}
      {canEdit ? (
        <button onClick={save} disabled={saving} className="btn-primary w-full">
          {saving ? "Salvando…" : "Salvar supermercados"}
        </button>
      ) : (
        <p className="text-xs text-muted">Só o dono da casa muda os supermercados.</p>
      )}
      <div className="flex gap-2">
        <input
          className="input"
          placeholder="Pedir outra rede (ex.: Pão de Açúcar)"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          aria-label="Nome da rede que você quer no app"
        />
        <button onClick={sendRequest} className="btn-secondary shrink-0">Pedir</button>
      </div>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
    </div>
  );
}
