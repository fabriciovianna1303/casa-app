"use client";

/** Escolha de uma opção entre poucas, todas à vista. Quebra a linha em vez de rolar para o lado. */
export function Choice({ label, options, value, onChange }: { label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={`pill pill-soft flex-auto ${o.value === value ? "pill-on" : ""}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
