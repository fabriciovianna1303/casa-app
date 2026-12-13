-- Compras pelo cupom com marca, tipo e tamanho de cada item, e comparativo com o preço de hoje.
-- purchases já tem brand, pack_qty e pack_unit (0010). Entram o nome como veio no cupom, o código de barras e o tipo.
alter table public.purchases
  add column receipt_name text check (receipt_name is null or char_length(receipt_name) <= 200),
  add column ean text check (ean is null or ean ~ '^[0-9]{8,14}$'),
  add column variety text check (variety is null or char_length(variety) <= 40);

-- Preço de hoje do mesmo produto (mesma marca e tamanho) em cada loja da casa, para cada item de um cupom.
-- Uma linha por item e loja; a busca seguinte substitui a anterior. Sem produto igual na loja: price fica vazio.
create table public.purchase_quotes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  purchase_id uuid not null references public.purchases (id) on delete cascade,
  store_id text not null references public.stores (id) on delete cascade,
  name text check (name is null or char_length(name) <= 300),
  brand text check (brand is null or char_length(brand) <= 120),
  pack_qty numeric check (pack_qty is null or pack_qty > 0),
  pack_unit text check (pack_unit is null or pack_unit in ('g', 'ml', 'un')),
  price numeric(10, 2) check (price is null or price >= 0),
  list_price numeric(10, 2) check (list_price is null or list_price >= 0),
  on_sale boolean not null default false,
  url text check (url is null or url ~* '^https://'),
  checked_at timestamptz not null default now(),
  unique (purchase_id, store_id)
);
create index purchase_quotes_household_idx on public.purchase_quotes (household_id, checked_at desc);

alter table public.purchase_quotes enable row level security;
create policy purchase_quotes_select on public.purchase_quotes for select to authenticated using (public.is_member(household_id));
create policy purchase_quotes_insert on public.purchase_quotes for insert to authenticated with check (public.is_member(household_id));
create policy purchase_quotes_update on public.purchase_quotes for update to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy purchase_quotes_delete on public.purchase_quotes for delete to authenticated using (public.is_member(household_id));

-- A cotação precisa ser de uma compra da mesma casa
create or replace function public.check_purchase_quote()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.purchases p where p.id = new.purchase_id and p.household_id = new.household_id) then
    raise exception 'Compra de outra casa' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger purchase_quotes_check before insert or update of purchase_id, household_id on public.purchase_quotes
  for each row execute function public.check_purchase_quote();

-- Quando o comparativo do cupom foi atualizado por último
alter table public.receipts add column quoted_at timestamptz;
create policy receipts_update on public.receipts for update to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
