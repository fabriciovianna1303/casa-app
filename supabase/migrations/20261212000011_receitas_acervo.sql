-- Acervo de receitas: tipo de receita para organizar os vídeos salvos.
alter table public.recipes
  add column category text check (category is null or category in (
    'doces', 'bolos', 'paes', 'cafe', 'salgados', 'massas', 'carnes', 'aves', 'peixes',
    'saladas', 'sopas', 'acompanhamentos', 'bebidas', 'outros'
  ));

create index recipes_category_idx on public.recipes (household_id, category);
