// Gravar o que o cupom diz de cada item: na compra (marca, tipo, tamanho) e no produto da lista geral.
// Usado ao ler um cupom novo e ao corrigir ou reler um cupom já registrado.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parsePack, type Pack } from "../../supabase/functions/_shared/prices/units";
import { guessSection } from "./grocery";
import type { NfceItem } from "./nfce";
import { describeReceiptItem, packToListQty, tidyBrand, type ProductInfo } from "./nfce-product";
import type { GroceryItem, GrocerySection } from "./types";

/** Marca e tamanho pelo código de barras (base pública), quando o servidor achou. */
export type ProductRef = { brand: string | null; name: string | null; quantity: string | null };
export type ReceiptLine = NfceItem & { ref?: ProductRef };
export type ItemDetails = { brand: string | null; variety: string | null; pack: Pack | null };

/** Marcas que a casa já usa: ajudam a achar a marca no nome abreviado do cupom. */
export const householdBrands = (items: GroceryItem[]) =>
  [...new Set(items.flatMap((i) => [i.preferred_brand ?? "", ...(i.accepted_brands ?? [])]).filter((b) => b.trim().length >= 2))];

/** Descrição de uma linha do cupom, completada pelo código de barras quando o nome não diz a marca ou o tamanho. */
export function describeLine(line: ReceiptLine, listName: string | null, brands: string[]): ProductInfo {
  const d = describeReceiptItem(line.name, { code: line.code, unit: line.unit, listName, brands });
  const byWeight = /^(KG|G)$/i.test(line.unit);
  return {
    ...d,
    brand: d.brand ?? tidyBrand(line.ref?.brand),
    pack: d.pack ?? (!byWeight && line.ref?.quantity ? parsePack(line.ref.quantity) : null),
  };
}

/** Campos de detalhe da tabela purchases. */
export const purchaseFields = (d: ItemDetails) => ({
  brand: tidyBrand(d.brand)?.slice(0, 80) ?? null,
  variety: d.variety?.trim().slice(0, 40) || null,
  pack_qty: d.pack?.qty ?? null,
  pack_unit: d.pack?.unit ?? null,
});

/**
 * O que comprei vira a referência do produto na lista geral: a marca comprada troca a preferida, e entram o tipo e o
 * tamanho. A busca de preço nas lojas usa esses dados (o preço automático é refeito). null quando nada muda.
 */
export function listItemPatch(item: GroceryItem, d: ItemDetails): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  const brand = tidyBrand(d.brand);
  if (brand && brand !== item.preferred_brand) patch.preferred_brand = brand;
  const variety = d.variety?.trim().slice(0, 40);
  if (variety && variety !== item.variety) patch.variety = variety;
  const size = packToListQty(d.pack);
  if (size && (Number(item.quantity) !== size.quantity || item.unit !== size.unit)) Object.assign(patch, size);
  if (!Object.keys(patch).length) return null;
  patch.auto_checked_at = null;
  return patch;
}

/** Atualiza os produtos da lista geral; devolve os ids que mudaram. Duas compras do mesmo produto não se misturam: vale a última. */
export async function updateListItems(supabase: SupabaseClient, changes: { item: GroceryItem; details: ItemDetails }[]): Promise<string[]> {
  const done: string[] = [];
  for (const { item, details } of new Map(changes.map((c) => [c.item.id, c])).values()) {
    const patch = listItemPatch(item, details);
    if (!patch) continue;
    const { error } = await supabase.from("grocery_items").update(patch).eq("id", item.id);
    if (!error) done.push(item.id);
  }
  return done;
}

/** Produto novo no catálogo da casa (fora da lista de compras); se o nome já existe, usa o existente. */
export async function createCatalogItem(
  supabase: SupabaseClient,
  householdId: string,
  name: string,
  details: ItemDetails,
  sections: GrocerySection[],
  existing: GroceryItem[],
): Promise<GroceryItem | null> {
  const clean = name.trim().slice(0, 120);
  if (!clean) return null;
  const same = existing.find((i) => i.name.toLocaleLowerCase("pt-BR") === clean.toLocaleLowerCase("pt-BR"));
  if (same) return same;
  const size = packToListQty(details.pack);
  const { data, error } = await supabase
    .from("grocery_items")
    .insert({
      household_id: householdId,
      name: clean,
      on_list: false,
      section_id: guessSection(clean, sections),
      preferred_brand: tidyBrand(details.brand),
      variety: details.variety?.trim().slice(0, 40) || null,
      quantity: size?.quantity ?? null,
      unit: size?.unit ?? null,
    })
    .select("*")
    .single();
  if (data) return data as GroceryItem;
  if (error?.code !== "23505") return null;
  const { data: again } = await supabase.from("grocery_items").select("*").eq("household_id", householdId).ilike("name", clean.replace(/[%_\\]/g, "\\$&")).limit(1);
  return (again?.[0] as GroceryItem | undefined) ?? null;
}

/** Depois de mudar marca ou tamanho: escolhe de novo o produto de cada loja (sem esperar). */
export function refreshAutoPrices(supabase: SupabaseClient, householdId: string) {
  supabase.functions.invoke("precos", { body: { action: "auto", householdId } }).catch(() => {});
}

/**
 * Liga cada compra já registrada à linha do cupom de onde veio: mesma ordem, mesmo preço unitário e quantidade.
 * Devolve compra → índice da linha (compras sem par ficam de fora).
 */
export function alignReceipt<T extends { price_paid: number; quantity: number | null }>(purchases: T[], lines: { unitPrice: number; quantity: number }[]): Map<T, number> {
  const used = new Set<number>();
  const out = new Map<T, number>();
  const same = (p: T, l: { unitPrice: number; quantity: number }) => Math.abs(Number(p.price_paid) - l.unitPrice) < 0.006 && Math.abs(Number(p.quantity ?? 1) - l.quantity) < 0.0006;
  let next = 0;
  for (const p of purchases) {
    let idx = -1;
    for (let k = next; k < lines.length && idx < 0; k++) if (!used.has(k) && same(p, lines[k])) idx = k;
    for (let k = 0; k < lines.length && idx < 0; k++) if (!used.has(k) && same(p, lines[k])) idx = k;
    if (idx < 0) continue;
    used.add(idx);
    out.set(p, idx);
    next = idx + 1;
  }
  return out;
}
