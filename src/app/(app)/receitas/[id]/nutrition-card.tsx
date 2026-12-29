import type { NutritionEstimate } from "@/lib/recipes/nutrition";

const n = (v: number) => Math.round(v).toLocaleString("pt-BR");

/** Nutrição estimada por porção (ou da receita toda, quando ela não informa porções). */
export function NutritionCard({ estimate, servings }: { estimate: NutritionEstimate; servings: number | null }) {
  const { total, missing } = estimate;
  const by = servings || 1;
  return (
    <details className="rounded-2xl bg-surface-2 p-4 text-sm" data-testid="nutrition">
      <summary className="cursor-pointer">
        Nutrição estimada{total ? `: ${n(total.kcal / by)} kcal ${servings ? "por porção" : "na receita toda"}` : ""}
      </summary>
      <div className="mt-3 space-y-2">
        {total ? (
          <dl className="grid grid-cols-3 gap-2">
            {([["Proteína", total.protein], ["Carboidrato", total.carbs], ["Gordura", total.fat]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-muted">{k}</dt><dd className="text-lg font-medium tabular-nums">{n(v / by)} g</dd></div>
            ))}
          </dl>
        ) : (
          <p>Faltam dados de muitos ingredientes para estimar.</p>
        )}
        {missing.length > 0 && <p className="text-muted">Sem peso ou dado conhecido, fora da conta: {missing.join(", ")}.</p>}
        <p className="text-muted">Soma dos ingredientes crus, sem contar perdas no preparo. Fonte: TACO (Unicamp). Não substitui orientação de nutricionista.</p>
      </div>
    </details>
  );
}
