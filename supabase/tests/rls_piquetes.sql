-- Testes de piquetes (RLS, validação da geometria e área). Rode depois das
-- migrações, num banco descartável:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_piquetes.sql
-- Tudo roda dentro de uma transação e é desfeito no final.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@teste.dev'),
  ('00000000-0000-0000-0000-0000000000c1', 'carla@teste.dev');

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
  if not coalesce(p_cond, false) then raise exception 'FALHOU: %', p_label; end if;
  raise notice 'ok  %', p_label;
end $$;

-- Quadrado de ~149 m x 149 m (~2,2 ha) perto de Rio Verde (GO).
create or replace function pg_temp.quadrado(dx float8 default 0, lado_lon float8 default 0.0014, lado_lat float8 default 0.00135) returns jsonb language sql as $$
  select jsonb_build_object('type', 'Polygon', 'coordinates', jsonb_build_array(jsonb_build_array(
    jsonb_build_array(-50.9 + dx, -17.8),
    jsonb_build_array(-50.9 + dx + lado_lon, -17.8),
    jsonb_build_array(-50.9 + dx + lado_lon, -17.8 + lado_lat),
    jsonb_build_array(-50.9 + dx, -17.8 + lado_lat),
    jsonb_build_array(-50.9 + dx, -17.8))));
$$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into ids values ('A', public.create_farm('Fazenda A'));
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into ids values ('B', public.create_farm('Fazenda B'));

-- Ana coloca Carla como vaqueira na Fazenda A
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.add_farm_member_by_email((select v from ids where k='A'), 'carla@teste.dev', 'vaqueiro');

-- Criação e área calculada pelo banco
insert into ids values ('P1', public.save_paddock((select v from ids where k='A'), ' Piquete 1 ', pg_temp.quadrado(), 'Brachiaria brizantha'));
select pg_temp.expect((select area_ha from public.paddocks where id = (select v from ids where k='P1')) between 2.0 and 2.4, 'área calculada (~2,2 ha)');
select pg_temp.expect((select nome from public.paddocks where id = (select v from ids where k='P1')) = 'Piquete 1', 'nome sem espaços nas pontas');
select pg_temp.expect((select geometria->>'type' from public.paddocks_geo where id = (select v from ids where k='P1')) = 'Polygon', 'visão devolve GeoJSON');

-- Área enviada pelo cliente é ignorada
update public.paddocks set area_ha = 999 where id = (select v from ids where k='P1');
select pg_temp.expect((select area_ha from public.paddocks where id = (select v from ids where k='P1')) < 3, 'área não é editável à mão');

-- Validações
select pg_temp.expect_error($$select public.save_paddock((select v from ids where k='A'), 'Pequeno', pg_temp.quadrado(0.01, 0.0005, 0.0005))$$, 'área menor que 1 ha');
select pg_temp.expect_error($$select public.save_paddock((select v from ids where k='A'), 'Gravata',
  '{"type":"Polygon","coordinates":[[[-50.9,-17.8],[-50.89,-17.79],[-50.89,-17.8],[-50.9,-17.79],[-50.9,-17.8]]]}'::jsonb)$$, 'polígono com autointerseção');
select pg_temp.expect_error($$select public.save_paddock((select v from ids where k='A'), 'Ponto', '{"type":"Point","coordinates":[-50.9,-17.8]}'::jsonb)$$, 'geometria que não é polígono');
select pg_temp.expect_error($$select public.save_paddock((select v from ids where k='A'), 'piquete 1', pg_temp.quadrado(0.02))$$, 'nome repetido na fazenda');
select pg_temp.expect_error($$select public.save_paddock((select v from ids where k='A'), 'Lixo', '{"foo":1}'::jsonb)$$, 'GeoJSON inválido');

-- MultiPolygon de uma parte vira Polygon
insert into ids values ('P2', public.save_paddock((select v from ids where k='A'), 'Multi',
  jsonb_build_object('type','MultiPolygon','coordinates', jsonb_build_array(pg_temp.quadrado(0.03)->'coordinates'))));
select pg_temp.expect((select geometria->>'type' from public.paddocks_geo where id = (select v from ids where k='P2')) = 'Polygon', 'MultiPolygon de uma parte aceito');

-- Edição pela função
select public.save_paddock((select v from ids where k='A'), 'Piquete 1', pg_temp.quadrado(0, 0.0028, 0.00135), 'Mombaça', 'em_reforma', (select v from ids where k='P1'));
select pg_temp.expect((select area_ha from public.paddocks where id = (select v from ids where k='P1')) > 4, 'área recalculada ao editar');
select pg_temp.expect_error($$update public.paddocks set status = 'ocupado' where id = (select v from ids where k='P1')$$, 'status fora da lista');

-- Isolamento entre fazendas
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) from public.paddocks) = 0, 'Bruno não vê piquetes da Fazenda A');
select pg_temp.expect((select count(*) from public.paddocks_geo) = 0, 'Bruno não vê a visão da Fazenda A');
select pg_temp.expect_error($$select public.save_paddock((select v from ids where k='A'), 'Invasor', pg_temp.quadrado(0.05))$$, 'Bruno criar piquete na Fazenda A');
select pg_temp.expect_error($$select public.save_paddock((select v from ids where k='A'), 'X', pg_temp.quadrado(), null, 'ativo', (select v from ids where k='P1'))$$, 'Bruno editar piquete da Fazenda A');
update public.paddocks set nome = 'hack' where id = (select v from ids where k='P1');
delete from public.paddocks where id = (select v from ids where k='P1');
insert into ids values ('PB', public.save_paddock((select v from ids where k='B'), 'Do Bruno', pg_temp.quadrado(0.1)));
select pg_temp.expect_error($$update public.paddocks set farm_id = (select v from ids where k='A') where id = (select v from ids where k='PB')$$, 'mover piquete para outra fazenda');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select nome from public.paddocks where id = (select v from ids where k='P1')) = 'Piquete 1', 'Bruno não alterou nem apagou o piquete da Ana');

-- Vaqueiro edita, mas não apaga
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.paddocks) = 2, 'vaqueira vê os piquetes da fazenda');
update public.paddocks set tipo_capim = 'Tifton 85' where id = (select v from ids where k='P2');
select pg_temp.expect((select tipo_capim from public.paddocks where id = (select v from ids where k='P2')) = 'Tifton 85', 'vaqueira edita piquete');
delete from public.paddocks where id = (select v from ids where k='P2');
select pg_temp.expect((select count(*) from public.paddocks) = 2, 'vaqueira não apaga piquete');

-- Dono apaga só os de exemplo
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.save_paddock((select v from ids where k='A'), 'Exemplo 1', pg_temp.quadrado(0.04), null, 'ativo', null, true);
delete from public.paddocks where farm_id = (select v from ids where k='A') and is_exemplo;
select pg_temp.expect((select count(*) from public.paddocks) = 2, 'apagar exemplos mantém os piquetes reais');

-- anon não lê nada
reset role;
set local role anon;
select pg_temp.expect_error($$select count(*) from public.paddocks$$, 'anon lendo paddocks');
select pg_temp.expect_error($$select count(*) from public.paddocks_geo$$, 'anon lendo a visão');

reset role;
rollback;
