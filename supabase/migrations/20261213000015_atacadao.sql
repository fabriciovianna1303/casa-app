-- Atacadão (VTEX): preços pela região do CEP da casa; a "unidade" guardada em household_stores.location é o CEP.
-- Sem coleta automática 2x/dia (preço atualiza quando alguém da casa abre o item ou na escolha automática).
insert into public.stores (id, name, website, platform, adapter, cities, status, locations, auto_collect)
values ('atacadao', 'Atacadão', 'https://www.atacadao.com.br', 'vtex', 'atacadao', array['Todo o Brasil (pelo CEP)'], 'active', '[]'::jsonb, false)
on conflict (id) do nothing;
