-- Fase 6: alertas de preço (variação a partir de 5% sobre o preço pago) e lembretes do Salem,
-- com push no celular (Web Push). Sem sugestão de compra: os alertas só relatam fatos.

-- ---------- Configuração ----------
alter table public.households
  add column alert_threshold numeric(4, 1) not null default 5 check (alert_threshold between 1 and 50);

-- Preferências de cada pessoa em cada casa
create table public.alert_prefs (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  household_id uuid not null references public.households (id) on delete cascade,
  price boolean not null default true,
  pet boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, household_id)
);
alter table public.alert_prefs enable row level security;
create policy alert_prefs_select on public.alert_prefs for select to authenticated
  using (user_id = (select auth.uid()));
create policy alert_prefs_insert on public.alert_prefs for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(household_id));
create policy alert_prefs_update on public.alert_prefs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_member(household_id));
create trigger alert_prefs_touch before update on public.alert_prefs
  for each row execute function public.touch_updated_at();

-- Aparelhos que recebem push (um por navegador/app instalado)
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  -- https na prática; a função só envia para serviços de push conhecidos (http só no teste local)
  endpoint text not null unique check (endpoint ~ '^https?://' and char_length(endpoint) < 1000),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,30}$'),
  device text check (char_length(device) <= 120),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count int not null default 0
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy push_select on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_insert on public.push_subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy push_delete on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Cadastra o aparelho da pessoa logada. Se o mesmo navegador já estava com outra conta, passa para esta.
create or replace function public.register_push(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta' using errcode = '42501';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id <> auth.uid();
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 120))
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, fail_count = 0
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.register_push(text, text, text, text) from public, anon;
grant execute on function public.register_push(text, text, text, text) to authenticated;

-- Registro dos alertas da casa (aparece na tela Alertas e evita repetir o mesmo aviso)
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('price_down', 'price_up', 'pet_due', 'pet_overdue')),
  title text not null,
  body text not null,
  url text not null default '/alertas' check (url ~ '^/'),
  item_id uuid references public.grocery_items (id) on delete set null,
  store_product_id uuid references public.store_products (id) on delete set null,
  pet_event_id uuid references public.pet_events (id) on delete set null,
  price numeric(10, 2),
  ref_price numeric(10, 2),
  pct numeric(6, 1),
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  pushed_at timestamptz,
  unique (household_id, dedupe_key)
);
create index alerts_feed_idx on public.alerts (household_id, created_at desc);
create index alerts_pending_idx on public.alerts (created_at) where pushed_at is null;
alter table public.alerts enable row level security;
create policy alerts_select on public.alerts for select to authenticated using (public.is_member(household_id));
create policy alerts_delete on public.alerts for delete to authenticated using (public.is_member(household_id));
alter publication supabase_realtime add table public.alerts;

-- Dono da casa ajusta o limite de variação
create or replace function public.set_alert_threshold(p_household uuid, p_threshold numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner(p_household) then
    raise exception 'Só quem criou a casa muda o limite dos alertas' using errcode = '42501';
  end if;
  update public.households set alert_threshold = p_threshold where id = p_household;
end;
$$;
revoke execute on function public.set_alert_threshold(uuid, numeric) from public, anon;
grant execute on function public.set_alert_threshold(uuid, numeric) to authenticated;

-- ---------- Geração dos alertas ----------
-- Preço: produto monitorado e disponível, comparado com a última compra do item.
-- Um aviso por preço novo (se o preço mudar e continuar fora do limite, avisa de novo).
-- Salem: no dia do lembrete e de novo se passar da data, uma vez cada.
create or replace function public.generate_alerts()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  n_price int := 0;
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
    -- Atrasos muito antigos não viram aviso novo
    where r.next_date >= v_today - 30
    on conflict (household_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into n_pet from ins;

  return n_price + n_pet;
end;
$$;
revoke execute on function public.generate_alerts() from public, anon, authenticated;
grant execute on function public.generate_alerts() to service_role;

-- Para quem mandar cada alerta pendente: membros com o tipo ligado e aparelho cadastrado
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
    and case when a.kind like 'price%' then coalesce(ap.price, true) else coalesce(ap.pet, true) end
  order by a.created_at
  limit 500;
$$;
revoke execute on function public.pending_pushes() from public, anon, authenticated;
grant execute on function public.pending_pushes() to service_role;

-- Manutenção dos aparelhos e da fila (só a Edge Function, com a chave de serviço)
create or replace function public.drop_push_subscription(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where id = p_id;
$$;
create or replace function public.push_failed(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.push_subscriptions set fail_count = fail_count + 1 where id = p_id;
  delete from public.push_subscriptions where id = p_id and fail_count >= 10;
$$;
create or replace function public.mark_alerts_pushed()
returns void language sql security definer set search_path = '' as $$
  update public.alerts set pushed_at = now() where pushed_at is null;
$$;
revoke execute on function public.drop_push_subscription(uuid) from public, anon, authenticated;
revoke execute on function public.push_failed(uuid) from public, anon, authenticated;
revoke execute on function public.mark_alerts_pushed() from public, anon, authenticated;
grant execute on function public.drop_push_subscription(uuid) to service_role;
grant execute on function public.push_failed(uuid) to service_role;
grant execute on function public.mark_alerts_pushed() to service_role;

-- ---------- Chaves do Web Push (VAPID), guardadas no Vault ----------
-- A Edge Function gera o par na primeira vez; a chave privada nunca sai do servidor.
create or replace function public.vapid_public_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public_key';
$$;
revoke execute on function public.vapid_public_key() from public, anon;
grant execute on function public.vapid_public_key() to authenticated, service_role;

create or replace function public.vapid_keys()
returns table (public_key text, private_jwk text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public_key'),
    (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_jwk');
$$;
revoke execute on function public.vapid_keys() from public, anon, authenticated;
grant execute on function public.vapid_keys() to service_role;

create or replace function public.save_vapid_keys(p_public text, p_private_jwk text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Só grava se ainda não existir (duas chamadas ao mesmo tempo não trocam a chave)
  perform pg_advisory_xact_lock(hashtext('vapid_keys'));
  if exists (select 1 from vault.secrets where name = 'vapid_public_key') then
    return false;
  end if;
  perform vault.create_secret(p_private_jwk, 'vapid_private_jwk', 'Chave privada do Web Push');
  perform vault.create_secret(p_public, 'vapid_public_key', 'Chave pública do Web Push');
  return true;
end;
$$;
revoke execute on function public.save_vapid_keys(text, text) from public, anon, authenticated;
grant execute on function public.save_vapid_keys(text, text) to service_role;

-- ---------- Agenda ----------
create or replace function private.call_alerts_dispatch()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'precos_project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'precos_cron_secret';
  if v_url is null or v_secret is null then
    raise notice 'Alertas sem configuração no Vault';
    return null;
  end if;
  return net.http_post(
    url := v_url || '/functions/v1/alertas',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{"action":"dispatch"}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke execute on function private.call_alerts_dispatch() from public, anon, authenticated;

-- A cada 30 min, das 8h às 20h30 em São Paulo (11h–23h30 UTC): sem push de madrugada
select cron.schedule('alertas', '*/30 11-23 * * *', 'select private.call_alerts_dispatch()');

-- Limpeza: alertas com mais de 120 dias
select cron.schedule('alertas-limpeza', '15 6 * * *', $$delete from public.alerts where created_at < now() - interval '120 days'$$);
