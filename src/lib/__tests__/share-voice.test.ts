import { describe, expect, it } from "vitest";
import { spokenItems } from "../spoken";
import { parseQuickAdd } from "../grocery";
import { shareText, whatsappUrl } from "../share-list";
import type { GroceryItem, GrocerySection } from "../types";

describe("adicionar por voz", () => {
  it("separa vários itens e troca números falados", () => {
    expect(spokenItems("dois quilos de arroz, feijão e uma dúzia de ovos")).toEqual(["2 quilos de arroz", "feijão", "1 dúzia de ovos"]);
    expect(spokenItems("Leite mais café")).toEqual(["leite", "café"]);
    expect(spokenItems("um e meio quilo de carne moída")).toEqual(["1,5 quilo de carne moída"]);
    expect(spokenItems("meio quilo de queijo")).toEqual(["0,5 quilo de queijo"]);
  });
  it("o resultado é entendido pela entrada rápida", () => {
    expect(parseQuickAdd(spokenItems("dois quilos de arroz")[0])).toEqual({ name: "arroz", quantity: 2, unit: "kg" });
    expect(parseQuickAdd(spokenItems("três litros de leite")[0])).toEqual({ name: "leite", quantity: 3, unit: "L" });
  });
});

describe("compartilhar a lista", () => {
  const sec = (id: string, name: string) => ({ id, name, position: 0 }) as GrocerySection;
  const it_ = (name: string, extra: Partial<GroceryItem> = {}) => ({ id: name, name, on_list: true, checked: false, quantity: null, unit: null, note: null, ...extra }) as GroceryItem;
  it("só os itens a comprar, por setor, com quantidade e marca", () => {
    const t = shareText("Lista atual", [
      { section: sec("a", "Hortifrúti"), items: [it_("Banana", { quantity: 1, unit: "kg" }), it_("Alface", { checked: true })] },
      { section: sec("b", "Mercearia"), items: [it_("Arroz", { preferred_brand: "Camil", quantity: 5, unit: "kg", note: "parboilizado" })] },
      { section: null, items: [it_("Pilha", { on_list: false })] },
    ]);
    expect(t).toContain("*Lista atual*");
    expect(t).toContain("_Hortifrúti_\n- Banana (1 kg)");
    expect(t).toContain("- Arroz Camil (5 kg) · parboilizado");
    expect(t).not.toContain("Alface");
    expect(t).not.toContain("Pilha");
    expect(whatsappUrl("a b")).toBe("https://wa.me/?text=a%20b");
  });
});
