-- Mercados do iFood da casa. Guarda só o nome e o endereço da página de cada um: o app abre a busca do item lá,
-- na conta da pessoa. Nenhum preço ou produto do iFood é copiado.
-- Só acrescenta: o app publicado continua funcionando com esta migração aplicada.

create table public.ifood_stores (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  -- /delivery/cidade/nome-do-mercado/código (o site é sempre www.ifood.com.br)
  path text not null check (char_length(path) <= 300 and path ~ '^/delivery/[a-z0-9-]+/[a-z0-9-]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  -- Desligado: some da hora de comprar, mas continua na lista dos ajustes
  active boolean not null default true,
  created_at timestamptz not null default now(),
  -- Também serve de índice por casa
  unique (household_id, path)
);

alter table public.ifood_stores enable row level security;
create policy ifood_stores_all on public.ifood_stores for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));

revoke all on public.ifood_stores from anon, authenticated;
grant select, insert, update, delete on public.ifood_stores to authenticated;

-- Exportação (LGPD) com os mercados do iFood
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
    'ifood_stores', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.ifood_stores s where s.household_id = p_household),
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
    'recipe_sends', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.recipe_sends s where s.household_id = p_household),
    'recipe_send_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.recipe_send_items i where i.household_id = p_household),
    'routines', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.routines r where r.household_id = p_household),
    'tasks', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.tasks t where t.household_id = p_household),
    'task_completions', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.task_completions c where c.household_id = p_household),
    'exported_at', now()
  );
end;
$$;
