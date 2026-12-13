import { describe, expect, it } from "vitest";
import { alignReceipt, listItemPatch } from "../receipt-save";
import type { GroceryItem } from "../types";

// Compra real (Confiança, dez/2026): 37 linhas na nota, 36 registradas (a taxa de entrega ficou de fora)
const lines: [string, number, number][] = [
  ["SALS.HOT DOG PERD.kg", 0.494, 12.96], ["BANANA PRATA kg", 0.9, 9.95], ["QJ.GORG.QUATA PECA kg", 0.154, 89.86], ["LG.TP.CALAB.PERDIG.kg", 0.422, 29.9],
  ["LOMBO SUINO BAND.kg", 0.428, 19.98], ["LOMBO SUINO BAND.kg", 0.452, 19.98], ["PAO PULLMAN 480g", 1, 8.48], ["PALMITO LAPAP 300G", 1, 22.9],
  ["EXTR.ELEF.130g", 2, 4.7], ["SABON.LIQ.DOVE 250ML", 2, 9.9], ["FANTA LARANJA ZERO 2L", 2, 8.49], ["BISC.BAUD.MAIZENA 170g", 1, 3.69],
  ["TAXA ENTREGA E-COM.LOC", 1, 18.9],
];
const purchases = lines.filter(([n]) => !n.startsWith("TAXA")).map(([name, quantity, price_paid]) => ({ name, quantity, price_paid }));

describe("reler a nota de uma compra já registrada", () => {
  it("liga cada compra à sua linha (mesma ordem, preço e quantidade), inclusive itens repetidos", () => {
    const map = alignReceipt(purchases, lines.map(([, quantity, unitPrice]) => ({ quantity, unitPrice })));
    expect(map.size).toBe(12);
    for (const [p, idx] of map) expect(lines[idx][0]).toBe(p.name);
    // Os dois lombos com o mesmo preço ficam com linhas diferentes
    const lombos = purchases.filter((p) => p.name.startsWith("LOMBO")).map((p) => map.get(p));
    expect(new Set(lombos).size).toBe(2);
  });

  it("marca comprada troca a preferida; tamanho vai para a lista; nada muda → null", () => {
    const item = { id: "1", name: "Salsicha", preferred_brand: "Sadia", variety: null, quantity: null, unit: null } as unknown as GroceryItem;
    expect(listItemPatch(item, { brand: "Perdigão", variety: "hot dog", pack: null })).toEqual({ preferred_brand: "Perdigão", variety: "hot dog", auto_checked_at: null });
    const pao = { id: "2", name: "Pão de forma", preferred_brand: "Pullman", variety: null, quantity: 480, unit: "g" } as unknown as GroceryItem;
    expect(listItemPatch(pao, { brand: "PULLMAN", variety: null, pack: { qty: 480, unit: "g" } })).toBeNull();
  });
});
