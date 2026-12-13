-- Itens do mercado: "tipo" do produto (ex.: parboilizado, integral, lavanda), usado para a busca nas lojas
-- achar exatamente o que a casa compra. A marca continua em preferred_brand. Coluna opcional.
alter table public.grocery_items
  add column variety text check (variety is null or char_length(variety) between 1 and 40);
