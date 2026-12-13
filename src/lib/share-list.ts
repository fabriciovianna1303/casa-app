/** Texto da lista para mandar pelo WhatsApp (ou outro app): itens a comprar por setor, com a quantidade. */
import { formatQty } from "./format";
import type { GroceryItem, GrocerySection } from "./types";

export function shareText(listName: string, groups: { section: GrocerySection | null; items: GroceryItem[] }[]): string {
  const lines: string[] = [`*${listName}*`];
  let count = 0;
  for (const g of groups) {
    const todo = g.items.filter((i) => i.on_list && !i.checked);
    if (!todo.length) continue;
    lines.push("", `_${g.section?.name ?? "Outros"}_`);
    for (const i of todo) {
      const qty = formatQty(i.quantity, i.unit);
      const brand = i.preferred_brand ? ` ${i.preferred_brand}` : "";
      lines.push(`- ${i.name}${brand}${qty ? ` (${qty})` : ""}${i.note ? ` · ${i.note}` : ""}`);
      count++;
    }
  }
  if (!count) lines.push("", "Nada para comprar.");
  lines.push("", "Enviada pelo Hestia");
  return lines.join("\n");
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
