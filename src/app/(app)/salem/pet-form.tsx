"use client";

import { useState } from "react";
import { AttachmentField } from "@/components/attachment-field";
import type { Pet } from "@/lib/types";

export type PetDraft = Omit<Pet, "id" | "household_id">;

export function PetForm({
  householdId,
  pet,
  onSave,
  onDelete,
}: {
  householdId: string;
  pet: Pet | null;
  onSave: (draft: PetDraft) => Promise<void> | void;
  onDelete?: () => void;
}) {
  const [d, setD] = useState<PetDraft>({
    name: pet?.name ?? "",
    species: pet?.species ?? "gato",
    breed: pet?.breed ?? "",
    sex: pet?.sex ?? null,
    birth_date: pet?.birth_date ?? "",
    microchip: pet?.microchip ?? "",
    neutered: pet?.neutered ?? null,
    vet_name: pet?.vet_name ?? "",
    vet_phone: pet?.vet_phone ?? "",
    vet_notes: pet?.vet_notes ?? "",
    photo_path: pet?.photo_path ?? null,
  });
  const set = <K extends keyof PetDraft>(k: K, v: PetDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const clean = (v: string | null) => (v && v.trim() ? v.trim() : null);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          ...d,
          name: d.name.trim(),
          breed: clean(d.breed),
          birth_date: clean(d.birth_date),
          microchip: clean(d.microchip),
          vet_name: clean(d.vet_name),
          vet_phone: clean(d.vet_phone),
          vet_notes: clean(d.vet_notes),
        });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pname" className="label">Nome</label>
          <input id="pname" className="input" value={d.name} onChange={(e) => set("name", e.target.value)} required placeholder="Salem" />
        </div>
        <div>
          <label htmlFor="pspecies" className="label">Espécie</label>
          <select id="pspecies" className="input" value={d.species} onChange={(e) => set("species", e.target.value)}>
            <option value="gato">Gato</option>
            <option value="cachorro">Cachorro</option>
            <option value="outro">Outro</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pbirth" className="label">Nascimento</label>
          <input id="pbirth" type="date" className="input" value={d.birth_date ?? ""} onChange={(e) => set("birth_date", e.target.value)} />
        </div>
        <div>
          <label htmlFor="pbreed" className="label">Raça</label>
          <input id="pbreed" className="input" value={d.breed ?? ""} onChange={(e) => set("breed", e.target.value)} placeholder="SRD" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="psex" className="label">Sexo</label>
          <select id="psex" className="input" value={d.sex ?? ""} onChange={(e) => set("sex", (e.target.value || null) as PetDraft["sex"])}>
            <option value="">—</option>
            <option value="macho">Macho</option>
            <option value="femea">Fêmea</option>
          </select>
        </div>
        <div>
          <label htmlFor="pneut" className="label">Castrado</label>
          <select id="pneut" className="input" value={d.neutered == null ? "" : d.neutered ? "sim" : "nao"} onChange={(e) => set("neutered", e.target.value === "" ? null : e.target.value === "sim")}>
            <option value="">—</option>
            <option value="sim">Sim</option>
            <option value="nao">Não</option>
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="pchip" className="label">Microchip</label>
        <input id="pchip" className="input" inputMode="numeric" value={d.microchip ?? ""} onChange={(e) => set("microchip", e.target.value)} />
      </div>
      <AttachmentField householdId={householdId} folder="pets" value={d.photo_path} onChange={(v) => set("photo_path", v)} label="Foto" accept="image/*" />
      <p className="pt-2 text-lg font-medium tracking-[-0.02em]">Veterinário</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pvet" className="label">Nome ou clínica</label>
          <input id="pvet" className="input" value={d.vet_name ?? ""} onChange={(e) => set("vet_name", e.target.value)} />
        </div>
        <div>
          <label htmlFor="pvetphone" className="label">Telefone</label>
          <input id="pvetphone" type="tel" className="input" value={d.vet_phone ?? ""} onChange={(e) => set("vet_phone", e.target.value)} placeholder="(15) 9…" />
        </div>
      </div>
      <div>
        <label htmlFor="pvetnotes" className="label">Endereço e outros contatos</label>
        <input id="pvetnotes" className="input" value={d.vet_notes ?? ""} onChange={(e) => set("vet_notes", e.target.value)} />
      </div>
      <div className="flex gap-2">
        {onDelete && <button type="button" onClick={onDelete} className="btn-secondary flex-1 text-danger">Apagar pet</button>}
        <button type="submit" className="btn-primary flex-1">Salvar</button>
      </div>
    </form>
  );
}
