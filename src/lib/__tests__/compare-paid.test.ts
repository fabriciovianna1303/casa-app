import { describe, expect, it } from "vitest";
import { compareWithPaid, paidPack } from "../prices";

const product = (name: string, last_price: number) => ({ name, last_price, pack_qty: null, pack_unit: null });

describe("preço da loja contra o preço pago", () => {
  it("comprado por peso: compara o quilo, não o quilo com o pacote", () => {
    const paid = { price: 89.86, pack: paidPack({ unit: "kg" }) };
    expect(compareWithPaid(product("Queijo Gorgonzola Quatá Pedaço 150g", 19.35), paid)).toMatchObject({ direction: "up", pct: 43.6, diff: 5.87 });
  });
  it("tamanhos diferentes: a diferença é na embalagem da loja", () => {
    const paid = { price: 10, pack: paidPack({ unit: "un", pack_qty: 500, pack_unit: "g" }) };
    expect(compareWithPaid(product("Pão de Forma 250g", 4), paid)).toMatchObject({ direction: "down", pct: -20, diff: -1 });
  });
  it("sem tamanho na compra, embalagem com embalagem", () => {
    expect(compareWithPaid(product("Salgadinho 160g", 11), { price: 10, pack: null })).toMatchObject({ pct: 10, diff: 1 });
  });
});
