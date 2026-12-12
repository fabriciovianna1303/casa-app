-- Itens da casa: marca separada do modelo (ex.: Brastemp / Geladeira Frost Free Inox 385L).
-- Coluna opcional; os itens antigos ficam com a marca vazia. A exportação (LGPD) já leva a linha inteira.
alter table public.home_items
  add column brand text check (brand is null or char_length(brand) between 1 and 40);
