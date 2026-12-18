-- Permissões por área (migração 20261218060000_permissoes_por_area).
-- Roda numa transação e desfaz tudo no final:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_permissoes.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono-perm@teste.dev'),
  ('00000000-0000-0000-0000-0000000000b1', 'gerente-perm@teste.dev'),
  ('00000000-0000-0000-0000-0000000000c1', 'vaqueiro-perm@teste.dev'),
  ('00000000-0000-0000-0000-0000000000c2', 'vaqueiro2-perm@teste.dev');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function pg_temp.id(p text) returns uuid language sql as $$ select v from ids where k = p $$;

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

-- Dono cria a fazenda e chama a equipe -------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into ids values ('A', public.create_farm('Fazenda Permissões'));
select public.add_farm_member_by_email(pg_temp.id('A'), 'gerente-perm@teste.dev', 'gerente');
-- vaqueiro 1: mexe no rebanho, só vê o manejo, não vê o resto
select public.add_farm_member_by_email(pg_temp.id('A'), 'vaqueiro-perm@teste.dev', 'vaqueiro',
  '{"rebanho":"editar","manejo":"ver","pastos":"nenhum","nutricao":"nenhum","confinamento":"nenhum","estoque":"nenhum","tarefas":"ver","financeiro":"nenhum","parceiros":"nenhum","relatorios":"nenhum"}');
-- vaqueiro 2: sem permissões escolhidas = padrão de hoje
select public.add_farm_member_by_email(pg_temp.id('A'), 'vaqueiro2-perm@teste.dev', 'vaqueiro');

select pg_temp.expect_error($$select public.add_farm_member_by_email(pg_temp.id('A'), 'x@y.z', 'vaqueiro', '{"inventada":"ver"}')$$, 'área inventada');
select pg_temp.expect_error($$update public.farm_members set permissoes = '{"rebanho":"tudo"}' where user_id = '00000000-0000-0000-0000-0000000000c1'$$, 'nível inventado');

insert into public.lots (farm_id, nome) values (pg_temp.id('A'), 'Lote 1');
insert into ids select 'L1', id from public.lots where farm_id = pg_temp.id('A');
insert into public.animals (farm_id, brinco, sexo, categoria, lot_id) values (pg_temp.id('A'), 'P01', 'M', 'boi', pg_temp.id('L1'));
insert into public.health_events (farm_id, lot_id, tipo, produto, n_animais) values (pg_temp.id('A'), pg_temp.id('L1'), 'vacina', 'Aftosa', 1);
insert into public.transactions (farm_id, tipo, categoria, descricao, valor) values (pg_temp.id('A'), 'despesa', 'outros', 'Conta de luz', 100);
insert into public.stock_items (farm_id, nome, unidade) values (pg_temp.id('A'), 'Sal mineral', 'kg');
insert into public.tasks (farm_id, titulo) values (pg_temp.id('A'), 'Consertar cerca');

-- Vaqueiro 1 ---------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.animals) = 1, 'vaqueiro 1 vê animais');
insert into public.animals (farm_id, brinco, sexo, categoria) values (pg_temp.id('A'), 'P02', 'F', 'vaca');
select pg_temp.expect((select count(*) from public.animals) = 2, 'vaqueiro 1 cadastra animal (rebanho = editar)');
select pg_temp.expect((select count(*) from public.health_events) = 1, 'vaqueiro 1 vê o manejo');
select pg_temp.expect_error($$insert into public.health_events (farm_id, lot_id, tipo, produto, n_animais) values (pg_temp.id('A'), pg_temp.id('L1'), 'vacina', 'Raiva', 1)$$, 'vaqueiro 1 lança manejo (só ver)');
with u as (update public.health_events set produto = 'Mudado' returning 1)
select pg_temp.expect((select count(*) from u) = 0, 'vaqueiro 1 não altera histórico do manejo');
select pg_temp.expect((select count(*) from public.transactions) = 0, 'vaqueiro 1 não vê financeiro');
-- Itens de estoque aparecem para quem vê o manejo (escolher a vacina), mas não dá para mexer.
select pg_temp.expect((select count(*) from public.stock_items) = 1, 'vaqueiro 1 vê o nome dos itens (manejo = ver)');
with u as (update public.stock_items set nome = 'Mudado' returning 1)
select pg_temp.expect((select count(*) from u) = 0, 'vaqueiro 1 não mexe no estoque');
select pg_temp.expect((select count(*) from public.tasks) = 1, 'vaqueiro 1 vê tarefas');
select pg_temp.expect_error($$insert into public.tasks (farm_id, titulo) values (pg_temp.id('A'), 'Nova')$$, 'vaqueiro 1 cria tarefa (só ver)');
with d as (delete from public.animals where brinco = 'P02' returning 1)
select pg_temp.expect((select count(*) from d) = 0, 'vaqueiro não apaga animal');
with u as (update public.farm_members set permissoes = '{"financeiro":"editar"}' where user_id = '00000000-0000-0000-0000-0000000000c1' returning 1)
select pg_temp.expect((select count(*) from u) = 0, 'vaqueiro não mexe nas próprias permissões');

-- Vaqueiro 2 (padrão) ------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect((select count(*) from public.health_events) = 1, 'vaqueiro padrão vê manejo');
insert into public.health_events (farm_id, lot_id, tipo, produto, n_animais) values (pg_temp.id('A'), pg_temp.id('L1'), 'vermifugo', 'Ivermectina', 1);
select pg_temp.expect((select count(*) from public.stock_items) = 1, 'vaqueiro padrão vê estoque');
select pg_temp.expect((select count(*) from public.transactions) = 0, 'vaqueiro padrão continua sem financeiro');

-- Gerente ------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) from public.transactions) = 1, 'gerente vê financeiro');
update public.farm_members set permissoes = '{"financeiro":"ver"}' where user_id = '00000000-0000-0000-0000-0000000000c2' and farm_id = pg_temp.id('A');
select pg_temp.expect_error($$update public.farm_members set permissoes = '{"financeiro":"editar"}' where user_id = '00000000-0000-0000-0000-0000000000b1'$$, 'gerente mexe nas próprias permissões');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.expect((select count(*) from public.transactions) = 1, 'vaqueiro 2 agora vê o financeiro');
select pg_temp.expect_error($$insert into public.transactions (farm_id, tipo, categoria, descricao, valor) values (pg_temp.id('A'), 'despesa', 'outros', 'X', 1)$$, 'vaqueiro 2 lança no financeiro (só ver)');

-- Dono limita o gerente ----------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
update public.farm_members set permissoes = '{"financeiro":"nenhum","notas_fiscais":"nenhum"}' where user_id = '00000000-0000-0000-0000-0000000000b1' and farm_id = pg_temp.id('A');
update public.farm_members set permissoes = '{"financeiro":"nenhum"}' where user_id = '00000000-0000-0000-0000-0000000000a1' and farm_id = pg_temp.id('A');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) from public.transactions) = 0, 'gerente sem financeiro não vê');
select pg_temp.expect((select count(*) from public.animals) = 2, 'gerente segue vendo o rebanho');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select count(*) from public.transactions) = 1, 'dono nunca perde acesso');

reset role;
rollback;
