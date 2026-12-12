-- Casa: fundação (perfis, casas, membros, convites, supermercados, lista de mercado)
-- Toda tabela da casa tem household_id e RLS ligado.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Perfis
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Casas e membros
-- ---------------------------------------------------------------------------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  city text,
  state text default 'SP',
  cep text check (cep is null or cep ~ '^[0-9]{8}$'),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index members_user_idx on public.members (user_id);

-- Funções auxiliares para RLS (security definer evita recursão nas policies de members)
create or replace function public.is_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = hid and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_owner(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = hid and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

create or replace function public.shares_household(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members a
    join public.members b on a.household_id = b.household_id
    where a.user_id = (select auth.uid()) and b.user_id = other
  );
$$;

-- ---------------------------------------------------------------------------
-- Convites por link
-- ---------------------------------------------------------------------------
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  expires_at timestamptz not null default now() + interval '7 days',
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index invites_household_idx on public.invites (household_id);

-- ---------------------------------------------------------------------------
-- Catálogo de supermercados
-- ---------------------------------------------------------------------------
create table public.stores (
  id text primary key,                 -- ex.: 'tauste', 'confianca'
  name text not null,
  website text,
  platform text,                       -- magento2, occ, vtex...
  adapter text,                        -- nome do adaptador de preços (Fase 5)
  cities text[] not null default '{}', -- cidades atendidas
  status text not null default 'planned' check (status in ('active', 'planned', 'broken')),
  created_at timestamptz not null default now()
);

create table public.household_stores (
  household_id uuid not null references public.households (id) on delete cascade,
  store_id text not null references public.stores (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (household_id, store_id)
);

create table public.store_requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  store_name text not null,
  city text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

insert into public.stores (id, name, website, platform, adapter, cities, status) values
  ('tauste', 'Tauste', 'https://www.tauste.com.br', 'magento2', 'tauste', array['Sorocaba'], 'planned'),
  ('confianca', 'Confiança', 'https://www.confianca.com.br', 'occ', 'confianca', array['Sorocaba', 'Bauru', 'Botucatu', 'Jaú', 'Marília'], 'planned');

-- ---------------------------------------------------------------------------
-- Lista de mercado
-- ---------------------------------------------------------------------------
create table public.grocery_sections (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  icon text,
  color text,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index grocery_sections_household_idx on public.grocery_sections (household_id, position);

-- Cada item é lembrado pela casa: volta para o mesmo setor quando é adicionado de novo.
create table public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  section_id uuid references public.grocery_sections (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  quantity numeric,
  unit text,
  note text,
  on_list boolean not null default true,   -- está na lista atual
  checked boolean not null default false,  -- já está no carrinho
  checked_at timestamptz,
  is_staple boolean not null default false, -- item fixo
  times_added int not null default 1,
  last_added_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index grocery_items_name_uniq on public.grocery_items (household_id, lower(name));
create index grocery_items_list_idx on public.grocery_items (household_id, on_list);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  item_id uuid references public.grocery_items (id) on delete set null,
  item_name text not null,
  store_id text references public.stores (id) on delete set null,
  store_name text,
  price_paid numeric(10, 2) not null check (price_paid >= 0),
  quantity numeric,
  unit text,
  purchased_at date not null default (now() at time zone 'America/Sao_Paulo')::date,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index purchases_item_idx on public.purchases (household_id, item_id, purchased_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger grocery_items_touch before update on public.grocery_items
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create or replace function public.seed_grocery_sections(hid uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.grocery_sections (household_id, name, icon, color, position) values
    (hid, 'Hortifrúti', '🥬', '#16a34a', 1),
    (hid, 'Padaria', '🥖', '#d97706', 2),
    (hid, 'Açougue e peixaria', '🥩', '#dc2626', 3),
    (hid, 'Frios e laticínios', '🧀', '#eab308', 4),
    (hid, 'Mercearia', '🍝', '#ea580c', 5),
    (hid, 'Matinais', '☕', '#92400e', 6),
    (hid, 'Bebidas', '🥤', '#0891b2', 7),
    (hid, 'Limpeza', '🧽', '#2563eb', 8),
    (hid, 'Higiene pessoal e beleza', '🧴', '#db2777', 9),
    (hid, 'Pet', '🐈‍⬛', '#7c3aed', 10),
    (hid, 'Bazar e utilidades', '🔋', '#64748b', 11),
    (hid, 'Congelados', '🧊', '#0ea5e9', 12);
$$;
revoke execute on function public.seed_grocery_sections(uuid) from public, anon, authenticated;

create or replace function public.create_household(p_name text, p_city text default null, p_cep text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Faça login para criar uma casa' using errcode = '28000';
  end if;
  insert into public.households (name, city, cep, created_by)
  values (trim(p_name), nullif(trim(p_city), ''), nullif(regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), ''), uid)
  returning id into hid;
  insert into public.members (household_id, user_id, role) values (hid, uid, 'owner');
  perform public.seed_grocery_sections(hid);
  return hid;
end;
$$;

create or replace function public.invite_preview(p_token text)
returns table (household_name text, city text, valid boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select h.name, h.city, (i.revoked_at is null and i.expires_at > now())
  from public.invites i
  join public.households h on h.id = i.household_id
  where i.token = p_token;
$$;

create or replace function public.accept_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invites%rowtype;
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Faça login para aceitar o convite' using errcode = '28000';
  end if;
  select * into inv from public.invites where token = p_token;
  if not found then
    raise exception 'Convite não encontrado' using errcode = 'P0002';
  end if;
  if inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'Este convite expirou ou foi cancelado' using errcode = 'P0001';
  end if;
  insert into public.members (household_id, user_id, role)
  values (inv.household_id, uid, 'member')
  on conflict (household_id, user_id) do nothing;
  return inv.household_id;
end;
$$;

-- Adiciona à lista reaproveitando o item lembrado (mesmo nome = mesmo setor).
create or replace function public.add_grocery_item(
  p_household uuid, p_name text, p_section uuid default null,
  p_quantity numeric default null, p_unit text default null
)
returns public.grocery_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item public.grocery_items;
begin
  insert into public.grocery_items (household_id, name, section_id, quantity, unit)
  values (p_household, trim(p_name), p_section, p_quantity, p_unit)
  on conflict (household_id, lower(name)) do update set
    on_list = true,
    checked = false,
    checked_at = null,
    section_id = coalesce(excluded.section_id, public.grocery_items.section_id),
    quantity = coalesce(excluded.quantity, public.grocery_items.quantity),
    unit = coalesce(excluded.unit, public.grocery_items.unit),
    times_added = public.grocery_items.times_added + 1,
    last_added_at = now()
  returning * into item;
  return item;
end;
$$;

-- Dados da casa para exportação (LGPD)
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
    'stores', (select coalesce(jsonb_agg(store_id), '[]') from public.household_stores where household_id = p_household),
    'grocery_sections', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.grocery_sections s where s.household_id = p_household),
    'grocery_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.grocery_items i where i.household_id = p_household),
    'purchases', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.purchases p where p.household_id = p_household),
    'exported_at', now()
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.stores enable row level security;
alter table public.household_stores enable row level security;
alter table public.store_requests enable row level security;
alter table public.grocery_sections enable row level security;
alter table public.grocery_items enable row level security;
alter table public.purchases enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_household(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Casas são criadas só pela RPC create_household.
create policy households_select on public.households for select to authenticated
  using (public.is_member(id));
create policy households_update on public.households for update to authenticated
  using (public.is_owner(id)) with check (public.is_owner(id));
create policy households_delete on public.households for delete to authenticated
  using (public.is_owner(id));

-- Membros entram só pelas RPCs; o dono remove, e cada um pode sair.
create policy members_select on public.members for select to authenticated
  using (public.is_member(household_id));
create policy members_delete on public.members for delete to authenticated
  using (public.is_owner(household_id) or user_id = (select auth.uid()));
create policy members_update on public.members for update to authenticated
  using (public.is_owner(household_id)) with check (public.is_owner(household_id));

create policy invites_select on public.invites for select to authenticated
  using (public.is_member(household_id));
create policy invites_insert on public.invites for insert to authenticated
  with check (public.is_member(household_id));
create policy invites_update on public.invites for update to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));

create policy stores_select on public.stores for select to authenticated using (true);

create policy household_stores_select on public.household_stores for select to authenticated
  using (public.is_member(household_id));
create policy household_stores_insert on public.household_stores for insert to authenticated
  with check (public.is_owner(household_id));
create policy household_stores_delete on public.household_stores for delete to authenticated
  using (public.is_owner(household_id));

create policy store_requests_all on public.store_requests for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));

create policy grocery_sections_all on public.grocery_sections for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy grocery_items_all on public.grocery_items for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy purchases_all on public.purchases for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));

grant execute on function public.create_household(text, text, text) to authenticated;
grant execute on function public.invite_preview(text) to anon, authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.add_grocery_item(uuid, text, uuid, numeric, text) to authenticated;
grant execute on function public.export_household(uuid) to authenticated;

-- Tempo real para a lista compartilhada
alter publication supabase_realtime add table public.grocery_items, public.grocery_sections;
alter table public.grocery_items replica identity full;

-- Exclusão da própria conta (LGPD). Casas em que a pessoa é a única dona são apagadas junto.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Faça login' using errcode = '28000';
  end if;
  delete from public.households h
  where exists (select 1 from public.members m where m.household_id = h.id and m.user_id = uid and m.role = 'owner')
    and not exists (select 1 from public.members m where m.household_id = h.id and m.user_id <> uid and m.role = 'owner');
  delete from auth.users where id = uid;
end;
$$;
grant execute on function public.delete_my_account() to authenticated;
