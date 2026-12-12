-- Compras mais precisas e itens da casa lidos pelo link.
-- purchases: marca e tamanho da embalagem (ex.: Camil, 5 kg). Com o tamanho, os alertas comparam por kg/L.
alter table public.purchases
  add column brand text check (brand is null or char_length(brand) <= 80),
  add column pack_qty numeric check (pack_qty is null or pack_qty > 0),
  add column pack_unit text check (pack_unit is null or pack_unit in ('g', 'ml', 'un'));

-- home_items: loja e quando o preço foi lido no link (a data em que o item entrou já é created_at)
alter table public.home_items
  add column store_name text check (store_name is null or char_length(store_name) <= 80),
  add column price_read_at timestamptz;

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
    select distinct on (p.item_id) p.item_id, p.id as purchase_id, p.price_paid, p.purchased_at, p.pack_qty, p.pack_unit
    from public.purchases p
    where p.item_id is not null and p.price_paid > 0
    order by p.item_id, p.purchased_at desc, p.created_at desc
  ),
  cand as (
    select sp.id as sp_id, sp.household_id, sp.item_id, gi.name as item_name, st.name as store_name,
           sp.last_price, pd.price_paid, pd.purchased_at, pd.purchase_id,
           -- Com o tamanho da embalagem dos dois lados (mesma medida), compara por kg/L/unidade; senão, preço da embalagem
           case when same_pack then round(((sp.last_price / sp.pack_qty - pd.price_paid / pd.pack_qty) / (pd.price_paid / pd.pack_qty)) * 100, 1)
                else round(((sp.last_price - pd.price_paid) / pd.price_paid) * 100, 1) end as pct,
           h.alert_threshold
    from public.store_products sp
    join public.grocery_items gi on gi.id = sp.item_id and gi.monitored
    join public.stores st on st.id = sp.store_id
    join public.households h on h.id = sp.household_id
    join paid pd on pd.item_id = sp.item_id
    cross join lateral (select (sp.pack_qty > 0 and pd.pack_qty > 0 and sp.pack_unit = pd.pack_unit) as same_pack) sz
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
