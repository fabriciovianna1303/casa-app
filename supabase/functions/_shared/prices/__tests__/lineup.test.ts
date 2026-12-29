import { describe, expect, it } from "vitest";
import { gather, searchUntil, type StoreSearch } from "../gather.ts";
import { lineUp, type Option } from "../lineup.ts";
import { AdapterError, type Candidate } from "../types.ts";
import { boughtPack } from "../pick.ts";
import { isPortions, parsePack } from "../units.ts";

const c = (name: string, price: number | null, brand: string | null = null, extra: Partial<Candidate & Option> = {}): Candidate & Option => ({
  externalId: name, name, brand, url: null, imageUrl: null, price, listPrice: price, onSale: false, available: true, pack: parsePack(name), ...extra,
});
const picks = (l: ReturnType<typeof lineUp>) => Object.fromEntries([...(l?.stores ?? [])].map(([s, e]) => [s, `${e.match.level === "identical" ? "=" : "~"} ${e.option.name}`]));

const camil = (price: number) => c("Arroz Branco Camil Tipo 1 5kg", price, "Camil");

describe("o mesmo produto em cada loja", () => {
  it("prefere o que existe igual em todas ao mais barato de cada uma", () => {
    const l = lineUp(new Map([
      ["a", [camil(27.9), c("Arroz Biguá Tipo 1 5kg", 18.9, "Biguá")]],
      ["b", [camil(29.9), c("Arroz Dona Milú Tipo 1 5kg", 19.5, "Dona Milú")]],
    ]), { product: "Arroz" });
    expect(picks(l)).toEqual({ a: "= Arroz Branco Camil Tipo 1 5kg", b: "= Arroz Branco Camil Tipo 1 5kg" });
  });
  it("entre dois iguais em todas, o mais barato", () => {
    const tio = (p: number) => c("Arroz Branco Tio João Tipo 1 5kg", p, "Tio João");
    const l = lineUp(new Map([["a", [tio(32), camil(27)]], ["b", [tio(33), camil(28)]]]), { product: "Arroz" });
    expect(l!.base.brand).toBe("Camil");
  });
  it("onde não há igual, o mais parecido entra como similar; sem nada equivalente, a loja fica sem o item", () => {
    const l = lineUp(new Map([
      ["a", [camil(27)]], ["b", [camil(28)]],
      ["c", [c("Arroz Integral Prato Fino 5kg", 20, "Prato Fino"), c("Arroz Branco Select Tipo 1 5kg", 21, "Select")]],
      ["d", [c("Biscoito de Arroz Camil 150g", 4, "Camil")]],
    ]), { product: "Arroz" });
    expect(picks(l)).toEqual({ a: "= Arroz Branco Camil Tipo 1 5kg", b: "= Arroz Branco Camil Tipo 1 5kg", c: "~ Arroz Branco Select Tipo 1 5kg" });
  });
  it("respeita marca, tamanho pedido e disponibilidade", () => {
    const stores = new Map([["a", [camil(27), c("Arroz Branco Tio João Tipo 1 1kg", 7, "Tio João"), c("Arroz Branco Tio João Tipo 1 5kg", 30, "Tio João", { available: false })]]]);
    expect(lineUp(stores, { product: "Arroz", brand: "Tio João" })!.base.name).toBe("Arroz Branco Tio João Tipo 1 1kg");
    expect(lineUp(stores, { product: "Arroz", size: { qty: 5000, unit: "g" } })!.base.brand).toBe("Camil");
    expect(lineUp(stores, { product: "Arroz", brand: "Urbano", accepted: ["Prato Fino"] })).toBeNull();
  });
  it("a marca comprada é a base; onde ela falta, entra um similar que diz a marca", () => {
    const pao = (brand: string, price: number, size = "480g") => c(`Pão de Forma ${brand} Tradicional ${size}`, price, brand);
    const want = { product: "Pão de forma", brand: "Pullman", size: { qty: 480, unit: "g" as const } };
    const l = lineUp(new Map([["a", [pao("Pullman", 11), pao("Visconti", 7)]], ["b", [pao("Visconti", 7)]], ["c", [pao("Visconti", 7)]]]), want)!;
    expect(l.base.brand).toBe("Pullman");
    expect(l.stores.get("a")!.match.level).toBe("identical");
    expect(l.stores.get("b")!.match.differences.map((d) => d.kind)).toContain("marca");
    // Nenhuma loja tem a marca: todas são similares
    const none = lineUp(new Map([["b", [pao("Visconti", 7)]], ["c", [pao("Visconti", 8)]]]), want)!;
    expect([...none.stores.values()].map((e) => [e.match.level, e.match.differences[0].text])).toEqual(Array(2).fill(["similar", "marca Visconti em vez de Pullman"]));
  });
  it("a mesma marca escrita de outro jeito é a mesma marca", () => {
    const l = lineUp(new Map([["a", [c("Refrigerante Coca-Cola Zero Açúcar 1,5L", 9, "Coca-Cola")]]]), { product: "Refrigerante", brand: "Coca Cola" })!;
    expect(l.stores.get("a")!.match.level).toBe("identical");
  });
  it("em hortifrúti a marca do produtor não conta", () => {
    const l = lineUp(new Map([["a", [c("Tomate Grape 180g", 6, null)]], ["b", [c("Tomate Grape 180g", 7, null)]]]), { product: "Tomate", variety: "grape", brand: "Mosquini" })!;
    expect([...l.stores.values()].every((e) => e.match.level === "identical")).toBe(true);
  });
  it("a escolha feita à mão é a base", () => {
    const l = lineUp(new Map([
      ["a", [c("Snacks Fandangos Presunto Pacote 160g", 11, "Elma Chips", { pinned: true })]],
      ["b", [c("Salgadinho Fandangos Presunto 160g", 12, "Elma Chips"), c("Salgadinho Cheetos 160g", 9, "Elma Chips")]],
    ]), { product: "Salgadinho" });
    expect(l!.base.name).toBe("Snacks Fandangos Presunto Pacote 160g");
    expect(l!.stores.get("b")!.option.name).toBe("Salgadinho Fandangos Presunto 160g");
  });
  it("item sem detalhe prefere a versão comum", () => {
    const bacon = (p: number) => c("Ketchup Heinz Bacon e Cebola 397g", p, "Heinz");
    const plain = (p: number) => c("Ketchup Heinz 397g", p, "Heinz");
    expect(lineUp(new Map([["a", [bacon(9), plain(12)]], ["b", [bacon(9), plain(12)]]]), { product: "Ketchup" })!.base.name).toBe("Ketchup Heinz 397g");
  });
});

describe("busca nas lojas", () => {
  const store = (id: string, search: (q: string) => Candidate[]): StoreSearch => ({ id, location: "x", adapter: { search: async (q) => search(q) } });
  const down = () => { throw new AdapterError("Loja respondeu 500", 500); };
  const noFetch = async () => { throw new Error("sem rede"); };

  it("procura de novo pela marca e pelo tamanho da base onde ela não apareceu", async () => {
    const asked: string[] = [];
    const { lineup, failed } = await gather([
      store("a", () => [camil(27)]), store("b", () => [camil(28)]),
      store("c", (q) => (asked.push(q), q === "Arroz" ? [c("Arroz Branco Select Tipo 1 5kg", 20, "Select")] : [camil(29)])),
    ], { product: "Arroz", tries: ["Arroz"] }, noFetch, { pauseMs: 0 });
    expect(asked).toEqual(["Arroz", "Arroz Camil 5kg"]);
    expect(lineup!.stores.get("c")!.match.level).toBe("identical");
    expect(failed.size).toBe(0);
  });
  it("loja fora do ar é falha, não 'sem o produto', e não atrapalha as outras", async () => {
    const { lineup, failed } = await gather([store("a", () => [camil(27)]), store("b", down)], { product: "Arroz", tries: ["Arroz"] }, noFetch, { pauseMs: 0 });
    expect([...lineup!.stores.keys()]).toEqual(["a"]);
    expect(failed.get("b")).toBe("Loja respondeu 500");
  });
  it("uma busca que falha não impede a próxima", async () => {
    const s = store("a", (q) => (q === "1" ? down() : [camil(27)]));
    expect(await searchUntil(s, ["1", "2"], noFetch, (l) => l[0] ?? null, 0)).toMatchObject({ price: 27 });
    await expect(searchUntil(store("a", down), ["1"], noFetch, (l) => l, 0)).rejects.toThrow("500");
  });
});

describe("tamanho da última compra", () => {
  const big = (p: number) => c("Salsicha Hot Dog Perdigão Congelada 5kg", p, "Perdigão");
  const small = (p: number) => c("Salsicha Perdigão Hot Dog 500g", p, "Perdigão");
  const stores = () => new Map([["confianca", [big(49.9), small(6.48)]], ["tauste", [big(59.85), small(12.87)]], ["atacadao", [big(44.8)]]]);
  it("sem referência, o quilo mais barato leva ao pacote de 5 kg (o erro da salsicha)", () => {
    expect(lineUp(stores(), { product: "Salsicha" })!.base.name).toContain("5kg");
  });
  it("com 494 g na última compra, fica com os pacotes de 500 g", () => {
    const l = lineUp(stores(), { product: "Salsicha", usual: boughtPack({ quantity: 0.494, unit: "kg" }) });
    expect(picks(l)).toEqual({ confianca: "= Salsicha Perdigão Hot Dog 500g", tauste: "= Salsicha Perdigão Hot Dog 500g" });
  });
  it("sem nenhum tamanho parecido, continua com o que há", () => {
    const only = new Map([["atacadao", [big(44.8)]], ["tenda", [big(59.45)]]]);
    expect(lineUp(only, { product: "Salsicha", usual: { qty: 494, unit: "g" } })!.stores.size).toBe(2);
  });
  it("o tamanho escrito no item vale mais que o da compra", () => {
    expect(lineUp(stores(), { product: "Salsicha", size: { qty: 5000, unit: "g" }, usual: { qty: 494, unit: "g" } })!.base.name).toContain("5kg");
  });
  it("lê a embalagem ou o peso da compra", () => {
    expect(boughtPack({ quantity: 2, unit: "un", pack_qty: 480, pack_unit: "g" })).toEqual({ qty: 480, unit: "g" });
    expect(boughtPack({ quantity: 0.494, unit: "kg" })).toEqual({ qty: 494, unit: "g" });
    expect(boughtPack({ quantity: 3, unit: "un" })).toBeNull();
    expect(boughtPack(undefined)).toBeNull();
  });
});

describe("caixa de sachês não é o pacote", () => {
  const box = c("Sal Lebre 1000x0,8g", 15.79, "Lebre");
  const bag = c("Sal Refinado LEBRE Pacote 1Kg", 3.39, "Lebre");
  it("não entra no lugar do pacote, nem quando é a única opção da loja", () => {
    expect(picks(lineUp(new Map([["paodeacucar", [bag]], ["tenda", [box]]]), { product: "Sal" }))).toEqual({ paodeacucar: "= Sal Refinado LEBRE Pacote 1Kg" });
    expect(picks(lineUp(new Map([["paodeacucar", [bag]], ["tenda", [box, c("Sal Refinado Lebre 1kg", 3.19, "Lebre")]]]), { product: "Sal" })).tenda).toBe("= Sal Refinado Lebre 1kg");
    expect(lineUp(new Map([["tenda", [box]]]), { product: "Sal" })).toBeNull();
  });
  it("sem o pacote na loja, também não põe outro tipo de sal no lugar", () => {
    const others = ["Sal Light Lebre 500g", "Sal de Parrilla Lebre 500g", "Sal do Himalaia Lebre 500g", "Sal grosso Marfim 1kg para temperar preparos"].map((n) => c(n, 5, "Lebre"));
    expect(picks(lineUp(new Map([["paodeacucar", [bag]], ["tenda", [box, ...others]]]), { product: "Sal" }))).toEqual({ paodeacucar: "= Sal Refinado LEBRE Pacote 1Kg" });
    expect(lineUp(new Map([["tenda", others]]), { product: "Sal grosso" })?.base.name).toBe("Sal grosso Marfim 1kg para temperar preparos");
  });
  it("vale se o item pede sachê ou se a pessoa vinculou", () => {
    expect(lineUp(new Map([["tenda", [c("Sal Sachê Lebre 1000x0,8g", 15.79, "Lebre")]]]), { product: "Sal", variety: "sachê" })?.stores.size).toBe(1);
    expect(lineUp(new Map([["tenda", [{ ...box, pinned: true }]]]), { product: "Sal" })?.stores.size).toBe(1);
  });
  it("reconhece as porções sem confundir com embalagens comuns", () => {
    for (const n of ["Sal Lebre 1000x0,8g", "Açúcar Refinado União Sachê 5g com 400 unidades", "Ketchup Heinz 192 sachês 7g", "Sal 1.000 x 1g"]) expect(isPortions(n), n).toBe(true);
    for (const n of ["Champignon Vale Fértil Sachet 100g", "Amaciante Downy Concentrado Sachet 750ml", "Creme Dental Colgate Total 12 3x90g", "Bis Original Ao Leite - Kit com 3 unidades de 100,8g", "Cenoura 600g - Aproximadamente 4 Unidades", "Fermento Biológico Fleischmann 4x10g", "Chá Mate Real 25x1,6g", "Sal Refinado Miramar 1kg"]) expect(isPortions(n), n).toBe(false);
  });
});
