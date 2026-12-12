-- Fase 5: preços dos supermercados (Tauste e Confiança em Sorocaba).

-- Lojas: unidades (filiais) de cada rede e se a coleta automática é permitida.
alter table public.stores
  add column locations jsonb not null default '[]',   -- [{ "id": "sorocaba1", "city": "Sorocaba", "label": "Sorocaba 1", "address": "..." }]
  add column auto_collect boolean not null default false;

update public.stores set
  status = 'active',
  auto_collect = false,  -- o robots.txt do Tauste proíbe robôs: preço só quando alguém da casa pede
  locations = '[
    {"id": "sorocaba1", "city": "Sorocaba", "label": "Sorocaba 1", "address": "CEP 18048-110"},
    {"id": "sorocaba2", "city": "Sorocaba", "label": "Sorocaba 2", "address": "CEP 18076-005"},
    {"id": "sorocaba3", "city": "Sorocaba", "label": "Sorocaba 3", "address": "CEP 18043-003"},
    {"id": "campinas1", "city": "Campinas", "label": "Campinas"},
    {"id": "jundiai", "city": "Jundiaí", "label": "Jundiaí"},
    {"id": "bauru", "city": "Bauru", "label": "Bauru"},
    {"id": "marilia", "city": "Marília", "label": "Marília"},
    {"id": "saojosedoscampos", "city": "São José dos Campos", "label": "São José dos Campos"},
    {"id": "taubate", "city": "Taubaté", "label": "Taubaté"}
  ]',
  cities = array['Sorocaba', 'Campinas', 'Jundiaí', 'Bauru', 'Marília', 'São José dos Campos', 'Taubaté']
where id = 'tauste';

update public.stores set
  status = 'active',
  auto_collect = true,
  locations = '[
    {"id": "ConfiancaSorocaba", "city": "Sorocaba", "label": "Sorocaba"},
    {"id": "200001", "city": "Sorocaba", "label": "Sorocaba (loja 183)"},
    {"id": "Confianca", "city": "Bauru", "label": "Bauru"},
    {"id": "ConfiancaBotucatu", "city": "Botucatu", "label": "Botucatu"},
    {"id": "ConfiancaJau", "city": "Jaú", "label": "Jaú"},
    {"id": "ConfiancaEsmeralda", "city": "Marília", "label": "Marília"}
  ]'
where id = 'confianca';

-- Qual unidade a casa usa em cada rede (preço muda por unidade).
alter table public.household_stores add column location text;
create policy household_stores_update on public.household_stores for update to authenticated
  using (public.is_owner(household_id)) with check (public.is_owner(household_id));

-- Item monitorado: marca preferida e marcas aceitas como similares.
alter table public.grocery_items
  add column monitored boolean not null default false,
  add column preferred_brand text check (preferred_brand is null or char_length(preferred_brand) <= 60),
  add column accepted_brands text[] not null default '{}';

-- Vínculo item da casa ↔ produto de uma loja (o usuário confirma o SKU).
create table public.store_products (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  item_id uuid not null references public.grocery_items (id) on delete cascade,
  store_id text not null references public.stores (id) on delete cascade,
  location text not null,
  external_id text not null check (char_length(external_id) between 1 and 200),
  name text not null check (char_length(name) between 1 and 300),
  brand text,
  url text check (url is null or url ~* '^https://'),
  image_url text check (image_url is null or image_url ~* '^https://'),
  pack_qty numeric check (pack_qty is null or pack_qty > 0),
  pack_unit text check (pack_unit is null or pack_unit in ('g', 'ml', 'un')),
  is_similar boolean not null default false,
  -- último resultado da coleta (cópia do snapshot mais recente, para a lista abrir rápido)
  last_price numeric(10, 2),
  last_list_price numeric(10, 2),
  last_available boolean,
  last_checked_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (item_id, store_id, external_id)
);
create index store_products_household_idx on public.store_products (household_id, item_id);
create index store_products_collect_idx on public.store_products (store_id, location, external_id);

-- Histórico de preços.
create table public.price_snapshots (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  store_product_id uuid not null references public.store_products (id) on delete cascade,
  price numeric(10, 2),
  list_price numeric(10, 2),
  on_sale boolean not null default false,
  unit_price numeric(12, 4),           -- por kg, L ou unidade
  available boolean not null default true,
  source text not null default 'manual' check (source in ('auto', 'manual')),
  collected_at timestamptz not null default now()
);
create index price_snapshots_product_idx on public.price_snapshots (store_product_id, collected_at desc);

-- Saúde de cada adaptador (para avisar quando um site mudar).
create table public.adapter_runs (
  id bigint generated always as identity primary key,
  store_id text not null references public.stores (id) on delete cascade,
  ok boolean not null,
  checked int not null default 0,
  failed int not null default 0,
  error text,
  ran_at timestamptz not null default now()
);
create index adapter_runs_idx on public.adapter_runs (store_id, ran_at desc);

alter table public.store_products enable row level security;
alter table public.price_snapshots enable row level security;
alter table public.adapter_runs enable row level security;

create policy store_products_all on public.store_products for all to authenticated
  using (public.is_member(household_id))
  with check (
    public.is_member(household_id)
    and exists (select 1 from public.grocery_items i where i.id = item_id and i.household_id = store_products.household_id)
  );
create policy price_snapshots_select on public.price_snapshots for select to authenticated
  using (public.is_member(household_id));
create policy price_snapshots_insert on public.price_snapshots for insert to authenticated
  with check (
    public.is_member(household_id)
    and exists (select 1 from public.store_products p where p.id = store_product_id and p.household_id = price_snapshots.household_id)
  );
create policy adapter_runs_select on public.adapter_runs for select to authenticated using (true);
-- adapter_runs só recebe gravação da função de coleta (service role).

-- Limite de itens monitorados por casa (controla o custo da coleta).
create or replace function public.check_monitored_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.monitored and not coalesce(old.monitored, false) then
    if (select count(*) from public.grocery_items where household_id = new.household_id and monitored and id <> new.id) >= 80 then
      raise exception 'Limite de 80 itens monitorados por casa' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger grocery_items_monitored_limit before insert or update of monitored on public.grocery_items
  for each row execute function public.check_monitored_limit();
revoke execute on function public.check_monitored_limit() from public, anon, authenticated;

alter publication supabase_realtime add table public.store_products;

-- Exportação (LGPD) com preços
create or replace function public.export_household(p_household uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_member(p_household) then
    raise exception 'Sem acesso a esta casa' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'household', (select to_jsonb(h) from public.households h where h.id = p_household),
    'members', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.members m where m.household_id = p_household),
    'stores', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.household_stores s where s.household_id = p_household),
    'grocery_sections', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.grocery_sections s where s.household_id = p_household),
    'grocery_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.grocery_items i where i.household_id = p_household),
    'purchases', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.purchases p where p.household_id = p_household),
    'store_products', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.store_products p where p.household_id = p_household),
    'price_snapshots', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.price_snapshots p where p.household_id = p_household),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.rooms r where r.household_id = p_household),
    'home_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.home_items i where i.household_id = p_household),
    'pets', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.pets p where p.household_id = p_household),
    'pet_events', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.pet_events e where e.household_id = p_household),
    'pet_purchases', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.pet_purchases c where c.household_id = p_household),
    'recipes', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.recipes r where r.household_id = p_household),
    'recipe_ingredients', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.recipe_ingredients i where i.household_id = p_household),
    'exported_at', now()
  );
end;
$$;
