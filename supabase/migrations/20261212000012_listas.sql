-- Várias listas de mercado ("Lista atual", "Compra do mês"…).
-- Só acrescenta: grocery_items continua sendo o catálogo da casa (nome, setor, preço monitorado) e nada é apagado.
-- Quem está em cada lista (e quantidade, unidade, marcado) passa a ficar em grocery_list_items.

create table public.grocery_lists (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  is_default boolean not null default false,
  position int not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index grocery_lists_household_idx on public.grocery_lists (household_id, position);
-- Uma lista padrão por casa (a que recebe itens de receitas e importações)
create unique index grocery_lists_default_uniq on public.grocery_lists (household_id) where is_default;

create table public.grocery_list_items (
  list_id uuid not null references public.grocery_lists (id) on delete cascade,
  item_id uuid not null references public.grocery_items (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  on_list boolean not null default true,
  checked boolean not null default false,
  checked_at timestamptz,
  quantity numeric,
  unit text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (list_id, item_id)
);
create index grocery_list_items_household_idx on public.grocery_list_items (household_id, list_id);
create index grocery_list_items_item_idx on public.grocery_list_items (item_id);

create trigger grocery_list_items_touch before update on public.grocery_list_items
  for each row execute function public.touch_updated_at();

alter table public.grocery_lists enable row level security;
alter table public.grocery_list_items enable row level security;

create policy grocery_lists_select on public.grocery_lists for select to authenticated
  using (public.is_member(household_id));
create policy grocery_lists_insert on public.grocery_lists for insert to authenticated
  with check (public.is_member(household_id));
create policy grocery_lists_update on public.grocery_lists for update to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
-- A lista padrão não pode ser apagada
create policy grocery_lists_delete on public.grocery_lists for delete to authenticated
  using (public.is_member(household_id) and not is_default);

create policy grocery_list_items_all on public.grocery_list_items for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));

-- Lista padrão de cada casa e o que já estava na lista atual (on_list) passa para ela
insert into public.grocery_lists (household_id, name, is_default, position)
select id, 'Lista atual', true, 0 from public.households;

insert into public.grocery_list_items (list_id, item_id, household_id, on_list, checked, checked_at, quantity, unit)
select l.id, i.id, i.household_id, true, i.checked, i.checked_at, i.quantity, i.unit
from public.grocery_items i
join public.grocery_lists l on l.household_id = i.household_id and l.is_default
where i.on_list;

create or replace function public.ensure_default_grocery_list(p_household uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  lid uuid;
begin
  if not public.is_member(p_household) then
    raise exception 'Sem acesso a esta casa' using errcode = '42501';
  end if;
  insert into public.grocery_lists (household_id, name, is_default, position)
  values (p_household, 'Lista atual', true, 0)
  on conflict (household_id) where is_default do nothing;
  select id into lid from public.grocery_lists where household_id = p_household and is_default;
  return lid;
end;
$$;

-- Adiciona a uma lista reaproveitando o item lembrado (mesmo nome = mesmo setor).
create or replace function public.add_grocery_item_to_list(
  p_list uuid, p_name text, p_section uuid default null,
  p_quantity numeric default null, p_unit text default null
)
returns public.grocery_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  l public.grocery_lists;
  item public.grocery_items;
begin
  select * into l from public.grocery_lists where id = p_list;
  if not found then
    raise exception 'Lista não encontrada' using errcode = '42501';
  end if;
  insert into public.grocery_items (household_id, name, section_id, quantity, unit)
  values (l.household_id, btrim(p_name), p_section, p_quantity, p_unit)
  on conflict (household_id, lower(name)) do update set
    -- on_list/checked do catálogo seguem acompanhando a lista padrão para a versão antiga do app, que ainda lê esses campos
    on_list = true,
    checked = false,
    checked_at = null,
    section_id = coalesce(excluded.section_id, public.grocery_items.section_id),
    quantity = coalesce(excluded.quantity, public.grocery_items.quantity),
    unit = coalesce(excluded.unit, public.grocery_items.unit),
    times_added = public.grocery_items.times_added + 1,
    last_added_at = now()
  returning * into item;
  insert into public.grocery_list_items (list_id, item_id, household_id, on_list, checked, quantity, unit)
  values (p_list, item.id, l.household_id, true, false, coalesce(p_quantity, item.quantity), coalesce(p_unit, item.unit))
  on conflict (list_id, item_id) do update set
    on_list = true,
    checked = false,
    checked_at = null,
    quantity = coalesce(p_quantity, public.grocery_list_items.quantity, item.quantity),
    unit = coalesce(p_unit, public.grocery_list_items.unit, item.unit);
  return item;
end;
$$;

-- A função antiga (receitas, importações) passa a adicionar na lista padrão
create or replace function public.add_grocery_item(
  p_household uuid, p_name text, p_section uuid default null,
  p_quantity numeric default null, p_unit text default null
)
returns public.grocery_items
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return public.add_grocery_item_to_list(public.ensure_default_grocery_list(p_household), p_name, p_section, p_quantity, p_unit);
end;
$$;

-- Copia os itens de uma lista para outra (ex.: "Compra do mês" → "Lista atual"). Não apaga nada.
create or replace function public.copy_grocery_list(p_from uuid, p_to uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n int;
begin
  if not exists (select 1 from public.grocery_lists a join public.grocery_lists b on b.household_id = a.household_id where a.id = p_from and b.id = p_to) then
    raise exception 'Listas inválidas' using errcode = '42501';
  end if;
  with src as (
    select household_id, item_id, quantity, unit from public.grocery_list_items where list_id = p_from and on_list
  ), up as (
    insert into public.grocery_list_items (list_id, item_id, household_id, on_list, checked, quantity, unit)
    select p_to, item_id, household_id, true, false, quantity, unit from src
    on conflict (list_id, item_id) do update set on_list = true, checked = false, checked_at = null,
      quantity = coalesce(excluded.quantity, public.grocery_list_items.quantity),
      unit = coalesce(excluded.unit, public.grocery_list_items.unit)
    returning 1
  )
  select count(*) into n from up;
  return n;
end;
$$;

revoke execute on function public.ensure_default_grocery_list(uuid) from public, anon;
revoke execute on function public.add_grocery_item_to_list(uuid, text, uuid, numeric, text) from public, anon;
revoke execute on function public.copy_grocery_list(uuid, uuid) from public, anon;
grant execute on function public.ensure_default_grocery_list(uuid) to authenticated;
grant execute on function public.add_grocery_item_to_list(uuid, text, uuid, numeric, text) to authenticated;
grant execute on function public.copy_grocery_list(uuid, uuid) to authenticated;

-- Exportação da casa (LGPD) inclui as listas (mesma função da migration 8, com duas linhas a mais)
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
    'grocery_lists', (select coalesce(jsonb_agg(to_jsonb(l)), '[]') from public.grocery_lists l where l.household_id = p_household),
    'grocery_list_items', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.grocery_list_items x where x.household_id = p_household),
    'purchases', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.purchases p where p.household_id = p_household),
    'receipts', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.receipts r where r.household_id = p_household),
    'store_products', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.store_products p where p.household_id = p_household),
    'price_snapshots', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.price_snapshots p where p.household_id = p_household),
    'alerts', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.alerts a where a.household_id = p_household),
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

alter publication supabase_realtime add table public.grocery_lists, public.grocery_list_items;
