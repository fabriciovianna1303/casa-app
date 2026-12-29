-- Comparação justa: código de barras do produto ligado e o que muda no produto achado hoje em relação ao comprado.
-- Na lista, as diferenças são calculadas na hora a partir do nome, da marca, do tamanho e do código (nunca ficam velhas);
-- no cupom, a base é fixa (o que foi comprado), então ficam guardadas com a cotação.
alter table public.store_products
  add column ean text check (ean is null or ean ~ '^[0-9]{8,14}$');

alter table public.purchase_quotes
  add column ean text check (ean is null or ean ~ '^[0-9]{8,14}$'),
  -- null: cotação antiga, sem classificação; vazio: idêntico; com textos: similar e os motivos
  add column differences text[] check (differences is null or cardinality(differences) <= 6);
