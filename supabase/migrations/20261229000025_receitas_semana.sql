-- Fase 5 das receitas: plano da semana da casa e limite próprio do assistente da receita.
-- Só acrescenta: o app publicado continua funcionando com esta migração aplicada.

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  day date not null,
  meal text not null check (meal in ('cafe', 'almoco', 'lanche', 'jantar')),
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  servings int check (servings between 1 and 100),
  -- Quando os ingredientes foram para uma lista do mercado: evita somar duas vezes
  listed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index meal_plans_household_day_idx on public.meal_plans (household_id, day);
create index meal_plans_recipe_idx on public.meal_plans (recipe_id);

alter table public.meal_plans enable row level security;
create policy meal_plans_all on public.meal_plans for all to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id) and exists (select 1 from public.recipes r where r.id = recipe_id and r.household_id = meal_plans.household_id));
revoke all on public.meal_plans from anon;
grant select, insert, update, delete on public.meal_plans to authenticated;

-- Manda a semana para uma lista e marca as refeições, tudo ou nada.
-- Se alguém da casa já mandou uma delas, para tudo: a soma sairia em dobro.
create or replace function public.send_meal_plan_to_list(p_list uuid, p_meals uuid[], p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  h uuid;
  n int;
  res jsonb;
begin
  if coalesce(cardinality(p_meals), 0) not between 1 and 100 then
    raise exception 'Escolha ao menos uma refeição' using errcode = '22023';
  end if;
  select household_id into h from public.grocery_lists where id = p_list;
  if not found then
    raise exception 'Lista não encontrada' using errcode = '42501';
  end if;
  select count(*) into n from (
    select id from public.meal_plans
    where id = any (p_meals) and household_id = h and listed_at is null
    order by id
    for update
  ) locked;
  if n <> cardinality(p_meals) then
    raise exception 'O plano mudou ou já foi para a lista. Abra a semana de novo.' using errcode = 'P0001';
  end if;
  res := public.add_recipe_items_to_list(p_list, p_items);
  update public.meal_plans set listed_at = now() where id = any (p_meals);
  return res;
end;
$$;
revoke execute on function public.send_meal_plan_to_list(uuid, uuid[], jsonb) from public, anon;
grant execute on function public.send_meal_plan_to_list(uuid, uuid[], jsonb) to authenticated;

-- Perguntas ao assistente contam num limite separado das leituras de receita
alter table public.recipe_extractions
  add column kind text not null default 'leitura' check (kind in ('leitura', 'assistente'));

-- Exportação (LGPD) com o plano da semana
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
    'meal_plans', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.meal_plans m where m.household_id = p_household),
    'exported_at', now()
  );
end;
$$;
