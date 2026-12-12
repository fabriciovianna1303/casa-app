-- Fase 4: receitas salvas a partir de vídeos (Instagram, TikTok, YouTube) ou digitadas.

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  source_url text check (source_url is null or source_url ~* '^https?://'),
  source_platform text check (source_platform in ('instagram', 'tiktok', 'youtube', 'outro', 'manual')),
  source_author text,
  source_text text,                -- legenda/texto original, sempre guardado
  photo_path text,
  servings int check (servings between 1 and 100),
  total_minutes int check (total_minutes between 1 and 2880),
  steps text[] not null default '{}',
  tips text[] not null default '{}',
  tags text[] not null default '{}',
  favorite boolean not null default false,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index recipes_household_idx on public.recipes (household_id, created_at desc);
create trigger recipes_touch before update on public.recipes
  for each row execute function public.touch_updated_at();

create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  position int not null default 0,
  quantity numeric check (quantity >= 0),
  unit text,
  item text not null check (char_length(item) between 1 and 120),
  note text
);
create index recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_id, position);

-- Registro das extrações automáticas (limite diário por casa, para controlar o custo)
create table public.recipe_extractions (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null default auth.uid(),
  source_url text,
  ok boolean not null default false,
  created_at timestamptz not null default now()
);
create index recipe_extractions_idx on public.recipe_extractions (household_id, created_at desc);

alter table public.recipes enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.recipe_extractions enable row level security;

create policy recipes_all on public.recipes for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy recipe_ingredients_all on public.recipe_ingredients for all to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id) and exists (select 1 from public.recipes r where r.id = recipe_id and r.household_id = recipe_ingredients.household_id));
create policy recipe_extractions_select on public.recipe_extractions for select to authenticated
  using (public.is_member(household_id));
create policy recipe_extractions_insert on public.recipe_extractions for insert to authenticated
  with check (public.is_member(household_id) and user_id = auth.uid());

-- Exportação (LGPD) com as receitas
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
    'recipes', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.recipes r where r.household_id = p_household),
    'recipe_ingredients', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.recipe_ingredients i where i.household_id = p_household),
    'exported_at', now()
  );
end;
$$;
