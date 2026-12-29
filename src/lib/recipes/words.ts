import { itemKey } from "./shopping";
import { normText } from "./search";

const STOP = new Set("a o as os e ou de do da dos das em no na nos nas com para por ao um uma se que".split(" "));
/** Grafias diferentes do mesmo ingrediente */
const SAME: Record<string, string[]> = {
  mucarela: ["mussarela"], mozarela: ["mussarela"], mozzarella: ["mussarela"], muzarela: ["mussarela"],
  maisena: ["amido", "milho"], maizena: ["amido", "milho"], iogurt: ["iogurte"],
};

/** Palavras que importam, sem acento e no singular: "2 Pimentas-do-reino" → ["2", "pimenta", "reino"] */
export function words(text: string): string[] {
  return normText(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .flatMap((w) => {
      const k = itemKey(w);
      return SAME[k] ?? [k];
    });
}
