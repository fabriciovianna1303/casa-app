"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, Cat, Paperclip, Pencil, Phone, Plus, ShoppingBag } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL, formatQty } from "@/lib/format";
import { ageText, formatDay, relativeDays, todaySP } from "@/lib/dates";
import { EVENT_KINDS, kindIcon, kindLabel, reminderState, supplies, weightSeries } from "@/lib/pets";
import { removeAttachment } from "@/lib/attachments";
import type { Pet, PetEvent, PetEventKind, PetPurchase, PetReminder } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { useToast } from "@/components/toast";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/sheet";
import { AttachmentPreview } from "@/components/attachment-field";
import { PetForm, type PetDraft } from "./pet-form";
import { EventForm, type EventDraft } from "./event-form";
import { SupplyForm, type SupplyDraft } from "./supply-form";
import { WeightChart } from "./weight-chart";

type Panel =
  | null
  | { pet: Pet | null }
  | { event: PetEvent | null; initial: Partial<EventDraft> }
  | { supply: PetPurchase | null; initial: Partial<SupplyDraft> };

const petKey = (hh: string) => `casa:pet:${hh}`;

export function PetView() {
  const { household } = useHousehold();
  return <PetViewInner key={household.id} />;
}

function PetViewInner() {
  const { household } = useHousehold();
  const [pets, setPets] = useState<Pet[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [events, setEvents] = useState<PetEvent[]>([]);
  const [reminders, setReminders] = useState<PetReminder[]>([]);
  const [purchases, setPurchases] = useState<PetPurchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [kindFilter, setKindFilter] = useState<PetEventKind | "todos">("todos");

  const loadPets = useCallback(async () => {
    const { data, error } = await createClient().from("pets").select("*").eq("household_id", household.id).order("created_at");
    if (error) setError(ptError(error));
    const list = (data ?? []) as Pet[];
    setPets(list);
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(petKey(household.id));
    } catch {}
    setActiveId((cur) => (list.some((p) => p.id === cur) ? cur : (list.find((p) => p.id === saved) ?? list[0])?.id ?? null));
    if (!list.length) setLoading(false);
  }, [household.id]);

  const loadPet = useCallback(async (petId: string) => {
    const supabase = createClient();
    const [e, r, p] = await Promise.all([
      supabase.from("pet_events").select("*").eq("pet_id", petId).order("event_date", { ascending: false }).order("created_at", { ascending: false }),
      supabase.from("pet_reminders").select("*").eq("pet_id", petId).order("next_date"),
      supabase.from("pet_purchases").select("*").eq("household_id", household.id).or(`pet_id.eq.${petId},pet_id.is.null`).order("purchased_at", { ascending: false }),
    ]);
    const err = e.error ?? r.error ?? p.error;
    if (err) setError(ptError(err));
    setEvents((e.data ?? []) as PetEvent[]);
    setReminders((r.data ?? []) as PetReminder[]);
    setPurchases((p.data ?? []) as PetPurchase[]);
    setLoading(false);
  }, [household.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    loadPets();
  }, [loadPets]);

  useEffect(() => {
    if (!activeId) return;
    try {
      localStorage.setItem(petKey(household.id), activeId);
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca assíncrona no Supabase
    loadPet(activeId);
    const supabase = createClient();
    const channel = supabase
      .channel(`pet:${activeId}:${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pet_events", filter: `household_id=eq.${household.id}` }, () => loadPet(activeId))
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeId, household.id, loadPet]);

  const pet = pets.find((p) => p.id === activeId) ?? null;
  const weights = useMemo(() => weightSeries(events), [events]);
  const currentWeight = weights[weights.length - 1];
  const stock = useMemo(() => supplies(purchases), [purchases]);
  const history = kindFilter === "todos" ? events : events.filter((e) => e.kind === kindFilter);
  const today = todaySP();
  const dueCount = reminders.filter((r) => r.due).length;

  const { show } = useToast();

  async function savePet(current: Pet | null, d: PetDraft) {
    const supabase = createClient();
    if (current) {
      const { error } = await supabase.from("pets").update(d).eq("id", current.id);
      if (error) return setError(ptError(error));
      if (current.photo_path && current.photo_path !== d.photo_path) removeAttachment(current.photo_path);
    } else {
      const { data, error } = await supabase.from("pets").insert({ ...d, household_id: household.id }).select().single();
      if (error) return setError(ptError(error));
      setActiveId((data as Pet).id);
    }
    setPanel(null);
    show(current ? "Ficha salva" : `${d.name} adicionado`);
    loadPets();
  }

  async function deletePet(p: Pet) {
    if (!confirm(`Excluir ${p.name} e todo o histórico? Não dá para desfazer.`)) return;
    const { error } = await createClient().from("pets").delete().eq("id", p.id);
    if (error) return setError(ptError(error));
    setPanel(null);
    setActiveId(null);
    setEvents([]);
    setReminders([]);
    show(`Ficha de ${p.name} excluída`);
    loadPets();
  }

  /** Salva sem esperar o servidor: o painel fecha e o registro aparece na hora; se falhar, a tela volta e mostra o erro. */
  async function saveEvent(current: PetEvent | null, d: EventDraft) {
    if (!pet) return;
    const supabase = createClient();
    const id = current?.id ?? crypto.randomUUID();
    const now = new Date().toISOString();
    setPanel(null);
    setEvents((prev) =>
      current
        ? prev.map((e) => (e.id === id ? { ...e, ...d } : e))
        : [{ ...d, id, pet_id: pet.id, household_id: household.id, created_at: now } as PetEvent, ...prev],
    );
    const { error } = current
      ? await supabase.from("pet_events").update(d).eq("id", id)
      : await supabase.from("pet_events").insert({ ...d, id, pet_id: pet.id, household_id: household.id });
    if (error) {
      setError(ptError(error));
      return loadPet(pet.id);
    }
    show("Registro salvo");
    if (current?.attachment_path && current.attachment_path !== d.attachment_path) removeAttachment(current.attachment_path);
    // Lembretes dependem dos registros (vacina, vermífugo…): só eles são relidos
    const { data } = await supabase.from("pet_reminders").select("*").eq("pet_id", pet.id).order("next_date");
    if (data) setReminders(data as PetReminder[]);
  }

  async function deleteEvent(ev: PetEvent) {
    if (!confirm("Excluir este registro?")) return;
    const { error } = await createClient().from("pet_events").delete().eq("id", ev.id);
    if (error) return setError(ptError(error));
    if (ev.attachment_path) removeAttachment(ev.attachment_path);
    show("Registro excluído");
    setPanel(null);
    if (pet) loadPet(pet.id);
  }

  async function saveSupply(current: PetPurchase | null, d: SupplyDraft) {
    if (!pet) return;
    const supabase = createClient();
    const id = current?.id ?? crypto.randomUUID();
    setPanel(null);
    setPurchases((prev) =>
      current
        ? prev.map((x) => (x.id === id ? { ...x, ...d } : x))
        : [{ ...d, id, pet_id: pet.id, household_id: household.id, created_at: new Date().toISOString() } as PetPurchase, ...prev],
    );
    const { error } = current
      ? await supabase.from("pet_purchases").update(d).eq("id", id)
      : await supabase.from("pet_purchases").insert({ ...d, id, pet_id: pet.id, household_id: household.id });
    if (error) {
      setError(ptError(error));
      return loadPet(pet.id);
    }
    show("Compra salva");
  }

  async function deleteSupply(p: PetPurchase) {
    if (!confirm("Excluir esta compra?")) return;
    const { error } = await createClient().from("pet_purchases").delete().eq("id", p.id);
    if (error) return setError(ptError(error));
    show("Compra excluída");
    setPanel(null);
    if (pet) loadPet(pet.id);
  }

  const newEvent = (initial: Partial<EventDraft> = {}) => setPanel({ event: null, initial });

  return (
    <>
      <PageHeader title={pet?.name ?? "Salem"}>
        {pet && (
          <button onClick={() => setPanel({ pet })} className="btn-icon" aria-label={`Editar ficha de ${pet.name}`}>
            <Pencil className="size-5" />
          </button>
        )}
        {pet && (
          <button onClick={() => newEvent()} className="btn-primary max-md:hidden" aria-label="Novo registro de saúde">
            <Plus className="size-4.5" aria-hidden /> Novo registro
          </button>
        )}
      </PageHeader>

      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-1 pb-6 md:px-6">
        {error && <p role="alert" className="alert-error" onClick={() => setError("")}>{error}</p>}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="h-48 animate-pulse rounded-[28px] bg-surface lg:col-span-2" />
            <div className="h-48 animate-pulse rounded-[28px] bg-surface" />
          </div>
        ) : !pet ? (
          <div className="card flex min-h-72 flex-col justify-between gap-6 bg-lilac p-6 md:p-8">
            <p className="flex items-center gap-2 text-sm"><Cat className="size-4" aria-hidden /> Cuidados do pet</p>
            <div className="space-y-4">
              <p className="headline text-4xl md:text-5xl">
                Cadastre o Salem<span className="text-foreground/55">. Vacinas, vermífugo, peso e compras ficam num lugar só, com lembretes.</span>
              </p>
              <button onClick={() => setPanel({ pet: null })} className="btn-primary">Criar ficha</button>
            </div>
          </div>
        ) : (
          <>
            {pets.length > 0 ? (
              <nav className="flex flex-wrap gap-2" aria-label="Escolher pet">
                {pets.map((p) => (
                  <button key={p.id} onClick={() => setActiveId(p.id)} aria-pressed={p.id === activeId} className={`pill ${p.id === activeId ? "pill-on" : ""}`}>
                    {p.name}
                  </button>
                ))}
                <button onClick={() => setPanel({ pet: null })} className="pill" aria-label="Adicionar outro pet">
                  <Plus className="size-4" aria-hidden /> Pet
                </button>
              </nav>
            ) : null}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <section className="card flex flex-col justify-between gap-6 bg-lilac p-5 lg:col-span-2 md:p-6" aria-label="Ficha">
                <div className="flex items-center gap-4">
                  {pet.photo_path ? (
                    <AttachmentPreview path={pet.photo_path} className="size-16 rounded-full" alt={pet.name} />
                  ) : (
                    <span className="flex size-16 items-center justify-center rounded-full bg-surface/70" aria-hidden><Cat className="size-7" /></span>
                  )}
                  <div className="min-w-0 flex-1 text-sm">
                    <p>{[pet.species === "gato" ? "Gato" : pet.species === "cachorro" ? "Cachorro" : "Pet", pet.breed, pet.sex === "macho" ? "macho" : pet.sex === "femea" ? "fêmea" : null].filter(Boolean).join(" · ")}</p>
                    {pet.birth_date && <p className="text-foreground/70">{ageText(pet.birth_date, today)} · nasceu em {formatDay(pet.birth_date)}</p>}
                  </div>
                </div>
                <p className="headline text-5xl md:text-6xl">
                  {pet.name}{" "}
                  <span className="text-foreground/55">{currentWeight ? `${currentWeight.kg.toLocaleString("pt-BR")} kg` : "sem peso"}</span>
                </p>
                <div className="flex flex-wrap gap-2 text-sm">
                  {pet.neutered != null && <span className="chip">{pet.neutered ? "Castrado" : "Não castrado"}</span>}
                  {pet.microchip && <span className="chip">Microchip {pet.microchip}</span>}
                  {pet.vet_phone ? (
                    <a href={`tel:${pet.vet_phone.replace(/[^\d+]/g, "")}`} className="chip bg-[#141414] text-white">
                      <Phone className="size-3.5" aria-hidden /> {pet.vet_name ?? "Veterinário"}
                    </a>
                  ) : pet.vet_name ? (
                    <span className="chip">{pet.vet_name}</span>
                  ) : null}
                </div>
              </section>

              <section className={`card flex flex-col gap-3 p-5 ${dueCount ? "bg-peach" : ""}`} aria-label="Próximos cuidados">
                <p className="flex items-center gap-2 text-sm"><BellRing className="size-4" aria-hidden /> Próximos cuidados</p>
                {reminders.length === 0 ? (
                  <p className="text-sm text-foreground/70">Nada agendado. Ao registrar vacina ou vermífugo, informe a próxima data para receber o lembrete.</p>
                ) : (
                  <ul className="space-y-2">
                    {reminders.map((r) => {
                      const st = reminderState(r.next_date, r.remind_days, today);
                      return (
                        <li key={r.event_id} className="flex items-center gap-3 rounded-2xl bg-surface/70 p-3">
                          <span aria-hidden>{kindIcon(r.kind)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{kindLabel(r.kind)}{r.title ? ` · ${r.title}` : ""}</span>
                            <span className={`text-xs ${st.tone === "late" ? "font-medium text-danger" : "text-foreground/70"}`}>
                              {st.tone === "late" ? "Atrasado: era " : ""}{formatDay(r.next_date)} ({relativeDays(r.next_date, today)})
                            </span>
                          </span>
                          <button
                            className="pill"
                            onClick={() => {
                              const ev = events.find((e) => e.id === r.event_id);
                              newEvent({ kind: r.kind, title: r.title, dose: ev?.dose ?? null, remind_days: r.remind_days });
                            }}
                          >
                            Feito
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
              <section className="card space-y-3 p-5 lg:col-span-2" aria-label="Peso">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="card-title">Peso</p>
                  <button className="chip" onClick={() => newEvent({ kind: "peso" })}>Registrar peso</button>
                </div>
                <WeightChart points={weights} />
              </section>

              <section className="card space-y-3 bg-sage p-5" aria-label="Compras do pet">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 card-title"><ShoppingBag className="size-4" aria-hidden /> Compras</p>
                  <button className="chip bg-surface" onClick={() => setPanel({ supply: null, initial: {} })}>Registrar</button>
                </div>
                {stock.length === 0 ? (
                  <p className="text-sm text-foreground/70">Registre ração e areia para saber quando devem acabar.</p>
                ) : (
                  <ul className="space-y-2">
                    {stock.map((s) => (
                      <li key={s.key}>
                        <button
                          className="w-full rounded-2xl bg-surface/70 p-3 text-left"
                          onClick={() => setPanel({ supply: null, initial: { ...s.last, purchased_at: today } })}
                          aria-label={`Registrar nova compra de ${s.name}`}
                        >
                          <span className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.name}</span>
                            {s.daysLeft != null && s.daysLeft <= 7 && (
                              <span className="rounded-full bg-[#141414] px-2 py-0.5 text-xs text-white">{s.daysLeft < 0 ? "deve ter acabado" : "acabando"}</span>
                            )}
                          </span>
                          <span className="block text-xs text-foreground/70">
                            {[formatQty(s.last.quantity, s.last.unit), s.last.price_paid != null ? formatBRL(Number(s.last.price_paid)) : null, `em ${formatDay(s.last.purchased_at)}`].filter(Boolean).join(" · ")}
                          </span>
                          {s.runsOut && (
                            <span className="block text-xs text-foreground/70">
                              Acaba por volta de {formatDay(s.runsOut)} ({relativeDays(s.runsOut, today)}){s.basis === "media" ? ", pela média das compras" : ""}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {purchases.length > 0 && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-foreground/70">Todas as compras ({purchases.length})</summary>
                    <ul className="mt-2 space-y-1">
                      {purchases.map((p) => (
                        <li key={p.id}>
                          <button className="flex w-full gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-surface/70" onClick={() => setPanel({ supply: p, initial: p })}>
                            <span className="flex-1 truncate">{p.item_name}</span>
                            <span className="text-foreground/70">{formatDay(p.purchased_at)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            </div>

            <section className="card space-y-3 p-2 md:p-3" aria-label="Histórico de saúde">
              <div className="flex items-center gap-2 px-3 pt-3">
                <p className="flex-1 card-title">Histórico</p>
                <button className="btn-primary text-sm" onClick={() => newEvent()}><Plus className="size-4" aria-hidden /> Registro</button>
              </div>
              <nav className="flex flex-wrap gap-2" aria-label="Filtrar histórico">
                {[{ id: "todos" as const, label: "Todos", icon: "" }, ...EVENT_KINDS].map((k) => (
                  <button key={k.id} onClick={() => setKindFilter(k.id)} aria-pressed={kindFilter === k.id} className={`pill pill-soft ${kindFilter === k.id ? "pill-on" : ""}`}>
                    {k.label}
                  </button>
                ))}
              </nav>
              {history.length === 0 ? (
                <p className="px-3 pb-3 text-sm text-muted">Nenhum registro ainda.</p>
              ) : (
                <ul>
                  {history.map((ev) => (
                    <li key={ev.id}>
                      <button className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-surface-2" onClick={() => setPanel({ event: ev, initial: ev })}>
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2" aria-hidden>{kindIcon(ev.kind)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">
                            {kindLabel(ev.kind)}
                            {ev.title ? ` · ${ev.title}` : ""}
                            {ev.weight_kg != null ? ` · ${Number(ev.weight_kg).toLocaleString("pt-BR")} kg` : ""}
                          </span>
                          <span className="block truncate text-xs text-muted">
                            {[formatDay(ev.event_date), ev.dose, ev.vet, ev.next_date ? `próxima ${formatDay(ev.next_date)}` : null].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        {ev.attachment_path && <Paperclip className="size-4 shrink-0 text-muted" aria-label="tem anexo" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <Sheet open={!!panel && "pet" in panel} title={panel && "pet" in panel && panel.pet ? "Ficha" : "Novo pet"} onClose={() => setPanel(null)}>
        {panel && "pet" in panel && (
          <PetForm
            householdId={household.id}
            pet={panel.pet}
            onSave={(d) => savePet(panel.pet, d)}
            onDelete={panel.pet ? () => deletePet(panel.pet!) : undefined}
          />
        )}
      </Sheet>
      <Sheet open={!!panel && "event" in panel} title={panel && "event" in panel && panel.event ? "Editar registro" : "Novo registro"} onClose={() => setPanel(null)}>
        {panel && "event" in panel && (
          <EventForm
            householdId={household.id}
            initial={panel.initial}
            editing={!!panel.event}
            defaultVet={pet?.vet_name ?? null}
            onSave={(d) => saveEvent(panel.event, d)}
            onDelete={panel.event ? () => deleteEvent(panel.event!) : undefined}
          />
        )}
      </Sheet>
      <Sheet open={!!panel && "supply" in panel} title={panel && "supply" in panel && panel.supply ? "Editar compra" : "Registrar compra"} onClose={() => setPanel(null)}>
        {panel && "supply" in panel && (
          <SupplyForm
            initial={panel.initial}
            known={[...new Set(purchases.map((p) => p.item_name))]}
            onSave={(d) => saveSupply(panel.supply, d)}
            onDelete={panel.supply ? () => deleteSupply(panel.supply!) : undefined}
          />
        )}
      </Sheet>
    </>
  );
}
