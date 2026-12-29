// Para um item da lista, qual produto comparar em cada loja. As lojas são olhadas juntas: em vez do mais barato de cada
// uma (que dava arroz de cinco marcas), procura o produto que existe igual em mais lojas e, onde ele falta, o mais parecido.
// Entre opções equivalentes, a mais barata. Código puro.
import { fits, matcher, soldByKg, type Described, type Match } from "./match.ts";
import { compatiblePack, type Pack } from "./units.ts";

export type Option = Described & {
  price: number | null;
  available: boolean;
  /** Escolhido à mão pela pessoa: vira a base da comparação e não é trocado. */
  pinned?: boolean;
  /** Já é o produto acompanhado nesta loja: em empate, fica (o histórico não troca de produto à toa). */
  current?: boolean;
};

export type Want = {
  /** O item com o tipo: "Arroz parboilizado". */
  product: string;
  /** Tipo do item quando `product` é só o nome: libera as palavras dele ("doce" em "Batata"). */
  variety?: string | null;
  /** Marcas pedidas; vazio aceita qualquer uma. */
  brands?: string[];
  /** Tamanho pedido na lista. */
  size?: Pack | null;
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

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/['’.]/g, "").trim();
const isBrand = (o: Described, brand: string) => norm(`${o.brand ?? ""} ${o.name}`).includes(norm(brand));

/** Pedido sem detalhe ("Ketchup") prefere a versão comum à de bacon com cebola. */
const EXTRA_WORD = 1.2;
/** Quanto vale achar o produto numa loja: igual pesa mais que parecido, e parecido pesa mais que nada. */
const score = (m: Entry<unknown>["match"]) => (m.level === "identical" ? 3 : Math.max(0.5, 1.6 - 0.3 * m.distance));

export function lineUp<T extends Option>(byStore: Map<string, T[]>, want: Want): Lineup<T> | null {
  const { compare, priceAsBase, extras, packOf } = matcher(want.product);
  const brands = (want.brands ?? []).filter((b) => b.trim());
  const pools = new Map<string, T[]>();
  for (const [store, options] of byStore) {
    const live = options.filter((o) => o.available && o.price != null && o.price > 0);
    const pinned = live.filter((o) => o.pinned);
    // A escolha da pessoa vale mesmo que o nome não bata com o do item
    const pool = pinned.length
      ? pinned
      : live.filter((o) => {
          if (!fits(o.name, want.product, want.variety)) return false;
          if (brands.length && !brands.some((b) => isBrand(o, b))) return false;
          const pack = packOf(o);
          return !want.size || (!!pack && (soldByKg(o.name) || compatiblePack(want.size, pack)));
        });
    if (pool.length) pools.set(store, pool);
  }
  const all = [...pools.values()].flat();
  const pinned = all.filter((o) => o.pinned);

  let best: { lineup: Lineup<T>; score: number; total: number } | null = null;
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
    if (!best || points > best.score + 1e-9 || (Math.abs(points - best.score) <= 1e-9 && mean < best.total)) {
      best = { lineup: { base, basePack: pack, stores }, score: points, total: mean };
    }
  }
  return best?.lineup ?? null;
}
