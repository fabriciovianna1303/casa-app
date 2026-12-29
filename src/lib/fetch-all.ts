const PAGE = 1000;

/**
 * Lê todas as linhas. O Supabase devolve no máximo 1000 por consulta, sem avisar que cortou.
 * A consulta precisa ter uma ordem fixa (por exemplo, terminar em .order("id")).
 */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const { data, error } = await page(all.length, all.length + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}
