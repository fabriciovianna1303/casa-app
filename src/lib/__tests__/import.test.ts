import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { parseImportText } from "../import-list";
import { bytesToText, decodeText, rtfText } from "../import-files";
import type { GroceryItem, GrocerySection } from "../types";

const sec = (id: string, name: string, position: number): GrocerySection => ({ id, name, position, household_id: "h", icon: null, color: null });
const sections = [sec("1", "Hortifrúti", 1), sec("5", "Mercearia", 5), sec("7", "Bebidas", 7), sec("8", "Limpeza", 8)];

/** ZIP mínimo com uma entrada comprimida (deflate), como um .docx. */
function zip(name: string, content: string): Uint8Array {
  const data = deflateRawSync(Buffer.from(content));
  const nameB = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(nameB.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(nameB.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = 30 + nameB.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + nameB.length, 12); end.writeUInt32LE(cdOffset, 16);
  return new Uint8Array(Buffer.concat([local, nameB, data, central, nameB, end]));
}

describe("parseImportText", () => {
  it("lê nota com marcadores, caixas, numeração e títulos de setor", () => {
    const text = `Lista de compras
Hortifrúti:
- 6 bananas
- [ ] 1 kg tomate
☐ alface
Limpeza:
1. detergente
2) 2 amaciante
* [x] esponja`;
    const r = parseImportText(text, sections);
    expect(parseImportText("Lista do mercado\nCompras da semana\nleite", sections)).toHaveLength(1);
    expect(r.map((x) => [x.name, x.quantity, x.unit, x.sectionId, x.done])).toEqual([
      ["Bananas", 6, null, "1", false],
      ["Tomate", 1, "kg", "1", false],
      ["Alface", null, null, "1", false],
      ["Detergente", null, null, "8", false],
      ["Amaciante", 2, null, "8", false],
      ["Esponja", null, null, "8", true],
    ]);
  });

  it("separa itens por vírgula sem quebrar decimais e soma repetidos", () => {
    const r = parseImportText("arroz, feijão; 1,5 L suco\narroz", sections);
    expect(r.map((x) => [x.name, x.quantity, x.unit])).toEqual([["Arroz", null, null], ["Feijão", null, null], ["Suco", 1.5, "L"]]);
    const s = parseImportText("2 kg arroz\n3 kg arroz", sections);
    expect(s).toHaveLength(1);
    expect(s[0].quantity).toBe(5);
  });

  it("lê CSV de planilha e pula o cabeçalho", () => {
    const r = parseImportText("Produto;Qtd;Unidade\nArroz;5;kg\nCafé;2;pacote\n", sections);
    expect(r.map((x) => [x.name, x.quantity, x.unit])).toEqual([["Arroz", 5, "kg"], ["Café", 2, "pct"]]);
  });

  it("reaproveita item que a casa já tem", () => {
    const items = [{ id: "i1", name: "Leite", section_id: "7", on_list: true } as GroceryItem];
    const [l] = parseImportText("leite", sections, items);
    expect(l).toMatchObject({ name: "Leite", existingId: "i1", alreadyOnList: true, sectionId: "7" });
  });
});

describe("arquivos", () => {
  it("abre .docx", async () => {
    const xml = `<w:document><w:body><w:p><w:r><w:t>Arroz 5 kg</w:t></w:r></w:p><w:p><w:r><w:t>Feij&#227;o &amp; lentilha</w:t></w:r></w:p></w:body></w:document>`;
    const text = await bytesToText(zip("word/document.xml", xml), "docx");
    expect(text.trim().split("\n")).toEqual(["Arroz 5 kg", "Feijão & lentilha"]);
  });

  it("abre .odt", async () => {
    const xml = `<office:text><text:list><text:list-item><text:p>Leite</text:p></text:list-item></text:list><text:p>Ovos</text:p></office:text>`;
    expect((await bytesToText(zip("content.xml", xml), "odt")).trim()).toBe("Leite\nOvos");
  });

  it("abre .rtf com acentos", () => {
    const rtf = String.raw`{\rtf1\ansi{\fonttbl{\f0 Helvetica;}}\f0 Lista\par Caf\'e9\par a\u231?\'facar\par}`;
    expect(rtfText(rtf).trim().split("\n").map((s) => s.trim())).toEqual(["Lista", "Café", "açúcar"]);
  });

  it("abre HTML e texto em Windows-1252", async () => {
    expect((await bytesToText(new TextEncoder().encode("<ul><li>Pão</li><li>Manteiga</li></ul>"), "html")).trim()).toBe("Pão\nManteiga");
    expect(decodeText(new Uint8Array([0x50, 0xe3, 0x6f]))).toBe("Pão");
  });

  it("recusa PDF com mensagem clara", async () => {
    await expect(bytesToText(new Uint8Array([0x25, 0x50]), "pdf")).rejects.toThrow(/PDF/);
  });
});

describe("planilhas", () => {
  it("lê CSV com vírgula e aspas", () => {
    const r = parseImportText('nome,quantidade,unidade\nLeite,6,L\n"Suco",2,litros\n', sections);
    expect(r.map((x) => [x.name, x.quantity, x.unit])).toEqual([["Leite", 6, "L"], ["Suco", 2, "L"]]);
  });
  it("lê colunas separadas por tab (copiado do Excel/Numbers)", () => {
    const r = parseImportText("Arroz\t5\tkg\nFeijão\t2\tkg", sections);
    expect(r.map((x) => [x.name, x.quantity, x.unit])).toEqual([["Arroz", 5, "kg"], ["Feijão", 2, "kg"]]);
  });
  it("não confunde lista com vírgulas com planilha", () => {
    const r = parseImportText("arroz, feijão\nleite, café", sections);
    expect(r.map((x) => x.name)).toEqual(["Arroz", "Feijão", "Leite", "Café"]);
  });
});
