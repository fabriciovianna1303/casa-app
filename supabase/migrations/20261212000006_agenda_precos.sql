-- Coleta automática de preços 2x por dia (9h e 17h em São Paulo), chamando a Edge Function "precos".
-- A URL do projeto e o segredo ficam no Vault (fora do código):
--   select vault.create_secret('https://<ref>.supabase.co', 'precos_project_url');
--   select vault.create_secret('<segredo>', 'precos_cron_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.call_price_collect()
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
    raise notice 'Coleta de preços sem configuração no Vault';
    return null;
  end if;
  return net.http_post(
    url := v_url || '/functions/v1/precos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{"action":"collect"}'::jsonb,
    timeout_milliseconds := 150000
  );
end;
$$;
revoke execute on function private.call_price_collect() from public, anon, authenticated;

-- 12:00 e 20:00 UTC = 9h e 17h em São Paulo
select cron.schedule('coleta-precos', '0 12,20 * * *', 'select private.call_price_collect()');
