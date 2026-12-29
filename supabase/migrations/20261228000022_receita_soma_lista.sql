-- Ingredientes de receita somam com o que já está na lista (500 g + 300 g = 800 g), em vez de substituir.
-- Só acrescenta funções: add_grocery_item_to_list continua igual para quem digita a quantidade à mão.

-- Medida e fator para somar: g/kg/mg em gramas, ml/L em mililitros, un/dz em unidades; o resto só soma com ele mesmo
create or replace function public.grocery_unit_base(p_unit text, out base text, out factor numeric)
language sql
immutable
set search_path = ''
as $$
  select
    case u when 'kg' then 'g' when 'mg' then 'g' when 'l' then 'ml' when 'dz' then 'un' when '' then 'un' else u end,
    case u when 'kg' then 1000 when 'mg' then 0.001 when 'l' then 1000 when 'dz' then 12 else 1 end::numeric
  from (select lower(btrim(coalesce(p_unit, ''))) as u) x;
$$;

-- p_items: [{"name","section","quantity","unit"}]. Tudo ou nada, numa transação.
-- Devolve, em ordem alfabética, [{"name","status"}]: added (entrou), summed (somou) ou kept (já estava em outra unidade; não mexe na quantidade).
create or replace function public.add_recipe_items_to_list(p_list uuid, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  l public.grocery_lists;
  x jsonb;
  cur record;
  a record;
  b record;
  q numeric;
  u text;
  st text;
  item public.grocery_items;
  res jsonb := '[]'::jsonb;
begin
  -- A trava na lista faz dois celulares enviando ao mesmo tempo somarem um depois do outro
  select * into l from public.grocery_lists where id = p_list for update;
  if not found then
    raise exception 'Lista não encontrada' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'Itens inválidos' using errcode = '22023';
  end if;
  -- Sempre na mesma ordem: dois envios para listas diferentes mexem no mesmo catálogo e não podem travar um ao outro
  for x in select value from jsonb_array_elements(p_items) order by lower(btrim(value->>'name')) loop
    q := (x->>'quantity')::numeric;
    u := nullif(btrim(x->>'unit'), '');
    if q <= 0 then q := null; end if;
    if q is null then u := null; end if;
    st := 'added';
    select li.quantity, li.unit into cur
    from public.grocery_list_items li
    join public.grocery_items i on i.id = li.item_id
    where li.list_id = p_list and lower(i.name) = lower(btrim(x->>'name')) and li.on_list and not li.checked;
    -- Item já comprado (marcado) ou fora da lista começa do zero
    if found and cur.quantity is not null and q is not null then
      select * into a from public.grocery_unit_base(cur.unit);
      select * into b from public.grocery_unit_base(u);
      if a.base = b.base then
        q := round((cur.quantity * a.factor + q * b.factor) / a.factor, 3);
        u := coalesce(cur.unit, u);
        st := 'summed';
      else
        q := cur.quantity;
        u := cur.unit;
        st := 'kept';
      end if;
    end if;
    item := public.add_grocery_item_to_list(p_list, x->>'name', nullif(x->>'section', '')::uuid, q, u);
    res := res || jsonb_build_object('name', item.name, 'status', st);
  end loop;
  return res;
end;
$$;

revoke execute on function public.grocery_unit_base(text) from public, anon;
revoke execute on function public.add_recipe_items_to_list(uuid, jsonb) from public, anon;
grant execute on function public.grocery_unit_base(text) to authenticated;
grant execute on function public.add_recipe_items_to_list(uuid, jsonb) to authenticated;
