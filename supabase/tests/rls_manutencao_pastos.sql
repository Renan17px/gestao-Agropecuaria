-- Manutenção de Pastos (migração 20261219030000_manutencao_pastos).
-- Roda numa transação e desfaz tudo no final:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_manutencao_pastos.sql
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

-- Planejar e registrar ------------------------------------------------------
with m as (
  insert into public.paddock_maintenances (farm_id, paddock_id, tipo, data_prevista, repetir_meses, responsavel)
  values (pg_temp.id('A'), pg_temp.id('P1'), 'rocada', '2026-12-01', 6, '  Zé  ') returning id)
insert into ids select 'M1', id from m;
select pg_temp.expect((select pasto_nome = 'Pasto 1' and responsavel = 'Zé' and status = 'a_fazer' and created_by is not null
  from public.paddock_maintenances where id = pg_temp.id('M1')), 'planejada guarda o nome do Pasto e quem fez');
select pg_temp.expect_error($$insert into public.paddock_maintenances (farm_id, tipo) values (pg_temp.id('A'), 'cerca')$$, 'sem Pasto');
select pg_temp.expect_error($$insert into public.paddock_maintenances (farm_id, paddock_id, tipo) values (pg_temp.id('B'), pg_temp.id('P1'), 'cerca')$$, 'Pasto de outra fazenda');
select pg_temp.expect_error($$insert into public.paddock_maintenances (farm_id, paddock_id, tipo) values (pg_temp.id('A'), pg_temp.id('P1'), 'xx')$$, 'tipo inválido');

-- Marcar como feita: agenda a próxima uma vez só
update public.paddock_maintenances set status = 'feita', data_feita = '2026-12-10', custo = 800 where id = pg_temp.id('M1');
select pg_temp.expect((select count(*) = 1 and min(data_prevista) = '2027-06-10' from public.paddock_maintenances where origem_id = pg_temp.id('M1') and status = 'a_fazer'), 'repetição agenda a próxima em 6 meses');
update public.paddock_maintenances set status = 'a_fazer' where id = pg_temp.id('M1');
select pg_temp.expect((select data_feita is null from public.paddock_maintenances where id = pg_temp.id('M1')), 'voltar para a fazer limpa a data feita');
update public.paddock_maintenances set status = 'feita' where id = pg_temp.id('M1');
select pg_temp.expect((select count(*) = 1 from public.paddock_maintenances where origem_id = pg_temp.id('M1')), 'marcar de novo não duplica a próxima');
select pg_temp.expect((select data_feita = current_date from public.paddock_maintenances where id = pg_temp.id('M1')), 'feita sem data vira hoje');

-- Registrada já feita, sem repetir
insert into public.paddock_maintenances (farm_id, paddock_id, tipo, status, data_feita) values (pg_temp.id('A'), pg_temp.id('P2'), 'cerca', 'feita', '2026-11-20');
select pg_temp.expect((select count(*) = 3 from public.paddock_maintenances where farm_id = pg_temp.id('A')), 'três registros na fazenda');

-- Vaqueiro só de Pastos: vê, lança, edita; não apaga ------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) = 3 from public.paddock_maintenances), 'vaqueiro de Pastos vê');
insert into public.paddock_maintenances (farm_id, paddock_id, tipo, data_prevista) values (pg_temp.id('A'), pg_temp.id('P2'), 'agua', '2027-01-05');
update public.paddock_maintenances set custo = 50 where tipo = 'agua';
select pg_temp.expect((select editado_por = '00000000-0000-0000-0000-0000000000c1' from public.paddock_maintenances where tipo = 'agua'), 'edição registra quem editou');
delete from public.paddock_maintenances where tipo = 'agua';
select pg_temp.expect((select count(*) = 4 from public.paddock_maintenances), 'vaqueiro não apaga');

-- Vaqueiro sem Pastos: não vê nem lança
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect((select count(*) = 0 from public.paddock_maintenances), 'sem Pastos não vê');
select pg_temp.expect_error($$insert into public.paddock_maintenances (farm_id, paddock_id, tipo) values (pg_temp.id('A'), pg_temp.id('P2'), 'cerca')$$, 'sem Pastos não lança');

-- Outra pessoa (fora da fazenda)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) = 0 from public.paddock_maintenances), 'quem é de fora não vê');

-- Dono apaga; apagar o Pasto mantém o histórico
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
delete from public.paddock_maintenances where tipo = 'agua';
select pg_temp.expect((select count(*) = 3 from public.paddock_maintenances), 'dono apaga');
delete from public.paddocks where id = pg_temp.id('P2');
select pg_temp.expect((select paddock_id is null and pasto_nome = 'Pasto 2' from public.paddock_maintenances where tipo = 'cerca'), 'apagar o Pasto mantém o histórico com o nome');

reset role;
rollback;
