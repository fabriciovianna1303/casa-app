// Busca de um item em todas as lojas da casa, para escolher o produto equivalente em cada uma.
import { fits, soldByKg } from "./match.ts";
import { hasBrand, lineUp, type Lineup, type Option, type Want } from "./lineup.ts";
import { AdapterError, type Candidate, type FetchLike, type StoreAdapter } from "./types.ts";
import { packText } from "./units.ts";

export type StoreSearch = { id: string; location: string; adapter: Pick<StoreAdapter, "search"> };
export type FoundOption = Candidate & Pick<Option, "pinned" | "current">;

const PAUSE_MS = 200;

/** Tenta as buscas em ordem até uma servir. Uma busca que falha não impede a próxima; o erro só sobe se nenhuma respondeu. */
export async function searchUntil<T>(store: StoreSearch, tries: string[], fetchFn: FetchLike, accept: (found: Candidate[]) => T | null, pauseMs = PAUSE_MS): Promise<T | null> {
  let answered = false;
  let failure: unknown = null;
  for (const [i, terms] of tries.entries()) {
    if (i && pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    try {
      const got = accept(await store.adapter.search(terms, store.location, fetchFn));
      answered = true;
      if (got) return got;
    } catch (e) {
      failure = e;
    }
  }
  if (!answered && failure) throw failure;
  return null;
}

/**
 * Duas rodadas: a primeira procura pelo nome do item; escolhida a base, as lojas onde ela não apareceu igual são
 * procuradas de novo pela marca e pelo tamanho dela (a busca da loja mostra só os primeiros resultados).
 */
export async function gather(
  stores: StoreSearch[],
  want: Want & { tries: string[] },
  fetchFn: FetchLike,
  opts: { pinned?: Map<string, FoundOption[]>; isCurrent?: (storeId: string, externalId: string) => boolean; pauseMs?: number } = {},
): Promise<{ lineup: Lineup<FoundOption> | null; failed: Map<string, string> }> {
  const found = new Map<string, FoundOption[]>(opts.pinned ?? []);
  const failed = new Map<string, string>();
  const mark = (storeId: string, list: Candidate[]): FoundOption[] => list.map((c) => ({ ...c, current: opts.isCurrent?.(storeId, c.externalId) ?? false }));

  // Lojas ao mesmo tempo (cada uma é um site); dentro de cada loja, uma busca por vez
  await Promise.all(
    stores.map(async (s) => {
      try {
        // Para na primeira busca que traz a marca de referência; sem ela em nenhuma, vale tudo o que apareceu
        const seen = new Map<string, Candidate>();
        await searchUntil(s, want.tries, fetchFn, (l) => {
          for (const c of l) seen.set(c.externalId, c);
          const base = lineUp(new Map([[s.id, l]]), want)?.base;
          return base && hasBrand(base, want) ? l : null;
        }, opts.pauseMs);
        found.set(s.id, mark(s.id, [...seen.values()]));
      } catch (e) {
        failed.set(s.id, e instanceof AdapterError ? e.message : "A loja não respondeu");
      }
    }),
  );

  const lineup = lineUp(found, want);
  if (!lineup) return { lineup, failed };
  const { base, basePack, stores: chosen } = lineup;
  const again = stores.filter((s) => !failed.has(s.id) && chosen.get(s.id)?.match.level !== "identical");
  const terms = [want.product, base.brand, basePack && !soldByKg(base.name) ? packText(basePack).replace(" ", "") : null].filter(Boolean).join(" ").slice(0, 80);
  if (!again.length || !base.brand || want.tries.includes(terms)) return { lineup, failed };
  await Promise.all(
    again.map(async (s) => {
      // A segunda busca é um extra: se falhar, vale o que a primeira achou
      const more = await s.adapter.search(terms, s.location, fetchFn).catch(() => []);
      const seen = new Set((found.get(s.id) ?? []).map((o) => o.externalId));
      found.set(s.id, [...(found.get(s.id) ?? []), ...mark(s.id, more.filter((c) => !seen.has(c.externalId) && fits(c.name, want.product, want.variety, c.brand)))]);
    }),
  );
  return { lineup: lineUp(found, want), failed };
}
