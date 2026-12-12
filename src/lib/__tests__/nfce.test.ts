import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accessKeyFrom, matchItem, matchStore, nfceUrl, parseNfceHtml } from "../nfce";

const html = readFileSync(new URL("./fixtures/nfce-sp.html", import.meta.url), "utf8");

describe("NFC-e", () => {
  it("aceita só links de consulta da Sefaz", () => {
    const u = nfceUrl("https://www.nfce.fazenda.sp.gov.br/NFCeConsultaPublica/Paginas/ConsultaQRCode.aspx?p=35261245993736001400651230001234561234567890|2|1|1|ABCDEF");
    expect(u?.hostname).toBe("www.nfce.fazenda.sp.gov.br");
    expect(accessKeyFrom(u!)).toBe("35261245993736001400651230001234561234567890");
    expect(nfceUrl("http://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx?p=1")?.protocol).toBe("https:");
    expect(nfceUrl("https://evil.com/?u=fazenda.sp.gov.br")).toBeNull();
    expect(nfceUrl("https://fazenda.sp.gov.br.evil.com/x")).toBeNull();
    expect(nfceUrl("https://www.google.gov.br/x")).toBeNull();
    expect(nfceUrl("https://user:pw@www.nfce.fazenda.sp.gov.br/x")).toBeNull();
    expect(nfceUrl("sem link")).toBeNull();
  });

  it("lê itens, loja, data e total da página da Sefaz SP", () => {
    const n = parseNfceHtml(html);
    expect(n.store).toBe("SUPERMERCADOS TAUSTE LTDA");
    expect(n.cnpj).toBe("45993736001400");
    expect(n.issuedAt).toBe("2026-12-05");
    expect(n.total).toBe(100.79);
    expect(n.accessKey).toHaveLength(44);
    expect(n.items).toEqual([
      { name: "ARROZ TIO JOÃO T1 5KG", code: "7893500020110", quantity: 1, unit: "UN", unitPrice: 28.9, total: 28.9 },
      { name: "DETERG YPE NEUTRO 500ML", code: "7896098900208", quantity: 3, unit: "UN", unitPrice: 2.79, total: 8.37 },
      { name: "BANANA PRATA KG", code: "2001", quantity: 1.235, unit: "KG", unitPrice: 6.98, total: 8.62 },
      { name: "F INF NAN COMF 0-6M", code: "81057", quantity: 1, unit: "LT", unitPrice: 54.9, total: 54.9 },
    ]);
  });

  it("explica quando a página não tem itens", () => {
    expect(() => parseNfceHtml("<html>captcha</html>")).toThrow(/captcha/);
    expect(() => parseNfceHtml("<html>nada</html>")).toThrow(/itens/);
  });

  it("liga linhas do cupom aos itens da lista", () => {
    const items = [
      { id: "1", name: "Arroz" },
      { id: "2", name: "Detergente" },
      { id: "3", name: "Bananas" },
      { id: "4", name: "Leite" },
      { id: "5", name: "Feijão carioca" },
    ];
    expect(matchItem("ARROZ TIO JOÃO T1 5KG", items)?.id).toBe("1");
    expect(matchItem("DETERG YPE NEUTRO 500ML", items)?.id).toBe("2");
    expect(matchItem("BANANA PRATA KG", items)?.id).toBe("3");
    expect(matchItem("FEIJ CARIOCA CAMIL 1KG", items)?.id).toBe("5");
    expect(matchItem("F INF NAN COMF 0-6M", items)).toBeNull();
  });

  it("reconhece a rede pelo nome do emitente", () => {
    const stores = [{ id: "tauste", name: "Tauste" }, { id: "confianca", name: "Confiança" }];
    expect(matchStore("SUPERMERCADOS TAUSTE LTDA", stores)?.id).toBe("tauste");
    expect(matchStore("CONFIANCA SUPERMERCADOS", stores)?.id).toBe("confianca");
    expect(matchStore("PADARIA X", stores)).toBeNull();
  });

  it("página real da Sefaz SP (cupom público, versão XSLT 2.05, QR Code v3)", () => {
    const real = readFileSync(new URL("./fixtures/nfce-sp-real.html", import.meta.url), "utf8");
    const u = nfceUrl("https://www.nfce.fazenda.sp.gov.br/qrcode?p=35260347508411227878651020005420661644227626|3|1")!;
    expect(accessKeyFrom(u)).toBe("35260347508411227878651020005420661644227626");
    const r = parseNfceHtml(real);
    expect(r).toMatchObject({ store: "CIA BRASILEIRA DE DISTRIBUICAO", cnpj: "47508411227878", issuedAt: "2026-03-13", total: 25.78, accessKey: "35260347508411227878651020005420661644227626" });
    expect(r.items.map((i) => [i.name, i.quantity, i.unit, i.unitPrice, i.total])).toEqual([
      ["BAR CHOC HERSHEYS AO", 1, "UN", 9.29, 9.29],
      ["CHOC HERSHEYS CAFE M", 1, "UN", 6.39, 6.39],
      ["ENERG MONSTER ULTRA", 1, "UN", 9.99, 9.99],
      ["SACOLA VERDE SP 48X5", 1, "UN", 0.11, 0.11],
    ]);
  });
});
