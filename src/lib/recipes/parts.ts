/** Partes da receita (massa, recheio) e os passos em que cada ingrediente entra. Código puro. */

/** Troca os números dos passos depois de mover ou tirar um; `to` devolve nulo para o passo que não existe mais. */
export function remapSteps(usedIn: number[], to: (n: number) => number | null): number[] {
  return [...new Set(usedIn.map(to).filter((n): n is number => n != null && n >= 1))].sort((a, b) => a - b);
}

/** Junta as linhas da mesma parte, na ordem em que as partes aparecem. Receita sem partes vira um grupo só, sem nome. */
export function bySection<T extends { section: string | null }>(lines: T[]): { section: string | null; lines: T[] }[] {
  const groups = new Map<string, { section: string | null; lines: T[] }>();
  for (const l of lines) {
    const k = l.section?.trim().toLowerCase() ?? "";
    const g = groups.get(k) ?? { section: l.section?.trim() || null, lines: [] };
    g.lines.push(l);
    groups.set(k, g);
  }
  return [...groups.values()];
}

export type SendUndo = { name: string; status: "removed" | "reduced" | "stays" | "bought" };

/** "O envio de “Bolo” foi desfeito. Saiu da lista: Farinha. Diminuiu: Ovos." */
export function undoMessage(results: SendUndo[], title: string): string {
  const of = (s: SendUndo["status"]) => results.filter((r) => r.status === s).map((r) => r.name);
  const [gone, less, kept, bought] = [of("removed"), of("reduced"), of("stays"), of("bought")];
  return [
    `O envio de “${title}” foi desfeito.`,
    gone.length ? `${gone.length === 1 ? "Saiu" : "Saíram"} da lista: ${gone.join(", ")}.` : "",
    less.length ? `Diminuiu: ${less.join(", ")}.` : "",
    kept.length ? `${kept.length === 1 ? "Continua" : "Continuam"} na lista: ${kept.join(", ")}.` : "",
    bought.length ? `Já marcado como comprado, não mudou: ${bought.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
}
