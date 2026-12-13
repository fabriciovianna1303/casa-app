-- Itens da Casa com link: o preço é conferido uma vez por dia na página da loja (função "precos", ação home_collect).
-- previous_price guarda o preço anterior quando muda (a tela mostra "baixou de…"); price_error, o motivo quando não leu.
alter table public.home_items
  add column price_checked_at timestamptz,
  add column previous_price numeric(10, 2) check (previous_price is null or previous_price >= 0),
  add column price_error text check (price_error is null or char_length(price_error) <= 200);

create index home_items_price_check_idx on public.home_items (price_checked_at nulls first)
  where status = 'a_comprar' and store_url is not null;

-- Novo tipo de alerta: item da casa que baixou de preço (vai junto com as preferências de alerta de preço)
alter table public.alerts drop constraint alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check
  check (kind in ('price_down', 'price_up', 'basket_down', 'basket_up', 'pet_due', 'pet_overdue', 'home_price_down'));

create or replace function private.call_home_collect()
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
    raise notice 'Conferência da Casa sem configuração no Vault';
    return null;
  end if;
  return net.http_post(
    url := v_url || '/functions/v1/precos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{"action":"home_collect"}'::jsonb,
    timeout_milliseconds := 150000
  );
end;
$$;
revoke execute on function private.call_home_collect() from public, anon, authenticated;

-- 13:00 UTC = 10h em São Paulo (antes do envio de alertas das 10h30)
select cron.schedule('casa-precos', '0 13 * * *', 'select private.call_home_collect()');
