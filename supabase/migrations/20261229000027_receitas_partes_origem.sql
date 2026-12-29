-- Fase 6 das receitas: parte e passo de cada ingrediente, e a receita de onde veio cada item da lista (com desfazer).
-- Só acrescenta: o app publicado continua funcionando com esta migração aplicada.

-- Parte da receita ("Massa", "Recheio") e passos em que a linha entra, a partir de 1. Nulo e vazio = a fonte não diz.
alter table public.recipe_ingredients
  add column section text check (char_length(section) between 1 and 60),
  add column used_in smallint[] not null default '{}';

-- Um envio de receita para uma lista do mercado
create table public.recipe_sends (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  list_id uuid not null references public.grocery_lists (id) on delete cascade,
  -- Apagar a receita não apaga a origem: o nome fica guardado
  recipe_id uuid references public.recipes (id) on delete set null,
  title text not null,
  meal_plan_id uuid references public.meal_plans (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index recipe_sends_household_idx on public.recipe_sends (household_id);
create index recipe_sends_list_idx on public.recipe_sends (list_id, created_at desc);
create index recipe_sends_recipe_idx on public.recipe_sends (recipe_id);
create index recipe_sends_meal_idx on public.recipe_sends (meal_plan_id);

create table public.recipe_send_items (
  id bigint generated always as identity primary key,
  send_id uuid not null references public.recipe_sends (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  list_id uuid not null,
  item_id uuid not null references public.grocery_items (id) on delete cascade,
  -- Quanto este envio pôs na lista; nulo = só o nome do item
  quantity numeric,
  unit text,
  -- Falso: o item já estava em outra unidade e a quantidade da lista não mudou
  applied boolean not null default true,
  -- O item já estava na lista antes deste envio
  was_there boolean not null default false,
  foreign key (list_id, item_id) references public.grocery_list_items (list_id, item_id) on delete cascade
);
create index recipe_send_items_send_idx on public.recipe_send_items (send_id);
create index recipe_send_items_list_item_idx on public.recipe_send_items (list_id, item_id);
create index recipe_send_items_item_idx on public.recipe_send_items (item_id);
create index recipe_send_items_household_idx on public.recipe_send_items (household_id);

alter table public.recipe_sends enable row level security;
alter table public.recipe_send_items enable row level security;
create policy recipe_sends_all on public.recipe_sends for all to authenticated
  using (public.is_member(household_id))
  with check (
    public.is_member(household_id)
    and exists (select 1 from public.grocery_lists l where l.id = list_id and l.household_id = recipe_sends.household_id)
  );
create policy recipe_send_items_all on public.recipe_send_items for all to authenticated
  using (public.is_member(household_id))
  with check (
    public.is_member(household_id)
    and exists (select 1 from public.recipe_sends s where s.id = send_id and s.household_id = recipe_send_items.household_id and s.list_id = recipe_send_items.list_id)
  );
revoke all on public.recipe_sends, public.recipe_send_items from anon;
grant select, insert, update, delete on public.recipe_sends, public.recipe_send_items to authenticated;

-- Item que sai da lista (comprado ou tirado à mão) perde a origem: se voltar, começa do zero
create or replace function public.forget_recipe_send_items()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  touched uuid[];
begin
  with gone as (
    delete from public.recipe_send_items where list_id = new.list_id and item_id = new.item_id returning send_id
  )
  select array_agg(distinct send_id) into touched from gone;
  delete from public.recipe_sends s
  where s.id = any (touched) and not exists (select 1 from public.recipe_send_items i where i.send_id = s.id);
  return null;
end;
$$;
revoke execute on function public.forget_recipe_send_items() from public, anon, authenticated;
create trigger grocery_list_items_forget_send after update on public.grocery_list_items
  for each row when (old.on_list and not new.on_list) execute function public.forget_recipe_send_items();

-- Manda uma ou mais receitas para a lista, guardando o que cada uma pôs. Tudo ou nada.
-- p_sends: [{"recipe","meal","items":[{"name","section","quantity","unit"}]}]; "meal" é a refeição do plano, ou nulo.
-- Devolve {"sends":[ids],"items":[{"name","status"}]}, com os mesmos status de add_recipe_items_to_list.
create or replace function public.send_recipes_to_list(p_list uuid, p_sends jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  l public.grocery_lists;
  s jsonb;
  x record;
  cur record;
  a record;
  b record;
  after_q numeric;
  after_u text;
  q numeric;
  u text;
  st text;
  present boolean;
  item public.grocery_items;
  rec public.recipes;
  meals uuid[] := '{}';
  sends uuid[] := '{}';
  sid uuid;
  n int;
  started jsonb := '{}'::jsonb;
  res jsonb := '{}'::jsonb;
begin
  -- Mesma trava de add_recipe_items_to_list: dois celulares somam um depois do outro
  select * into l from public.grocery_lists where id = p_list for update;
  if not found then
    raise exception 'Lista não encontrada' using errcode = '42501';
  end if;
  if jsonb_typeof(p_sends) is distinct from 'array' or jsonb_array_length(p_sends) not between 1 and 100 then
    raise exception 'Escolha ao menos uma receita' using errcode = '22023';
  end if;
  if (select coalesce(sum(jsonb_array_length(e->'items')), 0) from jsonb_array_elements(p_sends) e) not between 1 and 2000 then
    raise exception 'Itens inválidos' using errcode = '22023';
  end if;

  -- Se alguém da casa já mandou uma das refeições, para tudo: a soma sairia em dobro
  select coalesce(array_agg((e->>'meal')::uuid), '{}') into meals from jsonb_array_elements(p_sends) e where e->>'meal' is not null;
  if cardinality(meals) > 0 then
    select count(*) into n from (
      select id from public.meal_plans
      where id = any (meals) and household_id = l.household_id and listed_at is null
      order by id
      for update
    ) locked;
    if n <> cardinality(meals) then
      raise exception 'O plano mudou ou já foi para a lista. Abra a semana de novo.' using errcode = 'P0001';
    end if;
  end if;

  for s in select value from jsonb_array_elements(p_sends) with ordinality order by ordinality loop
    select * into rec from public.recipes where id = (s->>'recipe')::uuid and household_id = l.household_id;
    if not found then
      raise exception 'Receita não encontrada' using errcode = '42501';
    end if;
    insert into public.recipe_sends (household_id, list_id, recipe_id, title, meal_plan_id)
    values (l.household_id, p_list, rec.id, rec.title, (s->>'meal')::uuid)
    returning id into sid;
    sends := sends || sid;
  end loop;

  -- Sempre na ordem do nome, para dois envios não travarem um ao outro no catálogo.
  -- Com quantidade antes de "a gosto": sem isso, o item entraria primeiro com a quantidade antiga do catálogo.
  for x in
    select i.value as v, e.ordinality as send_no
    from jsonb_array_elements(p_sends) with ordinality e
    cross join lateral jsonb_array_elements(e.value->'items') with ordinality i
    order by lower(btrim(i.value->>'name')), ((i.value->>'quantity') is null), e.ordinality, i.ordinality
  loop
    q := (x.v->>'quantity')::numeric;
    u := nullif(btrim(x.v->>'unit'), '');
    if q <= 0 then q := null; end if;
    if q is null then u := null; end if;
    st := 'added';
    select li.item_id, li.on_list, li.checked, li.quantity, li.unit into cur
    from public.grocery_list_items li
    join public.grocery_items i on i.id = li.item_id
    where li.list_id = p_list and lower(i.name) = lower(btrim(x.v->>'name'));
    present := found and cur.on_list and not cur.checked;
    if found and not present then
      -- Já comprado: começa do zero, e os envios antigos não valem mais para ele
      delete from public.recipe_send_items where list_id = p_list and item_id = cur.item_id;
    end if;
    if present and cur.quantity is not null and q is not null then
      select * into a from public.grocery_unit_base(cur.unit);
      select * into b from public.grocery_unit_base(u);
      if a.base = b.base then
        q := round((cur.quantity * a.factor + q * b.factor) / a.factor, 3);
        u := coalesce(cur.unit, u);
        st := 'summed';
      else
        st := 'kept';
      end if;
    end if;

    if st = 'kept' then
      item := public.add_grocery_item_to_list(p_list, x.v->>'name', nullif(x.v->>'section', '')::uuid, cur.quantity, cur.unit);
      insert into public.recipe_send_items (send_id, household_id, list_id, item_id, quantity, unit, applied, was_there)
      values (sends[x.send_no], l.household_id, p_list, item.id, q, u, false, present);
    else
      item := public.add_grocery_item_to_list(p_list, x.v->>'name', nullif(x.v->>'section', '')::uuid, q, u);
      -- O que de fato mudou na lista, para o desfazer tirar exatamente isso
      select quantity, unit into after_q, after_u from public.grocery_list_items where list_id = p_list and item_id = item.id;
      if present and cur.quantity is not null then
        after_q := nullif(after_q - cur.quantity, 0);
      end if;
      insert into public.recipe_send_items (send_id, household_id, list_id, item_id, quantity, unit, applied, was_there)
      values (sends[x.send_no], l.household_id, p_list, item.id, after_q, case when after_q is null then null else after_u end, true, present);
    end if;

    -- "Somou" é só com o que já estava na lista antes deste envio, não entre as receitas dele
    if not started ? item.id::text then
      started := started || jsonb_build_object(item.id::text, present);
    end if;
    if st = 'summed' and not (started->>item.id::text)::boolean then st := 'added'; end if;
    if res->item.id::text->>'status' = 'kept' or (st = 'added' and res ? item.id::text) then
      st := res->item.id::text->>'status';
    end if;
    res := res || jsonb_build_object(item.id::text, jsonb_build_object('name', item.name, 'status', st));
  end loop;

  update public.meal_plans set listed_at = now() where id = any (meals);
  return jsonb_build_object(
    'sends', to_jsonb(sends),
    'items', (select coalesce(jsonb_agg(value order by lower(value->>'name')), '[]') from jsonb_each(res))
  );
end;
$$;

-- Tira da lista o que um envio pôs. O que já foi marcado como comprado fica.
-- Devolve [{"name","status"}]: removed (saiu), reduced (baixou), stays (continua igual) ou bought (já comprado).
create or replace function public.undo_recipe_send(p_send uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.recipe_sends;
  r record;
  cur record;
  a record;
  b record;
  others boolean;
  applied_sum numeric;
  new_q numeric;
  new_u text;
  st text;
  res jsonb := '{}'::jsonb;
begin
  select * into s from public.recipe_sends where id = p_send;
  if found then
    perform 1 from public.grocery_lists where id = s.list_id for update;
    -- Depois da trava: outra pessoa pode ter desfeito enquanto esperávamos
    select * into s from public.recipe_sends where id = p_send;
  end if;
  if not found then
    raise exception 'Este envio já foi desfeito ou os itens já saíram da lista.' using errcode = 'P0001';
  end if;

  for r in
    select x.*, i.name from public.recipe_send_items x
    join public.grocery_items i on i.id = x.item_id
    where x.send_id = p_send
    order by lower(i.name), x.id
  loop
    select on_list, checked, quantity, unit into cur
    from public.grocery_list_items where list_id = r.list_id and item_id = r.item_id for update;
    -- Relê ao apagar: a linha anterior deste mesmo envio pode ter mudado estas duas marcas
    delete from public.recipe_send_items where id = r.id returning applied, was_there into r.applied, r.was_there;
    if cur.checked or not cur.on_list then
      res := res || jsonb_build_object(r.item_id::text, jsonb_build_object('name', r.name, 'status', 'bought'));
      continue;
    end if;
    -- Quem veio depois só encontrou o item por causa deste envio
    if not r.was_there then
      update public.recipe_send_items set was_there = false
      where id = (select min(id) from public.recipe_send_items where list_id = r.list_id and item_id = r.item_id);
    end if;
    others := exists (select 1 from public.recipe_send_items where list_id = r.list_id and item_id = r.item_id);

    new_q := cur.quantity;
    new_u := cur.unit;
    if r.applied and r.quantity is not null and cur.quantity is not null then
      select * into a from public.grocery_unit_base(cur.unit);
      select * into b from public.grocery_unit_base(r.unit);
      if a.base = b.base then
        select coalesce(sum(o.quantity * g.factor), 0) into applied_sum
        from public.recipe_send_items o
        cross join lateral public.grocery_unit_base(o.unit) g
        where o.list_id = r.list_id and o.item_id = r.item_id and o.applied and o.quantity is not null and g.base = a.base;
        -- Se a pessoa baixou a quantidade à mão, não desce além do que as outras receitas pedem
        new_q := round(greatest(cur.quantity * a.factor - r.quantity * b.factor, least(cur.quantity * a.factor, applied_sum)) / a.factor, 3);
      end if;
    end if;
    if new_q <= 0 then new_q := null; end if;

    -- Sobrou só quem tinha pedido em outra unidade: a quantidade dele passa a valer
    if new_q is null and others then
      select o.unit into new_u from public.recipe_send_items o
      where o.list_id = r.list_id and o.item_id = r.item_id and not o.applied and o.quantity is not null order by o.id limit 1;
      if found then
        select * into a from public.grocery_unit_base(new_u);
        with took as (
          update public.recipe_send_items o set applied = true
          where o.list_id = r.list_id and o.item_id = r.item_id and not o.applied and o.quantity is not null
            and (select g.base from public.grocery_unit_base(o.unit) g) = a.base
          returning o.quantity, o.unit
        )
        select round(sum(t.quantity * g.factor) / a.factor, 3) into new_q from took t cross join lateral public.grocery_unit_base(t.unit) g;
      end if;
    end if;

    if new_q is null and not others and not r.was_there then
      update public.grocery_list_items set on_list = false, checked = false, checked_at = null, quantity = null, unit = null
      where list_id = r.list_id and item_id = r.item_id;
      st := 'removed';
    elsif new_q is distinct from cur.quantity then
      update public.grocery_list_items set quantity = new_q, unit = case when new_q is null then null else new_u end
      where list_id = r.list_id and item_id = r.item_id;
      st := 'reduced';
    else
      st := case when res->r.item_id::text->>'status' = 'reduced' then 'reduced' else 'stays' end;
    end if;
    res := res || jsonb_build_object(r.item_id::text, jsonb_build_object('name', r.name, 'status', st));
  end loop;

  delete from public.recipe_sends where id = p_send;
  -- A refeição volta a ficar pendente no plano da semana
  update public.meal_plans set listed_at = null where id = s.meal_plan_id;
  return (select coalesce(jsonb_agg(value order by lower(value->>'name')), '[]') from jsonb_each(res));
end;
$$;

revoke execute on function public.send_recipes_to_list(uuid, jsonb) from public, anon;
revoke execute on function public.undo_recipe_send(uuid) from public, anon;
grant execute on function public.send_recipes_to_list(uuid, jsonb) to authenticated;
grant execute on function public.undo_recipe_send(uuid) to authenticated;

-- Exportação (LGPD) com a origem dos itens da lista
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
    'recipe_sends', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.recipe_sends s where s.household_id = p_household),
    'recipe_send_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.recipe_send_items i where i.household_id = p_household),
    'exported_at', now()
  );
end;
$$;
