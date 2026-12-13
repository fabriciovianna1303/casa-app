-- Comparativo: como o preço de hoje foi comparado com o pago.
-- same: mesmo produto e tamanho; converted: outro tamanho da mesma marca (ou pacote → kg); per_kg: preço do kg da loja;
-- estimated: vendido por unidade, kg estimado pelo peso médio. note: explicação curta para a tela.
alter table public.purchase_quotes
  add column basis text check (basis is null or basis in ('same', 'converted', 'per_kg', 'estimated')),
  add column note text check (note is null or char_length(note) <= 120);

