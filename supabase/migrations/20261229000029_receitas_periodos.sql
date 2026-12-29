-- Quando servir a receita. Uma receita pode estar em mais de um período; vazio = ainda sem período.
-- A exportação da casa usa to_jsonb da linha inteira, então a coluna nova já sai nela.
alter table public.recipes
  add column periods text[] not null default '{}'
    check (periods <@ array['cafe', 'almoco', 'lanche', 'jantar', 'especial']::text[] and cardinality(periods) <= 5);
