-- Fase 3: compras para a casa por cômodo e cuidados do Salem (e de outros pets no futuro).

-- ---------- Casa por cômodo ----------
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  icon text,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index rooms_household_idx on public.rooms (household_id, position);

create table public.home_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  room_id uuid references public.rooms (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  priority text not null default 'quero' check (priority in ('precisa', 'quero', 'um_dia')),
  estimated_price numeric(10, 2) check (estimated_price >= 0),
  store_url text check (store_url is null or store_url ~* '^https?://'),
  photo_path text,
  note text,
  status text not null default 'a_comprar' check (status in ('a_comprar', 'comprado')),
  bought_at date,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index home_items_household_idx on public.home_items (household_id, status, room_id);
create trigger home_items_touch before update on public.home_items
  for each row execute function public.touch_updated_at();

create or replace function public.seed_rooms(hid uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.rooms (household_id, name, icon, position) values
    (hid, 'Cozinha', '🍳', 1),
    (hid, 'Quarto', '🛏️', 2),
    (hid, 'Banheiro', '🛁', 3),
    (hid, 'Sala', '🛋️', 4),
    (hid, 'Área de serviço', '🧺', 5),
    (hid, 'Escritório', '💻', 6);
$$;
revoke execute on function public.seed_rooms(uuid) from public, anon, authenticated;

-- Casas que já existem ganham os cômodos padrão
select public.seed_rooms(h.id) from public.households h
where not exists (select 1 from public.rooms r where r.household_id = h.id);

-- Novas casas: setores do mercado + cômodos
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
  perform public.seed_rooms(hid);
  return hid;
end;
$$;

-- ---------- Pets ----------
create table public.pets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  species text not null default 'gato',
  breed text,
  sex text check (sex in ('macho', 'femea')),
  birth_date date,
  microchip text,
  neutered boolean,
  vet_name text,
  vet_phone text,
  vet_notes text,
  photo_path text,
  created_at timestamptz not null default now()
);
create index pets_household_idx on public.pets (household_id);

-- Histórico de saúde. Um evento com next_date vira lembrete até que outro da mesma série seja registrado.
create table public.pet_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid not null references public.pets (id) on delete cascade,
  kind text not null check (kind in ('vacina', 'vermifugo', 'antipulgas', 'exame', 'consulta', 'peso', 'outro')),
  title text,           -- vacina V4, antirrábica, nome do exame, produto
  dose text,
  vet text,
  weight_kg numeric(5, 2) check (weight_kg > 0 and weight_kg < 200),
  notes text,
  attachment_path text, -- foto do cartão ou PDF do exame (Storage)
  event_date date not null default (now() at time zone 'America/Sao_Paulo')::date,
  next_date date,
  remind_days int not null default 7 check (remind_days between 0 and 90),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (next_date is null or next_date >= event_date)
);
create index pet_events_pet_idx on public.pet_events (pet_id, kind, event_date desc);

-- Série do lembrete: vacinas e exames por nome; o resto por tipo
create or replace function public.pet_event_series(kind text, title text)
returns text
language sql
immutable
set search_path = ''
as $$
  select kind || ':' || case when kind in ('vacina', 'exame', 'outro') then lower(trim(coalesce(title, ''))) else '' end;
$$;

-- Lembretes ativos: o evento mais recente de cada série, se tiver próxima data.
create view public.pet_reminders with (security_invoker = true) as
select e.id as event_id, e.household_id, e.pet_id, p.name as pet_name, e.kind, e.title, e.event_date,
       e.next_date, e.remind_days, (e.next_date - e.remind_days) as remind_on,
       (e.next_date - e.remind_days) <= (now() at time zone 'America/Sao_Paulo')::date as due,
       e.next_date < (now() at time zone 'America/Sao_Paulo')::date as overdue
from (
  select distinct on (pet_id, public.pet_event_series(kind, title)) *
  from public.pet_events
  where kind <> 'peso'
  order by pet_id, public.pet_event_series(kind, title), event_date desc, created_at desc
) e
join public.pets p on p.id = e.pet_id
where e.next_date is not null;

create table public.pet_purchases (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid references public.pets (id) on delete set null,
  category text not null default 'racao' check (category in ('racao', 'areia', 'petisco', 'remedio', 'outro')),
  item_name text not null check (char_length(item_name) between 1 and 120),
  quantity numeric check (quantity > 0),
  unit text,
  price_paid numeric(10, 2) check (price_paid >= 0),
  store_name text,
  purchased_at date not null default (now() at time zone 'America/Sao_Paulo')::date,
  lasts_days int check (lasts_days between 1 and 365), -- quanto costuma durar (opcional)
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index pet_purchases_idx on public.pet_purchases (household_id, lower(item_name), purchased_at desc);

-- ---------- RLS ----------
alter table public.rooms enable row level security;
alter table public.home_items enable row level security;
alter table public.pets enable row level security;
alter table public.pet_events enable row level security;
alter table public.pet_purchases enable row level security;

create policy rooms_all on public.rooms for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy home_items_all on public.home_items for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy pets_all on public.pets for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
-- O evento precisa ser de um pet da mesma casa
create policy pet_events_all on public.pet_events for all to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id) and exists (select 1 from public.pets p where p.id = pet_id and p.household_id = pet_events.household_id));
create policy pet_purchases_all on public.pet_purchases for all to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id) and (pet_id is null or exists (select 1 from public.pets p where p.id = pet_id and p.household_id = pet_purchases.household_id)));

grant select on public.pet_reminders to authenticated;

-- ---------- Anexos (fotos e PDFs) ----------
-- Caminho: <household_id>/<pasta>/<arquivo>. Só membros da casa leem e gravam.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('anexos', 'anexos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

create or replace function public.storage_household_ok(object_name text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  first text := split_part(object_name, '/', 1);
begin
  if first !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_member(first::uuid);
end;
$$;
revoke execute on function public.storage_household_ok(text) from public, anon;
grant execute on function public.storage_household_ok(text) to authenticated;

create policy anexos_select on storage.objects for select to authenticated
  using (bucket_id = 'anexos' and public.storage_household_ok(name));
create policy anexos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'anexos' and public.storage_household_ok(name));
create policy anexos_update on storage.objects for update to authenticated
  using (bucket_id = 'anexos' and public.storage_household_ok(name));
create policy anexos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'anexos' and public.storage_household_ok(name));

-- ---------- Exportação (LGPD) com os dados novos ----------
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
    'rooms', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.rooms r where r.household_id = p_household),
    'home_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.home_items i where i.household_id = p_household),
    'pets', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.pets p where p.household_id = p_household),
    'pet_events', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.pet_events e where e.household_id = p_household),
    'pet_purchases', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.pet_purchases c where c.household_id = p_household),
    'exported_at', now()
  );
end;
$$;

-- Tempo real: a casa toda vê as mudanças
alter publication supabase_realtime add table public.home_items, public.pet_events;
alter table public.home_items replica identity full;
alter table public.pet_events replica identity full;
