-- Tarefas da casa com rodízio, rotinas e histórico de quem fez.
-- Só acrescenta: o app publicado continua funcionando com esta migração aplicada.

create table public.routines (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  start_time time,
  created_at timestamptz not null default now()
);
create index routines_household_idx on public.routines (household_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  room_id uuid references public.rooms (id) on delete set null,
  routine_id uuid references public.routines (id) on delete set null,
  due_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  start_time time,
  minutes int check (minutes between 1 and 600),
  -- Sem repetição: os dois nulos
  repeat_every int check (repeat_every between 1 and 60),
  repeat_unit text check (repeat_unit in ('day', 'week', 'month')),
  -- De quem é a vez; nulo = quem puder
  turn_user uuid references public.profiles (id) on delete set null,
  -- Ao concluir, a próxima vez passa para a outra pessoa
  rotates boolean not null default false,
  -- Só nas que não se repetem
  done_at timestamptz,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check ((repeat_every is null) = (repeat_unit is null))
);
create index tasks_household_idx on public.tasks (household_id, due_on);
create index tasks_room_idx on public.tasks (room_id);
create index tasks_routine_idx on public.tasks (routine_id);
create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();

create table public.task_completions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  done_by uuid references public.profiles (id) on delete set null default auth.uid(),
  done_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  -- Como a tarefa estava antes e como ficou, para desfazer
  due_on date not null,
  turn_user uuid references public.profiles (id) on delete set null,
  next_due date,
  created_at timestamptz not null default now()
);
create index task_completions_household_idx on public.task_completions (household_id, done_on);
create index task_completions_task_idx on public.task_completions (task_id, created_at desc);

alter table public.routines enable row level security;
alter table public.tasks enable row level security;
alter table public.task_completions enable row level security;

create policy routines_all on public.routines for all to authenticated
  using (public.is_member(household_id)) with check (public.is_member(household_id));
-- Cômodo, rotina e pessoa precisam ser da mesma casa
create policy tasks_all on public.tasks for all to authenticated
  using (public.is_member(household_id))
  with check (
    public.is_member(household_id)
    and (room_id is null or exists (select 1 from public.rooms r where r.id = room_id and r.household_id = tasks.household_id))
    and (routine_id is null or exists (select 1 from public.routines r where r.id = routine_id and r.household_id = tasks.household_id))
    and (turn_user is null or exists (select 1 from public.members m where m.user_id = turn_user and m.household_id = tasks.household_id))
  );
-- O histórico só muda pelas funções abaixo
create policy task_completions_select on public.task_completions for select to authenticated
  using (public.is_member(household_id));

revoke all on public.routines, public.tasks, public.task_completions from anon, authenticated;
grant select, insert, update, delete on public.routines, public.tasks to authenticated;
grant select on public.task_completions to authenticated;

-- Conclui a tarefa e já marca a próxima vez. `p_due` é a data que a pessoa via na tela:
-- se alguém da casa concluiu antes, não conta em dobro.
create or replace function public.complete_task(p_task uuid, p_due date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  uid uuid := auth.uid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  nxt date;
  turn uuid;
  n int := 0;
  cid uuid;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.is_member(t.household_id) then
    raise exception 'Tarefa não encontrada' using errcode = 'P0001';
  end if;
  if t.done_at is not null or t.due_on <> p_due then
    raise exception 'Esta tarefa já mudou. Atualizei a lista.' using errcode = 'P0001';
  end if;

  if t.repeat_unit = 'day' then
    -- Intervalo contado de quando foi feita: atrasar não encurta o próximo
    nxt := greatest(t.due_on, today) + t.repeat_every;
  elsif t.repeat_unit is not null then
    -- Semana e mês mantêm o dia combinado, pulando o que já passou
    loop
      n := n + 1;
      nxt := (t.due_on + (n * t.repeat_every) * (case t.repeat_unit when 'week' then interval '1 week' else interval '1 month' end))::date;
      exit when nxt > today;
    end loop;
  end if;

  -- Quem saiu da casa não segura a vez
  select m.user_id into turn from public.members m where m.household_id = t.household_id and m.user_id = t.turn_user;
  if t.rotates and nxt is not null then
    -- A próxima pessoa depois de quem fez, na ordem de entrada na casa
    select m.user_id into turn
    from public.members m
    where m.household_id = t.household_id
    order by (m.created_at, m.user_id) > (select x.created_at, x.user_id from public.members x where x.household_id = t.household_id and x.user_id = uid) desc,
      m.created_at, m.user_id
    limit 1;
  end if;

  insert into public.task_completions (household_id, task_id, done_by, done_on, due_on, turn_user, next_due)
  values (t.household_id, t.id, uid, today, t.due_on, t.turn_user, nxt)
  returning id into cid;

  if nxt is null then
    update public.tasks set done_at = now() where id = t.id;
  else
    update public.tasks set due_on = nxt, turn_user = turn where id = t.id;
  end if;
  return jsonb_build_object('completion', cid, 'next_due', nxt, 'turn_user', case when nxt is null then null else turn end);
end;
$$;

-- Desmarca: só a última conclusão, e só se a data não foi mudada depois
create or replace function public.undo_task_completion(p_completion uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.task_completions;
  t public.tasks;
begin
  select * into c from public.task_completions where id = p_completion;
  if not found or not public.is_member(c.household_id) then
    raise exception 'Esta tarefa já mudou. Atualizei a lista.' using errcode = 'P0001';
  end if;
  select * into t from public.tasks where id = c.task_id for update;
  -- Já com a tarefa travada: a conclusão pode ter sido desfeita por outra pessoa enquanto isso
  if not exists (select 1 from public.task_completions where id = c.id)
    or exists (select 1 from public.task_completions x where x.task_id = c.task_id and x.created_at > c.created_at)
    or (c.next_due is null and t.done_at is null)
    or (c.next_due is not null and t.due_on <> c.next_due) then
    raise exception 'A tarefa mudou depois disso e não dá para desmarcar.' using errcode = 'P0001';
  end if;
  update public.tasks set
    due_on = c.due_on,
    done_at = null,
    turn_user = (select m.user_id from public.members m where m.household_id = c.household_id and m.user_id = c.turn_user)
  where id = c.task_id;
  delete from public.task_completions where id = c.id;
end;
$$;

revoke execute on function public.complete_task(uuid, date) from public, anon;
revoke execute on function public.undo_task_completion(uuid) from public, anon;
grant execute on function public.complete_task(uuid, date) to authenticated;
grant execute on function public.undo_task_completion(uuid) to authenticated;

-- Exportação (LGPD) com as tarefas
create or replace function public.export_household(p_household uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_member(p_household) then
    raise exception 'Sem acesso a esta casa' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'household', (select to_jsonb(h) from public.households h where h.id = p_household),
    'members', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.members m where m.household_id = p_household),
    'stores', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.household_stores s where s.household_id = p_household),
    'grocery_sections', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.grocery_sections s where s.household_id = p_household),
    'grocery_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.grocery_items i where i.household_id = p_household),
    'grocery_lists', (select coalesce(jsonb_agg(to_jsonb(l)), '[]') from public.grocery_lists l where l.household_id = p_household),
    'grocery_list_items', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.grocery_list_items x where x.household_id = p_household),
    'purchases', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.purchases p where p.household_id = p_household),
    'receipts', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.receipts r where r.household_id = p_household),
    'store_products', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.store_products p where p.household_id = p_household),
    'price_snapshots', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.price_snapshots p where p.household_id = p_household),
    'alerts', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.alerts a where a.household_id = p_household),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.rooms r where r.household_id = p_household),
    'home_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.home_items i where i.household_id = p_household),
    'pets', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.pets p where p.household_id = p_household),
    'pet_events', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.pet_events e where e.household_id = p_household),
    'pet_purchases', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.pet_purchases c where c.household_id = p_household),
    'recipes', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.recipes r where r.household_id = p_household),
    'recipe_ingredients', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.recipe_ingredients i where i.household_id = p_household),
    'meal_plans', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.meal_plans m where m.household_id = p_household),
    'recipe_sends', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.recipe_sends s where s.household_id = p_household),
    'recipe_send_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from public.recipe_send_items i where i.household_id = p_household),
    'routines', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.routines r where r.household_id = p_household),
    'tasks', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.tasks t where t.household_id = p_household),
    'task_completions', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.task_completions c where c.household_id = p_household),
    'exported_at', now()
  );
end;
$$;
