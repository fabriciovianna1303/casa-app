"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import type { Store } from "@/lib/types";

/** Lista o catálogo de supermercados e grava os escolhidos pela casa. */
export function StorePicker({
  householdId,
  city,
  cep = null,
  canEdit,
  onSaved,
}: {
  householdId: string;
  city: string | null;
  /** CEP da casa: unidade padrão das lojas que escolhem a loja pelo CEP (VTEX) */
  cep?: string | null;
  canEdit: boolean;
  onSaved?: () => void;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [locations, setLocations] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [request, setRequest] = useState("");
  const [addUrl, setAddUrl] = useState("");
  const [addName, setAddName] = useState("");
  const [adding, setAdding] = useState(false);
  const [addMsg, setAddMsg] = useState("");

  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    const supabase = createClient();
    Promise.all([
      supabase.from("stores").select("*").order("name"),
      supabase.from("household_stores").select("store_id, location").eq("household_id", householdId),
    ]).then(([s, hs]) => {
      setStores((s.data ?? []) as Store[]);
      setSelected(new Set((hs.data ?? []).map((r) => r.store_id as string)));
      setLocations(Object.fromEntries((hs.data ?? []).filter((r) => r.location).map((r) => [r.store_id as string, r.location as string])));
      setLoading(false);
    });
  }, [householdId, reloadKey]);

  /** Cola o link do site: loja VTEX entra na hora; outra plataforma vira pedido com o link. */
  async function addStore() {
    if (!addUrl.trim() || adding) return;
    setAdding(true);
    setAddMsg("");
    const { data, error } = await createClient().functions.invoke("precos", {
      body: { action: "add_store", householdId, url: addUrl.trim(), name: addName.trim() },
    });
    setAdding(false);
    if (error) {
      let m = "Não deu para testar o site agora.";
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        try {
          const j = await ctx.json();
          if (j?.error) m = j.error;
        } catch {}
      }
      return setAddMsg(m);
    }
    if (data?.status === "added") {
      setAddMsg(
        data.delivers
          ? `${data.name} entrou nos seus supermercados, com o CEP da casa. Os preços aparecem nos itens com “Vincular sozinho”.`
          : `${data.name} entrou, mas o site diz que não entrega no CEP da casa. Troque o CEP abaixo se quiser ver os preços de outra região.`,
      );
      setAddUrl("");
      setAddName("");
      setReloadKey((k) => k + 1);
      onSaved?.();
    } else {
      setAddMsg(`O site do ${data?.name ?? "supermercado"} usa um sistema que o app ainda não lê. O pedido ficou registrado com o link.`);
      setAddUrl("");
      setAddName("");
    }
  }

  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
  // Loja que atende pelo CEP (VTEX) vale para qualquer cidade
  const byCep = (s: Store) => s.platform === "vtex";
  // Lojas que atendem pelo CEP ou com preço único do site valem para qualquer cidade
  const inCity = (s: Store) => byCep(s) || s.cities.some((c) => c.startsWith("Todo")) || !city || s.cities.some((c) => norm(c) === norm(city));
  const onlyDigits = (v: string) => v.replace(/\D/g, "").slice(0, 8);
  const local = stores.filter(inCity);
  const others = stores.filter((s) => !inCity(s));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    // Sugere a primeira unidade da cidade da casa
    const store = stores.find((s) => s.id === id);
    if (store && byCep(store) && !locations[id] && cep) {
      setLocations((prev) => ({ ...prev, [id]: onlyDigits(cep) }));
      return;
    }
    if (store && !locations[id]) {
      const inCityLoc = store.locations.find((l) => city && norm(l.city) === norm(city)) ?? (store.locations.length === 1 ? store.locations[0] : null);
      if (inCityLoc) setLocations((prev) => ({ ...prev, [id]: inCityLoc.id }));
    }
  }

  async function save() {
    const badCep = stores.find((s) => selected.has(s.id) && byCep(s) && (locations[s.id] ?? "").length !== 8);
    if (badCep) return setMsg(`Informe o CEP de entrega do ${badCep.name} (8 números).`);
    setSaving(true);
    setMsg("");
    const supabase = createClient();
    const { data: current } = await supabase.from("household_stores").select("store_id, location").eq("household_id", householdId);
    const had = new Map((current ?? []).map((r) => [r.store_id as string, (r.location as string | null) ?? null]));
    const add = [...selected].filter((id) => !had.has(id));
    const remove = [...had.keys()].filter((id) => !selected.has(id));
    const changed = [...selected].filter((id) => had.has(id) && (locations[id] ?? null) !== had.get(id));
    const errors = [];
    if (add.length) {
      const { error } = await supabase
        .from("household_stores")
        .insert(add.map((store_id) => ({ household_id: householdId, store_id, location: locations[store_id] ?? null })));
      if (error) errors.push(error);
    }
    for (const id of changed) {
      const { error } = await supabase.from("household_stores").update({ location: locations[id] ?? null }).eq("household_id", householdId).eq("store_id", id);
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
    <div key={s.id} className="rounded-2xl bg-surface-2">
    <label className="flex min-h-14 items-center gap-3 px-4">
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
      {s.status === "planned" && <span className="rounded-full bg-lime px-2.5 py-1 text-xs text-foreground">preços em breve</span>}
      {s.status === "broken" && <span className="rounded-full bg-peach px-2.5 py-1 text-xs text-foreground">coleta com falha</span>}
    </label>
    {selected.has(s.id) && byCep(s) && (
      <div className="px-4 pb-3">
        <label htmlFor={`cep-${s.id}`} className="label">CEP de entrega no {s.name}</label>
        <input
          id={`cep-${s.id}`}
          className="input bg-surface"
          inputMode="numeric"
          placeholder="00000-000"
          value={(locations[s.id] ?? "").replace(/^(\d{5})(\d)/, "$1-$2")}
          disabled={!canEdit}
          onChange={(e) => setLocations((prev) => ({ ...prev, [s.id]: onlyDigits(e.target.value) }))}
        />
        <p className="mt-1 text-xs text-muted">O {s.name} mostra os preços e o estoque da loja que entrega nesse CEP.</p>
      </div>
    )}
    {selected.has(s.id) && !byCep(s) && s.locations?.length > 0 && (
      <div className="px-4 pb-3">
        <label htmlFor={`loc-${s.id}`} className="label">Unidade do {s.name}</label>
        <select
          id={`loc-${s.id}`}
          className="input bg-surface"
          value={locations[s.id] ?? ""}
          disabled={!canEdit}
          onChange={(e) => setLocations((prev) => ({ ...prev, [s.id]: e.target.value }))}
        >
          <option value="">Escolha a loja</option>
          {[...s.locations]
            .sort((a, b) => Number(!!city && norm(b.city) === norm(city)) - Number(!!city && norm(a.city) === norm(city)))
            .map((l) => (
              <option key={l.id} value={l.id}>{l.label}{l.address ? ` (${l.address})` : ""}</option>
            ))}
        </select>
        <p className="mt-1 text-xs text-muted">
          {s.auto_collect ? "Preços atualizados sozinhos 2 vezes por dia." : "Preços atualizados quando alguém da casa abre o item."}
        </p>
      </div>
    )}
    </div>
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
      {canEdit && (
        <div className="space-y-2 rounded-2xl border border-border p-3">
          <p className="font-medium">Adicionar supermercado</p>
          <p className="text-xs text-muted">
            Cole o link do site da loja. Se o app já souber ler esse tipo de site, ela entra na hora, com o CEP da casa; se não, fica registrada como pedido.
          </p>
          <input className="input" inputMode="url" placeholder="https://www.site-do-mercado.com.br" value={addUrl} onChange={(e) => setAddUrl(e.target.value)} aria-label="Link do site do supermercado" />
          <div className="flex gap-2">
            <input className="input" placeholder="Nome (opcional)" maxLength={40} value={addName} onChange={(e) => setAddName(e.target.value)} aria-label="Nome do supermercado" />
            <button type="button" onClick={addStore} disabled={adding || !addUrl.trim()} className="btn-primary shrink-0">
              {adding ? "Testando…" : "Adicionar"}
            </button>
          </div>
          {addMsg && <p role="status" className="text-sm text-muted">{addMsg}</p>}
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="input bg-surface"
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
