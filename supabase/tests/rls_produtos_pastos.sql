-- Produtos para Pastos (migração 20261219020000_produtos_para_pastos).
-- Roda numa transação e desfaz tudo no final:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_produtos_pastos.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono-pasto@teste.dev'),
  ('00000000-0000-0000-0000-0000000000b1', 'outro-pasto@teste.dev'),
  ('00000000-0000-0000-0000-0000000000c1', 'vaqueiro-pasto@teste.dev'),
  ('00000000-0000-0000-0000-0000000000c2', 'vaqueiro2-pasto@teste.dev');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function pg_temp.id(p text) returns uuid language sql as $$ select v from ids where k = p $$;

create or replace function pg_temp.saldo(p text) returns numeric language sql as $$
  select saldo from public.stock_balance where item_id = pg_temp.id(p) $$;

create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'ok  (bloqueado) %: %', p_label, sqlerrm;
    return;
  end;
  raise exception 'FALHOU: % deveria ter sido bloqueado', p_label;
end $$;

create or replace function pg_temp.expect(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHOU: %', p_label; end if;
  raise notice 'ok  %', p_label;
end $$;

-- Dono: fazenda, equipe, Pastos e produtos ---------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into ids values ('A', public.create_farm('Fazenda Pastos'));
insert into ids values ('B', public.create_farm('Fazenda Vizinha'));
-- vaqueiro 1: só Pastos (sem Estoque) consegue lançar o uso
select public.add_farm_member_by_email(pg_temp.id('A'), 'vaqueiro-pasto@teste.dev', 'vaqueiro',
  '{"rebanho":"nenhum","manejo":"nenhum","pastos":"editar","nutricao":"nenhum","confinamento":"nenhum","estoque":"nenhum","tarefas":"nenhum","financeiro":"nenhum","parceiros":"nenhum","relatorios":"nenhum"}');
-- vaqueiro 2: não vê Pastos nem Estoque
select public.add_farm_member_by_email(pg_temp.id('A'), 'vaqueiro2-pasto@teste.dev', 'vaqueiro',
  '{"rebanho":"editar","manejo":"editar","pastos":"nenhum","nutricao":"nenhum","confinamento":"nenhum","estoque":"nenhum","tarefas":"nenhum","financeiro":"nenhum","parceiros":"nenhum","relatorios":"nenhum"}');

with p as (
  insert into public.paddocks (farm_id, nome, geom) values
    (pg_temp.id('A'), 'Pasto 1', extensions.st_geomfromtext('POLYGON((-52 -23, -51.996 -23, -51.996 -23.003, -52 -23.003, -52 -23))', 4326)),
    (pg_temp.id('A'), 'Pasto 2', extensions.st_geomfromtext('POLYGON((-51.99 -23, -51.987 -23, -51.987 -23.003, -51.99 -23.003, -51.99 -23))', 4326))
  returning id, nome)
insert into ids select case nome when 'Pasto 1' then 'P1' else 'P2' end, id from p;

with i as (insert into public.stock_items (farm_id, nome, categoria, destino, unidade) values
  (pg_temp.id('A'), 'Ureia', 'adubo', 'pastos', 'kg') returning id) insert into ids select 'UREIA', id from i;
with i as (insert into public.stock_items (farm_id, nome, categoria, unidade) values
  (pg_temp.id('A'), 'Sal mineral', 'nutricao', 'kg') returning id) insert into ids select 'SAL', id from i;
select pg_temp.expect((select destino from public.stock_items where id = pg_temp.id('SAL')) = 'animais', 'item sem destino fica "para animais"');
select pg_temp.expect_error($$insert into public.stock_items (farm_id, nome, destino) values (pg_temp.id('A'), 'X', 'lua')$$, 'destino inventado');

insert into public.stock_moves (farm_id, item_id, tipo, quantidade, valor_total) values
  (pg_temp.id('A'), pg_temp.id('UREIA'), 'entrada', 100, 500),
  (pg_temp.id('A'), pg_temp.id('SAL'), 'entrada', 50, 100);

-- Uso no Pasto baixa o estoque ---------------------------------------------
with a as (insert into public.paddock_applications (farm_id, paddock_id, item_id, quantidade, area_ha, tipo)
  values (pg_temp.id('A'), pg_temp.id('P1'), pg_temp.id('UREIA'), 40, 10, 'adubacao') returning id)
insert into ids select 'U1', id from a;
select pg_temp.expect(pg_temp.saldo('UREIA') = 60, 'uso de 40 kg deixa 60 kg');
select pg_temp.expect((select pasto_nome || '/' || produto from public.paddock_applications where id = pg_temp.id('U1')) = 'Pasto 1/Ureia', 'guarda nome do Pasto e do produto');
select pg_temp.expect((select count(*) from public.stock_moves where paddock_application_id = pg_temp.id('U1') and tipo = 'saida' and quantidade = 40) = 1, 'saída no estoque ligada ao uso');

select pg_temp.expect_error($$insert into public.paddock_applications (farm_id, paddock_id, item_id, quantidade) values (pg_temp.id('A'), pg_temp.id('P2'), pg_temp.id('SAL'), 1)$$, 'produto para animais no Pasto');
select pg_temp.expect_error($$insert into public.paddock_applications (farm_id, paddock_id, item_id, quantidade) values (pg_temp.id('A'), pg_temp.id('P2'), pg_temp.id('UREIA'), 61)$$, 'uso maior que o saldo (negativo)');
select pg_temp.expect_error($$insert into public.paddock_applications (farm_id, item_id, quantidade) values (pg_temp.id('A'), pg_temp.id('UREIA'), 1)$$, 'uso sem Pasto');
select pg_temp.expect_error($$insert into public.paddock_applications (farm_id, paddock_id, item_id, quantidade) values (pg_temp.id('A'), pg_temp.id('P2'), pg_temp.id('UREIA'), 0)$$, 'quantidade zero');
select pg_temp.expect(pg_temp.saldo('UREIA') = 60, 'tentativas barradas não mexem no saldo');

-- Editar refaz a baixa
update public.paddock_applications set quantidade = 100 where id = pg_temp.id('U1');
select pg_temp.expect(pg_temp.saldo('UREIA') = 0, 'editar para 100 kg usa tudo (zero pode)');
select pg_temp.expect_error($$update public.paddock_applications set quantidade = 100.5 where id = pg_temp.id('U1')$$, 'editar passando do saldo');
update public.paddock_applications set quantidade = 30, paddock_id = pg_temp.id('P2') where id = pg_temp.id('U1');
select pg_temp.expect(pg_temp.saldo('UREIA') = 70, 'editar para 30 kg devolve 70');
select pg_temp.expect((select pasto_nome from public.paddock_applications where id = pg_temp.id('U1')) = 'Pasto 2', 'trocar de Pasto atualiza o nome');
select pg_temp.expect((select count(*) from public.stock_moves where paddock_application_id = pg_temp.id('U1')) = 1, 'uma só saída por uso');
select pg_temp.expect_error($$delete from public.stock_items where id = pg_temp.id('UREIA')$$, 'apagar produto já usado no Pasto');

-- Vaqueiro só de Pastos ----------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.paddock_applications) = 1, 'vaqueiro de Pastos vê os usos');
select pg_temp.expect((select count(*) from public.stock_items) = 2, 'vaqueiro de Pastos lê os produtos');
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('UREIA')) = 70, 'vaqueiro de Pastos vê o saldo certo');
insert into public.paddock_applications (farm_id, paddock_id, item_id, quantidade) values (pg_temp.id('A'), pg_temp.id('P1'), pg_temp.id('UREIA'), 5);
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('UREIA')) = 65, 'vaqueiro de Pastos lança uso e baixa o estoque');
select pg_temp.expect_error($$insert into public.stock_moves (farm_id, item_id, tipo, quantidade) values (pg_temp.id('A'), pg_temp.id('UREIA'), 'entrada', 1)$$, 'vaqueiro de Pastos não lança entrada no estoque');
with d as (delete from public.paddock_applications returning 1)
select pg_temp.expect((select count(*) from d) = 0, 'vaqueiro não apaga uso');

-- Vaqueiro sem Pastos nem Estoque, e outra pessoa de fora -----------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect((select count(*) from public.paddock_applications) = 0, 'sem Pastos/Estoque não vê os usos');
select pg_temp.expect_error($$insert into public.paddock_applications (farm_id, paddock_id, item_id, quantidade) values (pg_temp.id('A'), pg_temp.id('P1'), pg_temp.id('UREIA'), 1)$$, 'sem Pastos/Estoque não lança uso');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) from public.paddock_applications) = 0, 'outra pessoa não vê os usos');

-- Dono: apagar Pasto mantém o uso; apagar uso devolve ao estoque -----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
delete from public.paddocks where id = pg_temp.id('P2');
select pg_temp.expect((select paddock_id is null and pasto_nome = 'Pasto 2' from public.paddock_applications where id = pg_temp.id('U1')), 'apagar Pasto guarda o uso com o nome');
select pg_temp.expect(pg_temp.saldo('UREIA') = 65, 'apagar Pasto não devolve produto');
update public.paddock_applications set observacao = 'ok' where id = pg_temp.id('U1');
select pg_temp.expect(pg_temp.saldo('UREIA') = 65, 'editar uso de Pasto apagado mantém a baixa');
delete from public.paddock_applications where id = pg_temp.id('U1');
select pg_temp.expect(pg_temp.saldo('UREIA') = 95, 'apagar uso devolve ao estoque');

-- Levar para outra fazenda mantém "para Pastos"
select public.transfer_stock(pg_temp.id('UREIA'), pg_temp.id('B'), 10);
select pg_temp.expect((select destino from public.stock_items where farm_id = pg_temp.id('B') and nome = 'Ureia') = 'pastos', 'transferência mantém "para Pastos"');

reset role;
rollback;
