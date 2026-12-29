"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Info, LayoutList, List, Plus, RefreshCw, Search, ShoppingCart } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ptError } from "@/lib/errors";
import { formatBRL } from "@/lib/format";
import { filterCatalog, startQty, stepQty } from "@/lib/catalog";
import { STATUS_TEXT, statusOf, type Status } from "@/lib/market-pages";
import { checkedText } from "@/lib/prices";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import type { StoreOffer } from "@/lib/store-cart";
import type { GroceryItem, GrocerySection } from "@/lib/types";
import { useHousehold } from "@/components/household-provider";
import { Sheet } from "@/components/sheet";
import { Stepper } from "@/components/stepper";
import { SwipeRow } from "@/components/swipe-row";
import { TOAST_ACTION_MS, useToast } from "@/components/toast";
import { count, describe, Photo, Pills, qtyText, STATUS_BORDER, STATUS_DOT } from "./market-ui";
import { PricePanel } from "./price-panel";
import { ProductDetail, type Shown } from "./product-detail";
import { ProductPicker } from "./product-picker";
import { ProductForm, type Qty } from "./product-form";
import type { useLists } from "./use-lists";
import type { Market } from "./use-market";
import type { ItemPrices } from "./use-prices";

type Lists = ReturnType<typeof useLists>;
const STATUSES: { id: Status; one: string; many: string }[] = [
  { id: "ok", one: "disponível", many: "disponíveis" },
  { id: "similar", one: "similar", many: "similares" },
  { id: "out", one: "indisponível", many: "indisponíveis" },
];
type View = "cartoes" | "lista";
const VIEWS = [
  { id: "cartoes", name: "Cartões", Icon: LayoutList },
  { id: "lista", name: "Lista", Icon: List },
] as const;
export type FormState = { item: GroceryItem | null } | null;

/** Página 1: os produtos da casa por departamento. Sem mercado, só a lista; com um mercado, preço e situação de cada um. */
export function ProductsPage({ market, lists, form, setForm, onOpenLists }: { market: Market; lists: Lists; form: FormState; setForm: (f: FormState) => void; onOpenLists: () => void }) {
  const { household } = useHousehold();
  const { show: toast } = useToast();
  const { sections, items, setItems, stores, byItem, linesOf, storeName, reloadPrices } = market;
  const [wanted, setWanted] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<Map<string, Qty>>(new Map());
  const [cartOpen, setCartOpen] = useState(false);
  const [created, setCreated] = useState("");
  const [panel, setPanel] = useState<GroceryItem | null>(null);
  const [detail, setDetail] = useState<Shown | null>(null);
  const [picking, setPicking] = useState<GroceryItem | null>(null);
  const [view, setView] = useState<View>("cartoes");
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const round = useRef(0);
  // Último item que saiu do carrinho deslizando, enquanto dá para desfazer
  const [removed, setRemoved] = useState<{ id: string; name: string; qty: Qty } | null>(null);
  const removedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Quantidade de quem foi desmarcado na lista: marcar de novo traz ela de volta
  const lastQty = useRef(new Map<string, Qty>());

  // Mercado escolhido, visualização e carrinho ainda sem lista: guardados neste aparelho
  const storeKey = `referencia:${household.id}`;
  const cartKey = `selecao:${household.id}`;
  const viewKey = `visualizacao:${household.id}`;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura do localStorage ao abrir
    setWanted(readScreen<string>(storeKey));
    setCart(new Map(readScreen<[string, Qty][]>(cartKey) ?? []));
    setView(readScreen<View>(viewKey) === "lista" ? "lista" : "cartoes");
    const r = round;
    return () => { r.current++; clearTimeout(removedTimer.current); };
  }, [storeKey, cartKey, viewKey]);
  const storeId = stores.some((s) => s.id === wanted) ? wanted : null;

  function saveCart(next: Map<string, Qty>) {
    setCart(next);
    writeScreen(cartKey, [...next]);
    setCreated("");
  }
  /** Deslizar para excluir: sai com qualquer quantidade, e dá para desfazer por alguns segundos. */
  function remove(item: GroceryItem) {
    const qty = cart.get(item.id);
    if (!qty) return;
    saveCart(new Map([...cart].filter(([id]) => id !== item.id)));
    setRemoved({ id: item.id, name: item.name, qty });
    clearTimeout(removedTimer.current);
    removedTimer.current = setTimeout(() => setRemoved(null), TOAST_ACTION_MS);
  }
  function undoRemove() {
    if (removed) saveCart(new Map(cart).set(removed.id, removed.qty));
    setRemoved(null);
  }

  function chooseView(next: View) {
    setView(next);
    writeScreen(viewKey, next);
  }
  /** Na lista, o círculo põe ou tira o produto inteiro do carrinho. */
  function toggle(item: GroceryItem) {
    const cur = cart.get(item.id);
    if (cur) {
      lastQty.current.set(item.id, cur);
      return remove(item);
    }
    saveCart(new Map(cart).set(item.id, lastQty.current.get(item.id) ?? startQty(item)));
    if (removed?.id === item.id) setRemoved(null);
  }

  /** Do zero, entra a quantidade de sempre do produto. */
  function step(item: GroceryItem, dir: 1 | -1) {
    const cur = cart.get(item.id);
    const next = new Map(cart);
    const q = cur ? stepQty(cur.quantity, cur.unit, dir) : 1;
    if (q <= 0) next.delete(item.id);
    else next.set(item.id, cur ? { ...cur, quantity: q } : startQty(item));
    saveCart(next);
  }

  /** Preço, foto e disponibilidade no mercado; depois procura os produtos que ainda não têm par nos mercados. */
  async function sync(id: string) {
    const mine = ++round.current;
    const stale = () => mine !== round.current;
    const call = (body: Record<string, unknown>) => createClient().functions.invoke("precos", { body: { householdId: household.id, ...body } });
    setSyncing(true);
    setSyncError(false);
    let failed = false;
    for (let i = 0; i < 20 && !failed; i++) {
      const { data, error } = await call({ action: "refresh", storeId: id });
      if (stale()) return;
      failed = !!error;
      if (!failed) reloadPrices();
      if (!data?.pending) break;
    }
    setSyncError(failed);
    setSyncing(false);
    // Segue em segundo plano, sem prender o botão
    for (let i = 0; i < 16 && !failed; i++) {
      const { data, error } = await call({ action: "auto" });
      if (stale()) return;
      if (data?.results?.length) reloadPrices();
      if (error || !data?.pending) break;
    }
  }
  function chooseStore(id: string | null) {
    setWanted(id);
    setStatus(null);
    writeScreen(storeKey, id);
    if (id) sync(id);
    else {
      round.current++;
      setSyncing(false);
      setSyncError(false);
    }
  }

  const offers = useMemo(() => new Map(storeId ? linesOf(items.map((i) => ({ ...i, ...startQty(i) }))).map((l) => [l.id, l.offers.get(storeId)]) : []), [items, linesOf, storeId]);
  const found = useMemo(() => filterCatalog(items, query, sectionId || null), [items, query, sectionId]);
  const counts = useMemo(() => {
    const n: Record<Status, number> = { ok: 0, similar: 0, out: 0 };
    for (const i of found) n[statusOf(offers.get(i.id))]++;
    return n;
  }, [found, offers]);
  const groups = useMemo(() => {
    const shown = storeId && status ? found.filter((i) => statusOf(offers.get(i.id)) === status) : found;
    const known = new Set(sections.map((s) => s.id));
    const out: { section: GrocerySection | null; items: GroceryItem[] }[] = sections.map((s) => ({ section: s, items: shown.filter((i) => i.section_id === s.id) }));
    out.push({ section: null, items: shown.filter((i) => !i.section_id || !known.has(i.section_id)) });
    return out.filter((g) => g.items.length);
  }, [found, sections, storeId, status, offers]);

  const inCart = useMemo(() => items.filter((i) => cart.has(i.id)).map((i) => ({ ...i, ...cart.get(i.id)! })), [items, cart]);
  const cartOffers = useMemo(() => new Map(storeId ? linesOf(inCart).map((l) => [l.id, l.offers.get(storeId)]) : []), [inCart, linesOf, storeId]);
  const total = [...cartOffers.values()].reduce((s, o) => s + (o?.pay ?? 0), 0);
  const unpriced = storeId ? inCart.filter((i) => !cartOffers.get(i.id)).length : 0;

  const checkedAt = storeId ? [...byItem.values()].flatMap((p) => p.products).filter((p) => p.store_id === storeId && p.last_checked_at).map((p) => p.last_checked_at!).sort().at(-1) : null;
  const notice = !stores.length
    ? "Escolha os supermercados da casa em Ajustes para ver preços e disponibilidade."
    : !storeId
      ? "Sem preço e sem mercado. Escolha um para ver preços e disponibilidade."
      : syncing
        ? `Buscando preços e fotos no ${storeName(storeId)}.`
        : syncError
          ? `O ${storeName(storeId)} não respondeu agora. Estes são os últimos preços conhecidos.`
          : checkedAt
            ? `Preços do ${storeName(storeId)} consultados ${checkedText(checkedAt)}.`
            : `Ainda sem preços do ${storeName(storeId)}. Toque em Sincronizar.`;

  async function accept(offer: StoreOffer, yes = true) {
    const { error } = await createClient().from("store_products").update({ accepted: yes }).eq("id", offer.product.id);
    if (error) return toast({ text: ptError(error), tone: "erro" });
    reloadPrices();
    if (yes) toast({ text: "Agora conta como disponível.", action: { label: "Desfazer", run: () => accept(offer, false) } });
  }

  function onSaved(row: GroceryItem, toCart: Qty | null | "tirar", search: boolean) {
    setItems((prev) => (prev.some((x) => x.id === row.id) ? prev.map((x) => (x.id === row.id ? row : x)) : [...prev, row].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))));
    if (toCart === "tirar") saveCart(new Map([...cart].filter(([id]) => id !== row.id)));
    else if (toCart) saveCart(new Map(cart).set(row.id, toCart));
    setForm(null);
    setPicking(null);
    reloadPrices();
    toast(toCart === "tirar" ? `${row.name} saiu do carrinho.` : toCart ? `${row.name} está no carrinho.` : `${row.name} salvo.`);
    // Procura o produto nos mercados por trás; o preço aparece quando chegar
    if (search && row.auto_price !== false)
      createClient().functions.invoke("precos", { body: { action: "auto", householdId: household.id, itemId: row.id, force: true } }).then(() => reloadPrices());
  }

  async function saveList(target: string, name: string, day: string): Promise<string | null> {
    let id = target;
    let label = lists.lists.find((l) => l.id === target)?.name ?? name.trim();
    if (!target) {
      const { list, error } = await lists.createList(name, { shop_on: day || null, base_store_id: storeId });
      if (!list) return error;
      id = list.id;
      label = list.name;
    }
    const rows = inCart.map((i) => ({ list_id: id, item_id: i.id, household_id: household.id, on_list: true, checked: false, checked_at: null, quantity: i.quantity, unit: i.unit }));
    const { error } = await createClient().from("grocery_list_items").upsert(rows, { onConflict: "list_id,item_id" });
    if (error) return `${target ? "" : "A lista foi criada, mas os itens não entraram. "}${ptError(error)}`;
    lists.setActive(id);
    lists.reload();
    setRemoved(null);
    saveCart(new Map());
    setCreated(`${label}: ${count(rows.length, "item guardado", "itens guardados")}.`);
    return null;
  }

  const open = (item: GroceryItem) => (storeId ? setPicking(item) : setForm({ item }));
  const seen = detail && offers.get(detail.item.id);

  const panelBody = (
    <CartPanel
      items={inCart}
      hint={view === "lista" ? "Marque o círculo de um produto para ele entrar aqui." : "Toque em ADD em um produto para ele entrar aqui."}
      lists={lists.lists}
      created={created}
      total={storeId && inCart.length ? { label: `Total no ${storeName(storeId)}${unpriced ? `, ${unpriced} sem preço` : ""}`, value: total } : null}
      removed={removed?.name ?? ""}
      onStep={step}
      onRemove={remove}
      onUndo={undoRemove}
      onSave={saveList}
      onOpenLists={onOpenLists}
    />
  );
  const cartText = count(inCart.length, "item", "itens");

  return (
    <div className={`grid grid-cols-1 items-start gap-4 pb-8 lg:grid-cols-[minmax(0,1fr)_20rem] ${inCart.length || created ? "max-lg:pb-40" : ""}`}>
      <div className="min-w-0 space-y-4">
        <button type="button" onClick={() => setForm({ item: null })} className="btn min-h-12 w-full bg-lime md:hidden"><Plus className="size-5" aria-hidden /> Adicionar produto</button>

        <section className="card space-y-4 p-4 md:p-5" aria-label="Supermercado">
          <div className="flex items-end justify-between gap-2 md:items-center">
            <h2 className="card-title max-md:hidden">Supermercado</h2>
            <div className="min-w-0 flex-1 md:hidden">
              <label htmlFor="mercado" className="label">Supermercado</label>
              <select id="mercado" className="input" value={storeId ?? ""} onChange={(e) => chooseStore(e.target.value || null)}>
                <option value="">Só a lista</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            {storeId && (
              <button type="button" onClick={() => sync(storeId)} disabled={syncing} className="btn-secondary max-md:size-12 max-md:px-0" aria-label="Sincronizar com o supermercado" data-testid="sync">
                <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} aria-hidden /> <span className="max-md:hidden">{syncing ? "Sincronizando" : "Sincronizar"}</span>
              </button>
            )}
          </div>
          <div className="max-md:hidden">
            <Pills label="Escolher supermercado" soft options={[{ id: "", name: "Só a lista" }, ...stores]} value={storeId ?? ""} onChange={(id) => chooseStore(id || null)} />
          </div>
          {storeId && (
            <div role="group" aria-label="Filtrar por situação" className="flex flex-wrap gap-1.5 md:gap-2">
              {STATUSES.map((s) => (
                <button key={s.id} type="button" aria-pressed={status === s.id} onClick={() => setStatus(status === s.id ? null : s.id)} className={`inline-flex min-h-11 items-center rounded-full border-2 px-2.5 text-[13px] font-medium md:px-3.5 md:text-sm ${STATUS_BORDER[s.id]} ${status === s.id ? "bg-field" : ""}`} data-testid={`status-${s.id}`}>
                  {count(counts[s.id], s.one, s.many)}
                </button>
              ))}
            </div>
          )}
          <p role="status" className="text-sm text-muted" data-testid="sync-status">{notice}</p>
        </section>

        <div className="grid gap-3 max-md:grid-cols-2">
          <div>
            <label htmlFor="busca-produto" className="label">Buscar produto</label>
            <input id="busca-produto" type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" data-testid="product-search" />
          </div>
          <div className="min-w-0 md:hidden">
            <label htmlFor="departamento" className="label">Departamento</label>
            <select id="departamento" className="input" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">Todos</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="max-md:hidden">
            <Pills label="Departamentos" options={[{ id: "", name: "Todos" }, ...sections]} value={sectionId} onChange={setSectionId} />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">{count(groups.reduce((n, g) => n + g.items.length, 0), "produto", "produtos")}</p>
          <div role="group" aria-label="Visualização" className="flex shrink-0 gap-0.5 rounded-full bg-surface p-1">
            {VIEWS.map(({ id, name, Icon }) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => chooseView(id)} className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[15px] font-medium ${view === id ? "bg-accent text-accent-fg" : ""}`} data-testid={`view-${id}`}>
                <Icon className="size-4.5" aria-hidden /> {name}
              </button>
            ))}
          </div>
        </div>

        {market.error && <p role="alert" className="alert-error">{market.error}</p>}
        {market.loading ? (
          <div className="h-60 animate-pulse rounded-[28px] bg-surface" />
        ) : !groups.length ? (
          <p className="text-sm text-muted">{items.length ? "Nenhum produto com esse filtro." : "Ainda não há produtos. Toque em Adicionar produto para cadastrar o primeiro."}</p>
        ) : (
          groups.map((g) => (
            <section key={g.section?.id ?? "sem"} className="space-y-2.5" aria-label={g.section?.name ?? "Sem departamento"}>
              <h2 className="card-title">{g.section?.name ?? "Sem departamento"}</h2>
              {view === "lista" ? (
                <ul className="@container divide-y divide-border overflow-hidden rounded-[22px] bg-surface">
                  {g.items.map((item) => (
                    <ProductLine key={item.id} item={item} checked={cart.has(item.id)} priced={!!storeId} offer={offers.get(item.id)} onToggle={() => toggle(item)} onOpen={() => open(item)} onSeen={(o) => setDetail({ item, product: o.product })} />
                  ))}
                </ul>
              ) : (
                <ul className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
                  {g.items.map((item) => (
                    <ProductCard key={item.id} item={item} qty={cart.get(item.id)} priced={!!storeId} offer={offers.get(item.id)} info={byItem.get(item.id)} onStep={(dir) => step(item, dir)} onOpen={() => open(item)} onAccept={accept} onSearch={() => setPicking(item)} onSeen={(o) => setDetail({ item, product: o.product })} />
                  ))}
                </ul>
              )}
            </section>
          ))
        )}
      </div>

      <aside className="card sticky top-22 hidden max-h-[calc(100dvh-7rem)] space-y-4 overflow-y-auto p-5 lg:block" aria-label="Carrinho">
        <div className="flex items-center justify-between gap-2">
          <h2 className="card-title">Carrinho</h2>
          <span className="text-sm text-muted">{cartText}</span>
        </div>
        {panelBody}
      </aside>

      {(inCart.length > 0 || created) && (
        <div className="fixed inset-x-0 bottom-0 z-20 px-3 pb-[calc(env(safe-area-inset-bottom)+6rem)] md:left-auto md:w-96 md:pb-6 lg:hidden">
          <button type="button" onClick={() => setCartOpen(true)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-full bg-accent px-5 text-accent-fg shadow-[0_8px_30px_rgba(20,20,20,.2)]" data-testid="open-cart">
            <span className="flex items-center gap-2 font-medium"><ShoppingCart className="size-5" aria-hidden /> {inCart.length ? `${cartText} no carrinho` : "Lista guardada"}</span>
            <span className="tabular-nums">{storeId && inCart.length ? formatBRL(total) : "Ver"}</span>
          </button>
        </div>
      )}
      <Sheet open={cartOpen} title="Carrinho" onClose={() => setCartOpen(false)}>{panelBody}</Sheet>
      <Sheet open={!!form} title={form?.item ? "Detalhes do produto" : "Adicionar produto"} onClose={() => setForm(null)}>
        {form && (
          <ProductForm
            householdId={household.id}
            item={form.item}
            sections={sections}
            sectionId={sectionId || null}
            inCart={(form.item && cart.get(form.item.id)) || null}
            start={form.item ? startQty(form.item) : { quantity: 1, unit: null }}
            byWeight={form.item ? (byItem.get(form.item.id)?.products ?? []).map((p) => p.name) : []}
            onSaved={onSaved}
            onPrices={form.item ? () => { setPanel(form.item); setForm(null); } : null}
          />
        )}
      </Sheet>
      <Sheet open={!!picking && !!storeId} title="Escolher produto" onClose={() => setPicking(null)}>
        {picking && storeId && (
          <ProductPicker
            key={picking.id}
            item={picking}
            stores={stores}
            storeId={storeId}
            products={byItem.get(picking.id)?.products ?? []}
            cart={{ now: cart.get(picking.id) ?? null }}
            onEdit={() => { setForm({ item: picking }); setPicking(null); }}
            onDone={onSaved}
          />
        )}
      </Sheet>
      <ProductDetail shown={detail} storeName={storeName} action={seen && statusOf(seen) === "similar" ? { label: "Serve para nós", run: () => { accept(seen); setDetail(null); } } : null} onChange={detail ? () => { setPicking(detail.item); setDetail(null); } : undefined} onClose={() => setDetail(null)} />
      <Sheet open={!!panel} title={panel?.name ?? "Preços"} onClose={() => { setPanel(null); market.reload(); reloadPrices(); }}>
        {panel && <PricePanel item={panel} last={lastPaid(byItem.get(panel.id))} />}
      </Sheet>
    </div>
  );
}

export const lastPaid = (i: ItemPrices | undefined) =>
  i?.paid ? { price_paid: i.paid.price, purchased_at: i.paid.at, store_name: i.paid.store, quantity: null, unit: null, pack_qty: i.paid.pack?.qty ?? null, pack_unit: i.paid.pack?.unit ?? null } : null;

function ProductCard({ item, qty, priced, offer, info, onStep, onOpen, onAccept, onSearch, onSeen }: { item: GroceryItem; qty: Qty | undefined; priced: boolean; offer: StoreOffer | undefined; info: ItemPrices | undefined; onStep: (dir: 1 | -1) => void; onOpen: () => void; onAccept: (o: StoreOffer) => void; onSearch: () => void; onSeen: (o: StoreOffer) => void }) {
  const status = statusOf(offer);
  const photo = offer?.product.image_url ?? info?.best?.image_url ?? info?.products.find((p) => p.image_url)?.image_url;
  const details = describe(item);
  return (
    <li className={`space-y-2.5 rounded-[22px] border-2 bg-surface p-2.5 ${priced ? STATUS_BORDER[status] : "border-transparent"} ${priced && status === "out" ? "text-muted" : ""}`} data-testid="product-row" data-status={priced ? status : undefined}>
      <div className="flex flex-wrap items-center gap-2.5">
        <div className={`flex min-w-0 items-center gap-2.5 ${priced ? "flex-[1_1_250px]" : "flex-[1_1_9rem]"}`}>
          <Photo url={photo} name={item.name} faded={priced && status === "out"} />
          <button type="button" onClick={onOpen} className="flex min-h-13 min-w-0 flex-1 flex-col justify-center text-left" aria-label={`Detalhes de ${item.name}`}>
            <span className="block max-w-full font-medium break-words">{item.name}</span>
            {details && <span className="block max-w-full text-sm break-words text-muted">{details}</span>}
          </button>
        </div>
        <div className={`flex items-center justify-between gap-2.5 ${priced ? "flex-[1_1_250px]" : "ml-auto"}`}>
          {priced && !offer && <span className="text-[13px] font-medium">{STATUS_TEXT[status]}</span>}
          {priced && offer && (
            <button type="button" onClick={() => onSeen(offer)} className="flex min-h-11 items-center gap-1.5 text-left" aria-label={`Ver ${item.name} como o mercado anuncia`}>
              <span>
                <span className="block text-xl leading-tight font-medium tabular-nums">{formatBRL(Number(offer.product.last_price))}</span>
                <span className="block text-[13px] font-medium">{STATUS_TEXT[status]}</span>
              </span>
              <Info className="size-4.5" aria-hidden />
            </button>
          )}
          <Stepper name={item.name} value={qty?.quantity ?? 0} text={qty && qtyText(qty.quantity, qty.unit)} add={`Pôr ${item.name} no carrinho`} onStep={onStep} />
        </div>
      </div>
      {priced && status === "similar" && offer && (
        <div className="space-y-2 border-t border-border pt-2.5">
          <p className="text-sm break-words">No site: {offer.product.name}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onAccept(offer)} className="btn-secondary px-4 text-sm"><Check className="size-4" aria-hidden /> Serve para nós</button>
            <button type="button" onClick={onSearch} className="btn-secondary px-4 text-sm"><Search className="size-4" aria-hidden /> Ver opções</button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Linha da visualização em lista: só o círculo, o nome, o preço e a situação. O resto fica nos toques. */
function ProductLine({ item, checked, priced, offer, onToggle, onOpen, onSeen }: { item: GroceryItem; checked: boolean; priced: boolean; offer: StoreOffer | undefined; onToggle: () => void; onOpen: () => void; onSeen: (o: StoreOffer) => void }) {
  const status = statusOf(offer);
  const side = "flex min-h-13 shrink-0 flex-col items-end justify-center @lg:flex-row-reverse @lg:items-center @lg:gap-4";
  const situation = (
    <span className="flex items-center gap-1.5 text-[13px] font-medium @lg:w-28">
      <span className={`size-2 shrink-0 rounded-full ${STATUS_DOT[status]}`} aria-hidden /> {STATUS_TEXT[status]}
    </span>
  );
  return (
    <li className={`flex min-h-14 items-center gap-1 pr-4 pl-1.5 ${priced && status === "out" ? "text-muted" : ""}`} data-testid="product-line" data-status={priced ? status : undefined}>
      <label className="relative flex h-13 w-11 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={onToggle} aria-label={`${item.name} no carrinho`} />
        <span className="flex size-6 items-center justify-center rounded-full border-2 border-muted text-transparent peer-checked:border-accent peer-checked:bg-accent peer-checked:text-accent-fg peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground" aria-hidden>
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      </label>
      <button type="button" onClick={onOpen} className="min-h-13 min-w-0 flex-1 py-1.5 pr-2 text-left leading-tight font-medium break-words" aria-label={`Detalhes de ${item.name}`}>{item.name}</button>
      {priced && offer && (
        <button type="button" onClick={() => onSeen(offer)} className={side} aria-label={`Ver ${item.name} como o mercado anuncia, ${formatBRL(Number(offer.product.last_price))}, ${STATUS_TEXT[status]}`}>
          <span className="font-medium tabular-nums @lg:w-24 @lg:text-right">{formatBRL(Number(offer.product.last_price))}</span>
          {situation}
        </button>
      )}
      {priced && !offer && <span className={side}><span className="hidden w-24 @lg:block" />{situation}</span>}
    </li>
  );
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
function defaultName(used: string[]) {
  const base = `Compra de ${new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(new Date())}`;
  const taken = new Set(used.map((n) => n.toLowerCase()));
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
  return name;
}

/** O que está no carrinho e em que lista ele será guardado. */
function CartPanel({ items, hint, lists, total, created, removed, onStep, onRemove, onUndo, onSave, onOpenLists }: { items: GroceryItem[]; hint: string; lists: Lists["lists"]; total: { label: string; value: number } | null; created: string; removed: string; onStep: (item: GroceryItem, dir: 1 | -1) => void; onRemove: (item: GroceryItem) => void; onUndo: () => void; onSave: (target: string, name: string, day: string) => Promise<string | null>; onOpenLists: () => void }) {
  // O carrinho aparece na lateral e no painel do celular: cada um com os seus campos
  const uid = useId();
  const [target, setTarget] = useState("");
  // Só uma linha fica aberta por vez
  const [opened, setOpened] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const [day, setDay] = useState(today);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const name = typed ?? defaultName(lists.map((l) => l.name));

  return (
    <div className="space-y-4" data-sheet-own data-testid="cart">
      {created && (
        <div role="status" className="rounded-2xl bg-sage p-3.5">
          <p>{created}</p>
          <button type="button" onClick={onOpenLists} className="min-h-11 font-medium underline" data-testid="open-lists">Abrir em Listas</button>
        </div>
      )}
      {!items.length && !created && <p className="text-sm text-muted">{hint}</p>}
      {items.length > 0 && (
        <>
          <ul aria-label="Produtos no carrinho">
            {items.map((i) => (
              <li key={i.id}>
                <SwipeRow label={`Excluir ${i.name} do carrinho`} open={opened === i.id} onOpenChange={(o) => setOpened(o ? i.id : "")} onDelete={() => onRemove(i)}>
                  <div className="flex min-h-14 items-center gap-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{i.name}</span>
                      <span className="block text-sm break-words text-muted">{describe(i)}</span>
                    </span>
                    <Stepper name={i.name} value={i.quantity ?? 1} text={qtyText(i.quantity ?? 1, i.unit)} onStep={(dir) => onStep(i, dir)} />
                  </div>
                </SwipeRow>
              </li>
            ))}
          </ul>
          {total && (
            <p className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
              <span className="text-sm text-muted">{total.label}</span>
              <span className="text-xl font-medium tabular-nums" data-testid="cart-total">{formatBRL(total.value)}</span>
            </p>
          )}
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            const failed = await onSave(target, name, day);
            setError(failed ?? "");
            if (!failed) setTyped(null);
            setBusy(false);
          }}>
            <div>
              <label className="label" htmlFor={`${uid}-guardar-em`}>Guardar em</label>
              <select id={`${uid}-guardar-em`} className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Nova lista</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            {!target && (
              <>
                <div>
                  <label className="label" htmlFor={`${uid}-nome-lista`}>Nome da lista</label>
                  <input id={`${uid}-nome-lista`} className="input" value={name} maxLength={40} onChange={(e) => setTyped(e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor={`${uid}-data-lista`}>Data da compra</label>
                  <input id={`${uid}-data-lista`} type="date" className="input" value={day} onChange={(e) => setDay(e.target.value)} />
                </div>
              </>
            )}
            {error && <p role="alert" className="alert-error">{error}</p>}
            <button type="submit" disabled={busy} className="btn-primary min-h-12 w-full" data-testid="save-cart">{busy ? "Salvando…" : target ? "Acrescentar à lista" : "Criar lista"}</button>
          </form>
        </>
      )}
      {/* Fica dentro do carrinho: no celular ele cobre o aviso comum do app */}
      <div role="status" className="sticky bottom-0 z-10">
        {removed && (
          <div className="flex min-h-13 items-center gap-3 rounded-[20px] bg-foreground py-1 pr-2 pl-4 text-[0.9375rem] text-background shadow-lg">
            <span className="min-w-0 flex-1 py-2 break-words">{removed} saiu do carrinho.</span>
            <button type="button" onClick={onUndo} className="min-h-11 shrink-0 rounded-full px-3 font-semibold text-lime">Desfazer</button>
          </div>
        )}
      </div>
    </div>
  );
}
