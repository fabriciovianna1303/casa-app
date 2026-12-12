-- Preço automático: o app escolhe sozinho, em cada loja, o produto do item com o menor preço por kg/L
-- (respeitando marca preferida, similares aceitas e o tamanho pedido na lista) e mostra marca e tamanho.
-- Vale para todos os itens (novos e antigos); a pessoa pode desligar por item. Onde já há produto vinculado à mão, ele é mantido.

alter table public.grocery_items
  add column auto_price boolean not null default true,
  add column price_query text check (price_query is null or char_length(price_query) between 2 and 80),
  add column auto_checked_at timestamptz;

-- Produto escolhido pelo app (troca sozinho quando aparece um mais barato); os vinculados à mão ficam com false
alter table public.store_products add column auto boolean not null default false;
create index store_products_auto_idx on public.store_products (item_id, store_id) where auto;
