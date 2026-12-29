/** As opções de um mercado para um item: o produto vem primeiro; marca, tipo e peso são preferências. Código puro. */
import { hasBrand } from "../../supabase/functions/_shared/prices/lineup";
import { fits, isFresh, soldByKg } from "../../supabase/functions/_shared/prices/match";
import { hasAllWords, searchTerms } from "../../supabase/functions/_shared/prices/pick";
import { parsePack, type Pack } from "./prices";
import type { PriceCandidate } from "./types";

/** O que a casa prefere; nulo = tanto faz. */
export type Prefs = { variety: string | null; brand: string | null; pack: Pack | null };
export type MarketOption = { c: PriceCandidate; pack: Pack | null; /** O que muda em relação ao cadastro; vazio = igual. */ differs: ("marca" | "tipo" | "peso")[] };
export type MarketOptions = { live: MarketOption[]; out: MarketOption[]; other: MarketOption[]; /** A marca preferida: à venda, sem estoque ou nem aparece. */ brand: "ok" | "out" | "none" };

/** O que procurar no site, uma busca por vez: pelo produto e, com marca preferida, também por ela (o site só mostra os primeiros). */
export function optionQueries(name: string, on: Prefs): string[] {
  const base = searchTerms(name, on.variety);
  return [...new Set([base, searchTerms(base, on.brand), searchTerms(name, null)])];
}

const samePack = (a: Pack, b: Pack) => a.unit === b.unit && Math.abs(a.qty / b.qty - 1) < 0.03;

/** Separa e ordena o que o mercado tem. `mine` é o cadastro (diz o que é similar); `on` são as preferências ligadas (dizem a ordem). */
export function marketOptions(found: PriceCandidate[], name: string, mine: Prefs, on: Prefs): MarketOptions {
  const isMine = (c: PriceCandidate) => hasBrand(c, { product: name, brand: mine.brand });
  const list = [...new Map(found.map((c) => [c.externalId, c])).values()]
    .filter((c) => hasAllWords(c.name, name))
    .map((c): MarketOption => {
      const pack = c.pack ?? parsePack(c.name);
      const differs: MarketOption["differs"] = [];
      if (!isMine(c)) differs.push("marca");
      if (mine.variety && !hasAllWords(c.name, mine.variety)) differs.push("tipo");
      if (mine.pack && pack && !isFresh(name) && !soldByKg(c.name) && !samePack(mine.pack, pack)) differs.push("peso");
      return { c, pack, differs };
    });
  const same = list.filter((o) => fits(o.c.name, name, null, o.c.brand));
  const far = (o: MarketOption) =>
    (on.brand && o.differs.includes("marca") ? 4 : 0) +
    (on.variety && o.differs.includes("tipo") ? 2 : 0) +
    // Peso mais parecido primeiro: 400 g antes de 170 g para quem compra 450 g
    (on.pack && o.differs.includes("peso") ? (o.pack!.unit === on.pack.unit ? Math.min(1.9, Math.abs(Math.log(o.pack!.qty / on.pack.qty))) : 1.9) : 0);
  const each = (o: MarketOption) => (o.c.price ?? Infinity) / (o.pack?.qty ?? 1);
  const sorted = (l: MarketOption[]) => l.sort((a, b) => far(a) - far(b) || each(a) - each(b));
  const isLive = (o: MarketOption) => o.c.available && o.c.price != null && o.c.price > 0;
  const branded = same.filter((o) => isMine(o.c));
  return {
    live: sorted(same.filter(isLive)),
    out: sorted(same.filter((o) => !isLive(o))),
    other: sorted(list.filter((o) => !same.includes(o) && isLive(o))),
    brand: branded.some(isLive) ? "ok" : branded.length ? "out" : "none",
  };
}

const WORD = { marca: "outra marca", tipo: "outro tipo", peso: "outro peso" };
/** "Outra marca, outro peso" */
export function differsText(o: MarketOption): string {
  const t = o.differs.map((d) => WORD[d]).join(", ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
