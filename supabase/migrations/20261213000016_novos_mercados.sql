-- Novos supermercados.
-- 1) Lojas VTEX cadastradas pelo próprio app ("Adicionar supermercado" nos Ajustes): o endereço do site e do carrinho
--    ficam em stores.config; quem cadastra é a função "precos" (chave de serviço), depois de testar o site.
alter table public.stores
  add column config jsonb not null default '{}'::jsonb;

-- 2) Pedido de rede que o app ainda não lê: guarda o link do site para escrever o leitor.
alter table public.store_requests
  add column url text check (url is null or (char_length(url) <= 300 and url ~ '^https://'));

-- 3) Tenda Atacado: preço do site (o mesmo para todas as lojas); a busca usa o mapa de produtos do site.
insert into public.stores (id, name, website, platform, adapter, cities, status, locations, auto_collect)
values (
  'tenda', 'Tenda Atacado', 'https://www.tendaatacado.com.br', 'stoom', 'tenda',
  array['Todo o site (preço único)'], 'active',
  '[{"id": "site", "city": "", "label": "Preço do site"}]'::jsonb, false
)
on conflict (id) do nothing;
