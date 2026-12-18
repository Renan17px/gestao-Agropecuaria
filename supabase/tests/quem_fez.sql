-- Teste do trigger registrar_autoria (20261218200000_quem_fez.sql) num banco VAZIO com tabelas de mentira.
-- Não roda no banco de produção. Como rodar (Postgres 16 local):
--   createdb qf && psql -d qf -f supabase/tests/quem_fez_stub.sql   (prepara as tabelas)
--   psql -d qf -f supabase/migrations/20261218200000_quem_fez.sql
--   psql -d qf -f supabase/tests/quem_fez.sql                       (13 'ok')
\set ON_ERROR_STOP 1
begin;
create function pg_temp.as_user(p uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', coalesce(p::text,''), true); perform set_config('role', 'authenticated', true); end $$;
create function pg_temp.expect(c boolean, l text) returns void language plpgsql as $$ begin if not coalesce(c,false) then raise exception 'FALHOU: %', l; end if; raise notice 'ok  %', l; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into animals (id, x) values (1, 0);
-- A tenta lançar em nome de B
insert into weighings (x, ref, created_by) values (10, 1, '00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select created_by from weighings where ref=1) = '00000000-0000-0000-0000-0000000000a1', 'insert grava quem está logado, não o enviado');
select pg_temp.expect((select editado_por from weighings where ref=1) is null, 'novo registro sem editado_por');
-- update sem mudança real
update weighings set x = 10 where ref = 1;
select pg_temp.expect((select editado_por from weighings where ref=1) is null, 'update sem mudança não conta como edição');
-- B edita
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
update weighings set x = 20, created_by = '00000000-0000-0000-0000-0000000000b1' where ref = 1;
select pg_temp.expect((select created_by from weighings where ref=1) = '00000000-0000-0000-0000-0000000000a1', 'created_by não muda no update');
select pg_temp.expect((select editado_por from weighings where ref=1) = '00000000-0000-0000-0000-0000000000b1', 'editado_por = B');
select pg_temp.expect((select editado_em from weighings where ref=1) is not null, 'editado_em preenchido');
select pg_temp.expect((select editado_por from animals where id=1) is null, 'cascata de trigger não marca edição no animal');
select pg_temp.expect((select x from animals where id=1) = 20, 'cascata rodou');
-- B tenta forjar editado_por
update weighings set x = 21, editado_por = '00000000-0000-0000-0000-0000000000c1' where ref = 1;
select pg_temp.expect((select editado_por from weighings where ref=1) = '00000000-0000-0000-0000-0000000000b1', 'editado_por não pode ser forjado');
-- transferência mantém autor original
select transfer_animals(null, '00000000-0000-0000-0000-0000000000c1', null, null);
select pg_temp.expect((select created_by from weighings where x=99) = '00000000-0000-0000-0000-0000000000c1', 'transferência mantém autor original');
-- depois da transferência, a regra volta a valer na mesma transação
insert into weighings (x, created_by) values (77, '00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select created_by from weighings where x=77) = '00000000-0000-0000-0000-0000000000b1', 'fora da transferência volta a gravar quem está logado');
-- service role (sem usuário) mantém valor enviado
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into weighings (x, created_by) values (55, '00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select created_by from weighings where x=55) = '00000000-0000-0000-0000-0000000000a1', 'sem usuário (Edge Function) mantém o autor enviado');
update weighings set x = 56 where x = 55;
select pg_temp.expect((select editado_por from weighings where x=56) is null, 'edição sem usuário não marca editado_por');
rollback;
