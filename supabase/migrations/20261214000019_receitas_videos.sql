-- Vídeos de receita enviados pela pessoa (Instagram/TikTok não entregam o vídeo a outros apps).
-- Área temporária: o app sobe o vídeo, o servidor manda ao Gemini para transcrever e apaga logo depois.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receitas-videos', 'receitas-videos', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'])
on conflict (id) do nothing;

-- Só quem é da casa mexe nos vídeos da casa (a pasta é o id da casa, como nos anexos)
create policy receitas_videos_select on storage.objects for select to authenticated
  using (bucket_id = 'receitas-videos' and public.storage_household_ok(name));
create policy receitas_videos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receitas-videos' and public.storage_household_ok(name));
create policy receitas_videos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receitas-videos' and public.storage_household_ok(name));
