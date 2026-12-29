-- Mercado em quatro páginas. Só acrescenta colunas; as regras de acesso das tabelas continuam as mesmas.

-- Peso da embalagem que a casa compra (separado da quantidade) e se a marca é de confiança
alter table public.grocery_items
  add column if not exists pack_qty numeric check (pack_qty is null or pack_qty > 0),
  add column if not exists pack_unit text check (pack_unit is null or pack_unit in ('g', 'ml', 'un')),
  add column if not exists brand_trusted boolean not null default true;

-- "Serve para nós": a casa aceitou este similar neste mercado
alter table public.store_products
  add column if not exists accepted boolean not null default false;

-- Data da compra
alter table public.grocery_lists
  add column if not exists shop_on date;

-- Nota usada como referência de preço: vale a marcada por último
alter table public.receipts
  add column if not exists reference_at timestamptz;
