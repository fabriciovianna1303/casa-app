-- Pão de Açúcar: busca pela API do próprio site; preço da loja padrão do site (461) enquanto não há escolha por endereço.
insert into public.stores (id, name, website, platform, adapter, cities, status, locations, auto_collect)
values (
  'paodeacucar', 'Pão de Açúcar', 'https://www.paodeacucar.com', 'gpa', 'paodeacucar',
  array['Todo o site (preço da loja padrão)'], 'active',
  '[{"id": "461", "city": "", "label": "Preço do site (loja padrão)"}]'::jsonb, false
)
on conflict (id) do nothing;
