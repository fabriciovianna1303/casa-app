import { describe, expect, it } from "vitest";
import { effectivePack, fits, isOtherProduct, matcher, soldByKg, soldByUnit, unitWeightG, type Described } from "../match.ts";
import { cleanEan, parsePack } from "../units.ts";

const d = (name: string, brand: string | null = null, ean: string | null = null): Described => ({ name, brand, ean, pack: parsePack(name) });
const compare = (product: string, a: Described, b: Described) => matcher(product).compare(a, b);
const texts = (m: ReturnType<typeof compare>) => m.differences.map((x) => x.text);

describe("tamanho da embalagem", () => {
  it.each([
    ["Lombo Suíno Aurora 1.5kg (Aprox.)", 1500, "g"],
    ["Queijo Minas 1.135kg", 1135, "g"],
    ["Farinha 1.000g", 1000, "g"],
    ["Papel Higiênico Folha Dupla 30m Leve 12 Pague 11 rolos", 12, "un"],
    ["Bis Original Kit com 3 unidades de 100,8g", 302.4, "g"],
    ["Saco de Lixo Embalixo Citrus 30 x 30L", 30, "un"],
    ["Saco de Lixo com Alça Embalixo Preto 50L 30 un", 30, "un"],
    ["Ovo Grande Branco Preti Bandeja C/30", 30, "un"],
    ["Cerveja 12x350ml", 4200, "ml"],
  ])("%s", (name, qty, unit) => expect(parsePack(name)).toEqual({ qty, unit }));
});

describe("código de barras", () => {
  it("só vale com o dígito final certo e fora da numeração interna da loja", () => {
    expect(cleanEan("7897664130043")).toBe("7897664130043");
    expect(cleanEan("07897664130043")).toBe("7897664130043");
    expect(cleanEan("7897664130044")).toBeNull();
    expect(cleanEan("2000000000008")).toBeNull();
    expect(cleanEan("12345")).toBeNull();
    expect(cleanEan(null)).toBeNull();
  });
});

describe("como a loja vende", () => {
  it("por kg ou por unidade", () => {
    expect(soldByKg("Banana Prata Quilo")).toBe(true);
    expect(soldByKg("Lombo Suíno Aurora Congelado Preço por quilo na peça")).toBe(true);
    expect(soldByKg("Banana Prata 1kg - Aproximadamente 8 Unidades")).toBe(false);
    expect(soldByKg("Alho Granel 200g (1 Cabeça)")).toBe(false);
    expect(soldByUnit("Banana Prata Unidade")).toBe(true);
    expect(soldByUnit("Papel Higiênico 12 unidades")).toBe(false);
    expect(unitWeightG("Banana prata")).toBe(125);
    expect(unitWeightG("Arroz")).toBeNull();
    expect(unitWeightG("Extrato de tomate")).toBeNull();
  });
  it("preço do kg vale 1 kg; unidade vale o peso médio, marcado como estimado", () => {
    expect(effectivePack(d("Alho a granel Quilo"), "Alho")).toEqual({ pack: { qty: 1000, unit: "g" }, estimated: false });
    expect(effectivePack(d("Banana Prata Unidade"), "Banana prata")).toEqual({ pack: { qty: 125, unit: "g" }, estimated: true });
  });
});

describe("outro produto com nome parecido fica de fora", () => {
  it.each([
    ["Batata Doce Rosada 1kg", "Batata"],
    ["Batata Rústica Copacol Congelada 1,1kg", "Batata"],
    ["Alho Porro Bandeja 300g", "Alho"],
    ["Multi-Inseticida Aerossol Base Água 250ml", "Multiuso"],
    ["Kit 1 Fio Dental Reach 50m + 1 Antisséptico Bucal Listerine 500ml", "Fio dental"],
    ["Condicionador Infantil Granado 250ml", "Condicionador"],
    ["Salgadinho de Queijo", "Sal"],
    ["Melancia Baby", "Mel"],
    ["Batata Yacon Orgânica 500g", "Batata"],
    ["Batata Baroa 500g", "Batata"],
    ["Cenoura Em Cubos 180g", "Cenoura"],
    ["Mandioquinha Cubos Swift 300g", "Mandioquinha"],
    ["Mamão Formosa em Cubos Pote 750g", "Mamão"],
    ["Mandioca Descascada 600g", "Mandioca"],
    ["Couve Manteiga Fatiada 200g", "Couve"],
    ["Couve Flor Unidade", "Couve"],
    ["Bananada Cremosa 400g", "Banana"],
    ["Cenoura Baby Snack 100gr", "Cenoura"],
    ["Banana da Terra 1kg", "Banana"],
    ["Limão Siciliano 600g", "Limão"],
    ["Tomate Cereja 300g", "Tomate"],
    ["Pimenta Calabresa Pacote 20g", "Pimentão"],
    ["Pimentão Verde Quilo", "Pimenta"],
    ["Arroz Momiji Camil 5kg", "Arroz"],
    ["Arroz Parboilizado Camil 5kg", "Arroz"],
    ["Esponja Multiuso 4 Unidades", "Multiuso"],
    ["Acendedor Bic Multiuso", "Multiuso"],
  ])("%s não é %s", (name, product) => expect(fits(name, product)).toBe(false));
  it("a não ser que o item peça", () => {
    expect(fits("Patinho Desfiado Clean Foods Fit com Purê 225g", "Patinho")).toBe(false);
    expect(fits("Batata Doce Rosada 1kg", "Batata doce")).toBe(true);
    expect(fits("Condicionador Infantil Granado 250ml", "Condicionador infantil")).toBe(true);
    expect(isOtherProduct("Batata Asterix 1kg", "Batata")).toBe(false);
    expect(fits("Batata Doce Rosada 1kg", "Batata", "doce")).toBe(true);
    expect(fits("Mamão Formosa em Cubos 400g", "Mamão em cubos")).toBe(true);
    expect(fits("Tomate Sweet Grape 180g", "Tomate grape")).toBe(true);
    expect(fits("Refrig. Cola 2L", "Refrigerante")).toBe(true);
  });
  it.each(["Batata Inglesa 1kg", "Batata Lavada Quilo", "Batata Asterix 800g"])("variedade do mesmo produto continua valendo: %s", (name) => expect(fits(name, "Batata")).toBe(true));
  it.each([
    ["Queijo Gorgonzola Quatá 150g", "Gorgonzola"], ["Linguiça Tipo Calabresa Perdigão 400g", "Calabresa"], ["Sobremesa Danone Danette Chocolate 540g", "Danete"],
    ["Desinfetante Germinex Pato Lavanda 750ml", "Pato"], ["Tira Manchas Pro Water Percarbonato 500g", "Percabonato"], ["Biscoito Recheado Negresco 90g", "Bolacha recheada"],
    ["Limpador Veja X-14 Banheiro 500ml", "X-14"], ["Amido de Milho Maizena 500g", "Maizena"],
  ])("%s é o que a casa chama de %s", (name, item) => expect(fits(name, item)).toBe(true));
  it("multiuso, nas lojas, é o limpador", () => {
    expect(fits("Limpador Veja Multiuso Gold Original Frasco 500ml", "Multiuso")).toBe(true);
    expect(compare("Multiuso", d("Limpador Multiuso Veja Gold Original 500ml", "Veja"), d("Limpador Veja Multiuso Gold Original Frasco 500ml", "Veja")).level).toBe("identical");
  });
});

describe("idêntico", () => {
  it("mesmo código de barras, mesmo com o nome escrito diferente", () => {
    const m = compare("Leite condensado", d("Leite Condensado Moça Semidesnatado 395g", "Moça", "7891000065440"), d("Leite Condensado Nestlé Moça Caixinha 395g", "Nestlé", "7891000065440"));
    expect(m.level).toBe("identical");
  });
  it.each([
    ["Açúcar", d("Açúcar Cristal Santa Isabel 1kg", "Santa Isabel"), d("Açúcar Cristal Santa Isabel Pacote 1000g", "Santa Isabel")],
    ["Detergente", d("Detergente Líquido Minuano Clear Frasco 500ml", "Minuano"), d("Detergente Líquido Clear Minuano 500ml", "MINUANO")],
    ["Creme de leite", d("Creme de Leite Piracanjuba Zero Lactose 200g", "Piracanjuba"), d("Creme de Leite Piracanjuba sem Lactose Tetra Pack 200g", "Piracanjuba")],
    ["Leite", d("Leite Integral Jussara 1 Litro", "Jussara"), d("Leite Integral Jussara 1L", "Jussara")],
    ["Maionese", d("Maionese Hellmann's Tradicional 335g", "Hellmann's"), d("Maionese Hellmanns Tradicional 335g", "Hellmanns")],
    ["Fraldinha", d("Fraldinha Bovina Frigol 1300g", "Frigol"), d("Fraldinha Frigol a Vácuo 1300g", "Frigol")],
    ["Café", d("Café Pilão Torrado e Moído 500g", "Pilão"), d("Café Pilão a Vácuo 500g", "Pilão")],
    ["Tomate grape", d("Tomate Sweet Grape 180g"), d("Tomate Doce Grape Bandeja 180g")],
    ["Limão", d("Limão Taiti 600g"), d("Limão Tahiti Inteiro 600g")],
    ["Mandioca", d("Mandioca 500g"), d("Mandioca Aipim 500g")],
    ["Café", d("Café Gourmet 3 Corações 250g", "3 Corações"), d("Café 3 Corações Gourmet 250g", "Rituais")],
  ])("%s: mesma marca, tipo e tamanho", (product, a, b) => expect(compare(product, a, b).level).toBe("identical"));
  it("hortifrúti: o quilo da loja e o pacote pesado são o mesmo produto", () => {
    expect(compare("Banana prata", d("Banana Prata Quilo", "Atacadão S/A"), d("Banana Prata 1000g", "Direto Do Produtor")).level).toBe("identical");
  });
});

describe("similar, com o motivo", () => {
  it("tamanho diferente", () => {
    const m = compare("Extrato de tomate", d("Extrato de Tomate Elefante 130g", "Elefante"), d("Extrato de Tomate Elefante 135g", "Elefante"));
    expect(m.level).toBe("similar");
    expect(texts(m)).toEqual(["135 g em vez de 130 g"]);
  });
  it("outra marca", () => {
    const m = compare("Óleo de soja", d("Óleo de Soja Liza 900ml", "Liza"), d("Óleo de Soja Soya 900ml", "Soya"));
    expect(m.level).toBe("similar");
    expect(texts(m)).toEqual(["marca Soya em vez de Liza"]);
  });
  it.each([
    ["Pão de forma", d("Pão de Forma Pullman 480g", "Pullman"), d("Pão de Forma Pullman Integral 480g", "Pullman"), "tem a mais “integral”"],
    ["Leite", d("Leite Italac Zero Lactose 1L", "Italac"), d("Leite Italac 1L", "Italac"), "não informa “zero lactose”"],
    ["Refrigerante", d("Refrigerante Fanta Laranja 2L", "Fanta"), d("Refrigerante Fanta Laranja Zero Açúcar 2L", "Fanta"), "tem a mais “zero açúcar”"],
    ["Batata", d("Batata Asterix 1kg"), d("Batata Inglesa 1kg"), "“inglesa” em vez de “asterix”"],
    ["Manga", d("Manga Tommy 500g"), d("Manga Palmer 500g"), "“palmer” em vez de “tommy”"],
    ["Maçã", d("Maçã Bandeja 750g"), d("Maçã Pink Lady 500g", "Pink Lady"), "tem a mais “Pink Lady”"],
    ["Feijão", d("Feijão Camil 1kg", "Camil"), d("Feijão Preto Camil 1kg", "Camil"), "tem a mais “preto”"],
    ["Manteiga", d("Manteiga Aviação com Sal 200g", "Aviação"), d("Manteiga Aviação sem Sal 200g", "Aviação"), "“sem sal” em vez de “com sal”"],
  ])("característica: %s", (product, a, b, reason) => {
    const m = compare(product, a, b);
    expect(m.level).toBe("similar");
    expect(texts(m)).toEqual([reason]);
  });
  it("na dúvida não é idêntico: códigos diferentes, marca não informada ou peso por unidade", () => {
    expect(texts(compare("Milho verde", d("Milho Verde Quero 170g", "Quero", "7896102500608"), d("Milho Verde Quero Lata 170g", "Quero", "7896102500844")))).toEqual(["código de barras diferente; pode ser outra embalagem"]);
    expect(texts(compare("Contra-filé", d("Contra Filé Bandeja 500g", "Confy"), d("Contra Filé Bandeja 500g", "Bandeiras")))).toEqual(["marca não informada"]);
    expect(texts(compare("Banana prata", d("Banana Prata Quilo"), d("Banana Prata Unidade", "FLV")))).toEqual(["peso estimado, cerca de 125 g cada"]);
    expect(texts(compare("Creme dental", d("Creme Dental Colgate 70g", "Colgate"), d("Creme Dental Colgate 70g 3 unidades", "Colgate")))).toEqual(["tem a mais “3 unidades”"]);
  });
});

describe("incompatível fica fora da conta", () => {
  it.each([
    ["Ketchup", d("Ketchup Heinz 397g", "Heinz"), d("Ketchup Heinz 3,3kg", "Heinz")],
    ["Papel higiênico", d("Papel Higiênico Personal Vip 30m 12 rolos", "Personal"), d("Papel Higiênico Personal Vip 20m 12 rolos", "Personal")],
    ["Sabonete líquido", d("Sabonete Líquido Dove 250ml", "Dove"), d("Sabonete Líquido Dove", "Dove")],
    ["Sabonete", d("Sabonete Dove 90g", "Dove"), d("Sabonete Dove 4 un", "Dove")],
    ["Alho", d("Alho Fresco 200g"), d("Alho a granel 10kg")],
    ["Batata", d("Batata Doce 1kg"), d("Batata Asterix 1kg")],
    ["Cenoura", d("Cenoura 800g"), d("Cenoura em Rodelas 800g")],
    ["Feijão", d("Feijão Preto Camil 1kg", "Camil"), d("Feijão Carioca Camil 1kg", "Camil")],
    ["Shampoo", d("Shampoo Elseve Collagen Lifter 400ml", "Elseve"), d("Shampoo Haskell Ametista Brilho 300ml", "Haskell")],
  ])("%s: tamanho ou produto distante demais", (product, a, b) => expect(compare(product, a, b).level).toBe("incompatible"));
});

it("preço na mesma quantidade da base", () => {
  expect(matcher("Café").priceAsBase(d("Café Pilão 500g"), d("Café Pilão 250g"), 10)).toBe(20);
});
