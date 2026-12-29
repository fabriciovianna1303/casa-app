// Para um item da lista, qual produto comparar em cada loja. As lojas são olhadas juntas: em vez do mais barato de cada
// uma (que dava arroz de cinco marcas), procura o produto que existe igual em mais lojas e, onde ele falta, o mais parecido.
// Entre opções equivalentes, a mais barata. Código puro.
import { fits, isFresh, matcher, MAX_SIZE_RATIO, soldByKg, type Described, type Difference, type Match } from "./match.ts";
import { words } from "./pick.ts";
import { compatiblePack, isPortions, packText, plain, type Pack } from "./units.ts";

export type Option = Described & {
  price: number | null;
  available: boolean;
  /** Escolhido à mão pela pessoa: vira a base da comparação e não é trocado. */
  pinned?: boolean;
  /** Já é o produto acompanhado nesta loja: em empate, fica (o histórico não troca de produto à toa). */
  current?: boolean;
};

export type Want = {
  /** O nome do item: "Pão de forma". */
  product: string;
  /** Tipo, marca e tamanho são a referência da casa (em geral, o que veio no cupom): o produto que combina com eles vira a
   *  base; na loja que não o tem, entra o mais parecido, com o que muda. */
  variety?: string | null;
  brand?: string | null;
  /** Outras marcas que a pessoa listou: aí só valem estas e a de referência. */
  accepted?: string[];
  size?: Pack | null;
  /** Tamanho da última compra, quando o item não diz o tamanho: prefere um parecido, mas não exclui os outros. */
  usual?: Pack | null;
};

export type Entry<T> = {
  option: T;
  match: Exclude<Match, { level: "incompatible" }>;
  /** Preço na mesma quantidade da base (igual ao de prateleira quando o tamanho é o mesmo). */
  comparable: number;
  /** Tamanho usado na conta (1 kg quando o preço é do kg). */
  pack: Pack | null;
};
export type Lineup<T> = { base: T; basePack: Pack | null; stores: Map<string, Entry<T>> };

/** "Coca Cola", "Coca-Cola" e "CocaCola" são a mesma marca. */
function isBrand(o: Described, brand: string): boolean {
  const parts = (s: string) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);
  const want = parts(brand).join("");
  return [o.brand ?? "", o.name].some((text) => {
    const list = parts(text);
    return list.some((_, i) => [1, 2, 3, 4].some((n) => list.slice(i, i + n).join("") === want));
  });
}

/** O produto é da marca de referência? Em hortifrúti a marca não conta. */
export const hasBrand = (o: Described, want: Want) => !want.brand?.trim() || isFresh(want.product) || isBrand(o, want.brand.trim());

/** Pedido sem detalhe ("Ketchup") prefere a versão comum à de bacon com cebola. */
const EXTRA_WORD = 1.2;
/** Quanto vale achar o produto numa loja: igual pesa mais que parecido, e parecido pesa mais que nada. */
const score = (m: Entry<unknown>["match"]) => (m.level === "identical" ? 3 : Math.max(0.5, 1.6 - 0.3 * m.distance));

/** Até o dobro ou a metade do tamanho pedido; mais que isso já é outra compra. */
const nearSize = (size: Pack, pack: Pack | null) => !!pack && pack.unit === size.unit && Math.max(size.qty, pack.qty) / Math.min(size.qty, pack.qty) <= MAX_SIZE_RATIO;

export function lineUp<T extends Option>(byStore: Map<string, T[]>, want: Want): Lineup<T> | null {
  const { compare, priceAsBase, extras, packOf } = matcher(want.product);
  const accepted = (want.accepted ?? []).filter((b) => b.trim());
  // "Maizena" e "maisena" são a mesma palavra
  const terms = (s: string) => words(s).map((w) => w.replace(/z/g, "s"));
  const kinds = terms(want.variety ?? "").filter((w) => !terms(want.product).includes(w));
  const hasVariety = (o: Described) => kinds.every((w) => terms(o.name).some((n) => n.startsWith(w) || (n.length >= 4 && w.startsWith(n))));
  const hasSize = (pack: Pack | null) => !want.size || compatiblePack(want.size, pack);
  const usual = want.size || isFresh(want.product) ? null : want.usual;
  const hasUsual = (o: T) => !usual || soldByKg(o.name) || nearSize(usual, packOf(o));
  /** O quanto o produto é a referência da casa: a marca pesa mais que o tipo, e o tipo mais que o tamanho. */
  const wishes = (o: T) => (hasBrand(o, want) ? 4 : 0) + (hasVariety(o) ? 2 : 0) + (hasSize(packOf(o)) && hasUsual(o) ? 1 : 0);
  const wantsPortions = /\b(saches?|sachets?|sticks?|envelopes?)\b/.test(plain(`${want.product} ${want.variety ?? ""}`));
  const pools = new Map<string, T[]>();
  for (const [store, options] of byStore) {
    const live = options.filter((o) => o.available && o.price != null && o.price > 0);
    const pinned = live.filter((o) => o.pinned);
    // A escolha da pessoa vale mesmo que o nome não bata com o do item
    const pool = pinned.length
      ? pinned
      : live.filter((o) => {
          if (!fits(o.name, want.product, want.variety, o.brand)) return false;
          // Caixa de sachês não entra no lugar do pacote, nem quando é a única da loja; só se o item pedir
          if (!wantsPortions && isPortions(o.name)) return false;
          if (accepted.length && ![want.brand ?? "", ...accepted].some((b) => b.trim() && isBrand(o, b.trim()))) return false;
          return !want.size || isFresh(want.product) || soldByKg(o.name) || nearSize(want.size, packOf(o));
        });
    if (pool.length) pools.set(store, pool);
  }
  const all = [...pools.values()].flat();
  const pinned = all.filter((o) => o.pinned);

  let best: { lineup: Lineup<T>; wishes: number; score: number; total: number } | null = null;
  for (const base of pinned.length ? pinned : all) {
    const stores = new Map<string, Entry<T>>();
    let points = 0;
    let total = 0;
    for (const [store, pool] of pools) {
      let pick: Entry<T> | null = null;
      for (const option of pool) {
        const match = compare(base, option);
        if (match.level === "incompatible") continue;
        const entry: Entry<T> = { option, match, comparable: priceAsBase(base, option, option.price!), pack: packOf(option) };
        if (!pick || match.distance < pick.match.distance || (match.distance === pick.match.distance && entry.comparable < pick.comparable)) pick = entry;
      }
      if (!pick) continue;
      stores.set(store, pick);
      points += score(pick.match) + (pick.option.current ? 0.1 : 0);
      total += pick.comparable;
    }
    points -= EXTRA_WORD * Math.min(4, extras(base));
    const pack = packOf(base);
    // Desempate pelo preço médio por medida, para um pacote maior não parecer mais caro
    const mean = total / stores.size / (pack?.qty ?? 1);
    const wish = base.pinned ? 0 : wishes(base);
    const better = !best || wish > best.wishes || (wish === best.wishes && (points > best.score + 1e-9 || (Math.abs(points - best.score) <= 1e-9 && mean < best.total)));
    if (better) best = { lineup: { base, basePack: pack, stores }, wishes: wish, score: points, total: mean };
  }
  if (!best) return null;
  if (!best.lineup.base.pinned) addMissing(best.lineup);
  return best.lineup;

  /** Nenhuma loja tem a referência: a base já é um similar, e todas as lojas precisam dizer isso. */
  function addMissing({ base, basePack, stores }: Lineup<T>) {
    const [noVariety, noSize] = [!hasVariety(base), !hasSize(basePack) && !isFresh(want.product)];
    for (const e of stores.values()) {
      const more: Difference[] = [];
      if (!hasBrand(e.option, want)) more.push({ kind: "marca", text: e.option.brand ? `marca ${e.option.brand} em vez de ${want.brand!.trim()}` : `não é ${want.brand!.trim()}` });
      if (noVariety && !hasVariety(e.option)) more.push({ kind: "versao", text: `não informa “${want.variety!.trim()}”` });
      if (noSize && e.pack && !hasSize(e.pack)) more.push({ kind: "tamanho", text: `${packText(e.pack)} em vez de ${packText(want.size!)}` });
      if (!more.length) continue;
      const rest = e.match.differences.filter((d) => !more.some((m) => m.kind === d.kind));
      e.match = { level: "similar", differences: [...more, ...rest], distance: e.match.distance + more.length };
    }
  }
}
