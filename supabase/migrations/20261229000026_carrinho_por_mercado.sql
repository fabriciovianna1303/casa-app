-- Um carrinho por mercado: cada lista tem um mercado base e cada item pode ir para outro.
-- Só acrescenta colunas; nulo quer dizer "segue o mercado base" e nada muda para quem não escolher.
alter table public.grocery_lists
  add column if not exists base_store_id text references public.stores (id) on delete set null;
alter table public.grocery_list_items
  add column if not exists store_id text references public.stores (id) on delete set null;

-- Item que sai da lista perde a escolha: quando voltar, começa de novo no mercado base
create or replace function public.reset_list_item_store()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.on_list and not new.on_list then
    new.store_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.reset_list_item_store() from public, anon, authenticated;

create trigger grocery_list_items_reset_store before update on public.grocery_list_items
  for each row execute function public.reset_list_item_store();
