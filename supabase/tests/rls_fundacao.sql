-- Testes de RLS da fundação. Rode num banco descartável (ou dentro de uma
-- transação com rollback) depois das migrações:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_fundacao.sql
-- Tudo roda dentro de uma transação e é desfeito no final.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'bruno@teste.dev'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@teste.dev'),
  ('00000000-0000-0000-0000-00000000000d', 'davi@teste.dev');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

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
  if not p_cond then raise exception 'FALHOU: %', p_label; end if;
  raise notice 'ok  %', p_label;
end $$;

-- Ana cria a Fazenda A; Bruno cria a Fazenda B.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into ids values ('A', public.create_farm('Fazenda A', 'Maringá', 'pr'));
select pg_temp.expect((select role from public.farm_members where farm_id = (select v from ids where k='A') and user_id = auth.uid()) = 'dono', 'quem cria vira dono');
select pg_temp.expect((select state from public.farms where id = (select v from ids where k='A')) = 'PR', 'UF normalizada');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into ids values ('B', public.create_farm('Fazenda B'));

-- Isolamento entre fazendas
select pg_temp.expect((select count(*) from public.farms) = 1, 'Bruno só vê a própria fazenda');
select pg_temp.expect((select count(*) from public.farm_members where farm_id = (select v from ids where k='A')) = 0, 'Bruno não vê membros da Fazenda A');
update public.farms set name = 'hack' where id = (select v from ids where k='A');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select name from public.farms where id = (select v from ids where k='A')) = 'Fazenda A', 'Bruno não altera Fazenda A');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$insert into public.farm_members (farm_id, user_id, role) values ((select v from ids where k='A'), auth.uid(), 'dono')$$, 'Bruno se colocar na Fazenda A');
select pg_temp.expect_error($$insert into public.farms (name) values ('direto')$$, 'insert direto em farms');
select pg_temp.expect_error($$select public.add_farm_member_by_email((select v from ids where k='A'), 'bruno@teste.dev', 'dono')$$, 'Bruno usar RPC na Fazenda A');

-- Ana adiciona Carla como gerente e Davi como vaqueiro
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.add_farm_member_by_email((select v from ids where k='A'), 'CARLA@teste.dev', 'gerente');
select public.add_farm_member_by_email((select v from ids where k='A'), 'davi@teste.dev', 'vaqueiro');
select pg_temp.expect((select count(*) from public.farm_members where farm_id = (select v from ids where k='A')) = 3, 'Fazenda A tem 3 membros');

-- Vaqueiro: lê, mas não altera membros nem a fazenda
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect((select count(*) from public.farm_members) = 3, 'vaqueiro vê a lista de membros');
select pg_temp.expect((select count(*) from public.profiles) = 3, 'vaqueiro vê perfis só de quem divide fazenda');
update public.farm_members set role = 'gerente' where user_id = auth.uid();
select pg_temp.expect((select role from public.farm_members where user_id = auth.uid()) = 'vaqueiro', 'vaqueiro não se promove');
delete from public.farm_members where user_id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.expect((select count(*) from public.farm_members) = 3, 'vaqueiro não remove ninguém');
update public.farms set name = 'x';
select pg_temp.expect((select name from public.farms) = 'Fazenda A', 'vaqueiro não altera fazenda');
select pg_temp.expect_error($$select public.add_farm_member_by_email((select v from ids where k='A'), 'bruno@teste.dev', 'vaqueiro')$$, 'vaqueiro adicionar membro');

-- Gerente: mexe em vaqueiro, não em dono
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
update public.farm_members set role = 'gerente' where user_id = '00000000-0000-0000-0000-00000000000d';
select pg_temp.expect((select role from public.farm_members where user_id = '00000000-0000-0000-0000-00000000000d') = 'gerente', 'gerente promove vaqueiro a gerente');
select pg_temp.expect_error($$update public.farm_members set role = 'dono' where user_id = '00000000-0000-0000-0000-00000000000d'$$, 'gerente promover a dono');
update public.farm_members set role = 'vaqueiro' where user_id = '00000000-0000-0000-0000-00000000000a';
delete from public.farm_members where user_id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.expect((select role from public.farm_members where user_id = '00000000-0000-0000-0000-00000000000a') = 'dono', 'gerente não rebaixa nem remove dono');
select pg_temp.expect_error($$select public.add_farm_member_by_email((select v from ids where k='A'), 'bruno@teste.dev', 'dono')$$, 'gerente adicionar dono');
select pg_temp.expect_error($$update public.farm_members set farm_id = (select v from ids where k='B') where user_id = '00000000-0000-0000-0000-00000000000d'$$, 'mover vínculo para outra fazenda');
update public.farms set name = 'Fazenda A editada';
select pg_temp.expect((select name from public.farms) = 'Fazenda A editada', 'gerente edita a fazenda');
delete from public.farms;
select pg_temp.expect((select count(*) from public.farms) = 1, 'gerente não apaga fazenda');

-- Dono: não pode remover o último dono; pode apagar a fazenda
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$delete from public.farm_members where user_id = auth.uid()$$, 'remover o último dono');
select pg_temp.expect_error($$update public.farm_members set role = 'gerente' where user_id = auth.uid()$$, 'rebaixar o último dono');
delete from public.farms where id = (select v from ids where k='A');
select pg_temp.expect((select count(*) from public.farms) = 0, 'dono apaga a fazenda (membros em cascata)');

-- Anônimo não lê nada
reset role;
select set_config('role', 'anon', true);
select pg_temp.expect_error($$select * from public.farms$$, 'anon ler farms');
select pg_temp.expect_error($$select public.create_farm('x')$$, 'anon criar fazenda');

rollback;
