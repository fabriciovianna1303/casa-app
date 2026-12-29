-- Vídeo da receita (link do player ou do arquivo no site de origem; o app não copia o vídeo) e nota da casa.
-- Só acrescenta colunas opcionais: a versão anterior do app continua funcionando.
alter table public.recipes
  add column if not exists video_url text,
  add column if not exists rating numeric(2, 1);

alter table public.recipes
  add constraint recipes_video_url_https check (video_url is null or (video_url ~ '^https://' and length(video_url) <= 600)),
  -- Nula = ainda sem nota; 0 é uma nota. De meia em meia estrela.
  add constraint recipes_rating_half_stars check (rating is null or (rating between 0 and 5 and rating * 2 = trunc(rating * 2)));

comment on column public.recipes.rating is 'Nota da casa, de 0 a 5 em passos de 0,5. Nula = sem avaliação.';
