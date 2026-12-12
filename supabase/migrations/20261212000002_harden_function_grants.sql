-- Funções: só quem precisa pode executar (Postgres dá EXECUTE a PUBLIC por padrão)
alter function public.touch_updated_at() set search_path = '';

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.create_household(text, text, text) from public, anon;
revoke execute on function public.accept_invite(text) from public, anon;
revoke execute on function public.delete_my_account() from public, anon;
revoke execute on function public.add_grocery_item(uuid, text, uuid, numeric, text) from public, anon;
revoke execute on function public.export_household(uuid) from public, anon;
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.is_owner(uuid) from public, anon;
revoke execute on function public.shares_household(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_owner(uuid) to authenticated;
grant execute on function public.shares_household(uuid) to authenticated;
