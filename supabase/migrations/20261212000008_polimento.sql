-- Fase 7: cupom fiscal (NFC-e), gastos, alertas lidos e alerta por setor.

-- ---------- Cupons importados pelo QR Code ----------
create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  access_key text check (access_key ~ '^[0-9]{44}$'),
  store_id text references public.stores (id) on delete set null,
  store_name text check (char_length(store_name) <= 120),
  cnpj text check (cnpj ~ '^[0-9]{14}$'),
  issued_at date not null,
  total numeric(10, 2) check (total >= 0),
  url text check (url ~ '^https://'),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (household_id, access_key)
);
create index receipts_household_idx on public.receipts (household_id, issued_at desc);
alter table public.receipts enable row level security;
create policy receipts_select on public.receipts for select to authenticated using (public.is_member(household_id));
create policy receipts_insert on public.receipts for insert to authenticated with check (public.is_member(household_id));
create policy receipts_delete on public.receipts for delete to authenticated using (public.is_member(household_id));

alter table public.purchases add column receipt_id uuid references public.receipts (id) on delete cascade;
create index purchases_receipt_idx on public.purchases (receipt_id);
-- O cupom precisa ser da mesma casa da compra
create or replace function public.check_purchase_receipt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.receipt_id is not null and not exists (
    select 1 from public.receipts r where r.id = new.receipt_id and r.household_id = new.household_id
  ) then
    raise exception 'Cupom de outra casa' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger purchases_receipt_check before insert or update of receipt_id on public.purchases
  for each row execute function public.check_purchase_receipt();

-- ---------- Alertas lidos (por pessoa) ----------
create table public.alert_reads (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  household_id uuid not null references public.households (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, household_id)
);
alter table public.alert_reads enable row level security;
create policy alert_reads_select on public.alert_reads for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.mark_alerts_read(p_household uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
begin
  if not public.is_member(p_household) then
    raise exception 'Sem acesso a esta casa' using errcode = '42501';
  end if;
  insert into public.alert_reads (user_id, household_id, read_at)
  values (auth.uid(), p_household, v_now)
  on conflict (user_id, household_id) do update set read_at = excluded.read_at;
  return v_now;
end;
$$;
revoke execute on function public.mark_alerts_read(uuid) from public, anon;
grant execute on function public.mark_alerts_read(uuid) to authenticated;

-- ---------- Alerta por setor (cesta) ----------
alter table public.alerts drop constraint alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check
  check (kind in ('price_down', 'price_up', 'basket_down', 'basket_up', 'pet_due', 'pet_overdue'));
alter table public.alerts add column section_id uuid references public.grocery_sections (id) on delete set null;

create or replace function public.generate_alerts()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  n_price int := 0;
  n_basket int := 0;
  n_pet int := 0;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  with paid as (
    select distinct on (p.item_id) p.item_id, p.id as purchase_id, p.price_paid, p.purchased_at
    from public.purchases p
    where p.item_id is not null and p.price_paid > 0
    order by p.item_id, p.purchased_at desc, p.created_at desc
  ),
  cand as (
    select sp.id as sp_id, sp.household_id, sp.item_id, gi.name as item_name, st.name as store_name,
           sp.last_price, pd.price_paid, pd.purchased_at, pd.purchase_id,
           round(((sp.last_price - pd.price_paid) / pd.price_paid) * 100, 1) as pct, h.alert_threshold
    from public.store_products sp
    join public.grocery_items gi on gi.id = sp.item_id and gi.monitored
    join public.stores st on st.id = sp.store_id
    join public.households h on h.id = sp.household_id
    join paid pd on pd.item_id = sp.item_id
    where sp.last_price is not null and coalesce(sp.last_available, true)
      and sp.last_checked_at > now() - interval '2 days'
  ),
  ins as (
    insert into public.alerts (household_id, kind, title, body, url, item_id, store_product_id, price, ref_price, pct, dedupe_key)
    select c.household_id,
           case when c.pct < 0 then 'price_down' else 'price_up' end,
           c.item_name || ': ' || case when c.pct < 0 then 'caiu ' else 'subiu ' end || replace(regexp_replace(abs(c.pct)::text, '\.0$', ''), '.', ',') || '%',
           'R$ ' || replace(to_char(c.last_price, 'FM999990.00'), '.', ',') || ' no ' || c.store_name
             || '. Vocês pagaram R$ ' || replace(to_char(c.price_paid, 'FM999990.00'), '.', ',')
             || ' em ' || to_char(c.purchased_at, 'DD/MM') || '.',
           '/mercado/precos',
           c.item_id, c.sp_id, c.last_price, c.price_paid, c.pct,
           'price:' || c.sp_id || ':' || c.purchase_id || ':' || c.last_price
    from cand c
    where abs(c.pct) >= c.alert_threshold
    on conflict (household_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into n_price from ins;

  -- Cesta do setor: soma do menor preço atual de cada item contra o último preço pago (2 itens ou mais)
  with paid as (
    select distinct on (p.item_id) p.item_id, p.id as purchase_id, p.price_paid
    from public.purchases p
    where p.item_id is not null and p.price_paid > 0
    order by p.item_id, p.purchased_at desc, p.created_at desc
  ),
  best as (
    select sp.household_id, sp.item_id, min(sp.last_price) as price
    from public.store_products sp
    where sp.last_price is not null and coalesce(sp.last_available, true)
      and sp.last_checked_at > now() - interval '2 days'
    group by sp.household_id, sp.item_id
  ),
  basket as (
    select gi.household_id, gs.id as section_id, gs.name as section_name, h.alert_threshold,
           count(*) as n, sum(b.price) as now_total, sum(pd.price_paid) as paid_total,
           md5(string_agg(gi.id || ':' || b.price || ':' || pd.purchase_id, ',' order by gi.id)) as sig
    from public.grocery_items gi
    join public.grocery_sections gs on gs.id = gi.section_id
    join public.households h on h.id = gi.household_id
    join best b on b.item_id = gi.id
    join paid pd on pd.item_id = gi.id
    where gi.monitored
    group by gi.household_id, gs.id, gs.name, h.alert_threshold
    having count(*) >= 2
  ),
  calc as (
    select *, round(((now_total - paid_total) / paid_total) * 100, 1) as pct from basket where paid_total > 0
  ),
  ins as (
    insert into public.alerts (household_id, kind, title, body, url, section_id, price, ref_price, pct, dedupe_key)
    select c.household_id,
           case when c.pct < 0 then 'basket_down' else 'basket_up' end,
           c.section_name || ': cesta ' || case when c.pct < 0 then 'caiu ' else 'subiu ' end
             || replace(regexp_replace(abs(c.pct)::text, '\.0$', ''), '.', ',') || '%',
           c.n || ' itens custam R$ ' || replace(to_char(c.now_total, 'FM999990.00'), '.', ',')
             || ' hoje (menor preço entre as lojas). Vocês pagaram R$ '
             || replace(to_char(c.paid_total, 'FM999990.00'), '.', ',') || '.',
           '/mercado/precos',
           c.section_id, c.now_total, c.paid_total, c.pct,
           'basket:' || c.section_id || ':' || c.sig
    from calc c
    where abs(c.pct) >= c.alert_threshold
    on conflict (household_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into n_basket from ins;

  with r as (
    select pr.*, (pr.next_date - v_today) as days_left
    from public.pet_reminders pr
    where pr.remind_on <= v_today
  ),
  ins as (
    insert into public.alerts (household_id, kind, title, body, url, pet_event_id, dedupe_key)
    select r.household_id,
           case when r.overdue then 'pet_overdue' else 'pet_due' end,
           r.pet_name || ': ' || coalesce(nullif(r.title, ''), case r.kind
             when 'vacina' then 'vacina' when 'vermifugo' then 'vermífugo' when 'antipulgas' then 'antipulgas'
             when 'exame' then 'exame' when 'consulta' then 'consulta' else 'lembrete' end),
           case
             when r.overdue then 'Estava previsto para ' || to_char(r.next_date, 'DD/MM') || '.'
             when r.days_left = 0 then 'É hoje.'
             when r.days_left = 1 then 'É amanhã, ' || to_char(r.next_date, 'DD/MM') || '.'
             else 'Em ' || r.days_left || ' dias, ' || to_char(r.next_date, 'DD/MM') || '.'
           end,
           '/salem',
           r.event_id,
           'pet:' || r.event_id || ':' || r.next_date || ':' || case when r.overdue then 'overdue' else 'due' end
    from r
    where r.next_date >= v_today - 30
    on conflict (household_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into n_pet from ins;

  return n_price + n_basket + n_pet;
end;
$$;
revoke execute on function public.generate_alerts() from public, anon, authenticated;
grant execute on function public.generate_alerts() to service_role;

-- Cesta usa a mesma preferência de "preços"
create or replace function public.pending_pushes()
returns table (alert_id uuid, title text, body text, url text, subscription_id uuid, endpoint text, p256dh text, auth text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.body, a.url, s.id, s.endpoint, s.p256dh, s.auth
  from public.alerts a
  join public.members m on m.household_id = a.household_id
  join public.push_subscriptions s on s.user_id = m.user_id
  left join public.alert_prefs ap on ap.user_id = m.user_id and ap.household_id = a.household_id
  where a.pushed_at is null
    and a.created_at > now() - interval '1 day'
    and case when a.kind like 'pet%' then coalesce(ap.pet, true) else coalesce(ap.price, true) end
  order by a.created_at
  limit 500;
$$;
revoke execute on function public.pending_pushes() from public, anon, authenticated;
grant execute on function public.pending_pushes() to service_role;

-- ---------- Exportação (LGPD) com cupons e alertas ----------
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
