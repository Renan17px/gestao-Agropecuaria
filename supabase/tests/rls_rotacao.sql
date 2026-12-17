-- Testes da rotação: isolamento entre fazendas, papéis, calibração por
-- regressão e fechamento dos planos. Roda numa transação e desfaz tudo:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_rotacao.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000d0a1', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-00000000d0b1', 'bruno@teste.dev'),
  ('00000000-0000-0000-0000-00000000d0c1', 'vaqueiro@teste.dev')
on conflict do nothing;

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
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

-- Duas fazendas, cada uma com um módulo, e um vaqueiro na fazenda A.
insert into public.farms (id, name) values
  ('00000000-0000-0000-0000-0000000f00aa', 'Fazenda A (teste)'),
  ('00000000-0000-0000-0000-0000000f00bb', 'Fazenda B (teste)');
insert into public.farm_members (farm_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000f00aa', '00000000-0000-0000-0000-00000000d0a1', 'dono'),
  ('00000000-0000-0000-0000-0000000f00aa', '00000000-0000-0000-0000-00000000d0c1', 'vaqueiro'),
  ('00000000-0000-0000-0000-0000000f00bb', '00000000-0000-0000-0000-00000000d0b1', 'dono');
insert into ids values
  ('farmA', '00000000-0000-0000-0000-0000000f00aa'),
  ('farmB', '00000000-0000-0000-0000-0000000f00bb'),
  ('ana', '00000000-0000-0000-0000-00000000d0a1'),
  ('bruno', '00000000-0000-0000-0000-00000000d0b1'),
  ('vaq', '00000000-0000-0000-0000-00000000d0c1');

-- Módulos e lotes (criados como admin para não depender da geometria nos testes).
select pg_temp.as_admin();
insert into ids select 'modA1', id from (select gen_random_uuid() id) x;
insert into ids select 'modA2', id from (select gen_random_uuid() id) x;
insert into ids select 'modB1', id from (select gen_random_uuid() id) x;
insert into ids select 'lotA', id from (select gen_random_uuid() id) x;
insert into ids select 'lotB', id from (select gen_random_uuid() id) x;

-- ---------------------------------------------------------------------------
-- Parâmetros: dono altera, vaqueiro só lê, outra fazenda não vê
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('ana'));
insert into public.rule_config (farm_id, chave, valor) values (pg_temp.id('farmA'), 'dias_descanso_min', 30);
select pg_temp.expect((select count(*) from public.rule_config) = 1, 'dono grava parâmetro');

select pg_temp.as_user(pg_temp.id('vaq'));
select pg_temp.expect((select count(*) from public.rule_config) = 1, 'vaqueiro lê parâmetro');
select pg_temp.expect_error(format($s$insert into public.rule_config (farm_id, chave, valor) values (%L, 'massa_entrada_kg_ha', 1) $s$, pg_temp.id('farmA')), 'vaqueiro não grava parâmetro');
update public.rule_config set valor = 1;
select pg_temp.expect((select valor from public.rule_config where chave = 'dias_descanso_min') = 30, 'vaqueiro não altera parâmetro');

select pg_temp.as_user(pg_temp.id('bruno'));
select pg_temp.expect((select count(*) from public.rule_config) = 0, 'outra fazenda não vê parâmetros');
select pg_temp.expect_error(format($s$insert into public.rule_config (farm_id, chave, valor) values (%L, 'x_y', 1) $s$, pg_temp.id('farmA')), 'outra fazenda não grava parâmetro');

-- ---------------------------------------------------------------------------
-- Medições e calibração
-- ---------------------------------------------------------------------------
select pg_temp.as_admin();
-- As tabelas reais de módulos têm geometria; aqui o teste usa a função de
-- gravação quando existir, senão insere direto.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'paddocks' and column_name = 'geom') then
    execute format($q$insert into public.paddocks (id, farm_id, nome, tipo_capim, geom) values
      (%L, %L, 'A1 teste', 'Mombaça', extensions.st_geomfromtext('POLYGON((-50 -10,-50 -10.01,-49.99 -10.01,-49.99 -10,-50 -10))', 4326)),
      (%L, %L, 'A2 teste', 'Mombaça', extensions.st_geomfromtext('POLYGON((-50 -10.02,-50 -10.03,-49.99 -10.03,-49.99 -10.02,-50 -10.02))', 4326)),
      (%L, %L, 'B1 teste', null,      extensions.st_geomfromtext('POLYGON((-51 -10,-51 -10.01,-50.99 -10.01,-50.99 -10,-51 -10))', 4326))$q$,
      pg_temp.id('modA1'), pg_temp.id('farmA'), pg_temp.id('modA2'), pg_temp.id('farmA'), pg_temp.id('modB1'), pg_temp.id('farmB'));
  else
    insert into public.paddocks (id, farm_id, nome, tipo_capim) values
      (pg_temp.id('modA1'), pg_temp.id('farmA'), 'A1 teste', 'Mombaça'),
      (pg_temp.id('modA2'), pg_temp.id('farmA'), 'A2 teste', 'Mombaça'),
      (pg_temp.id('modB1'), pg_temp.id('farmB'), 'B1 teste', null);
  end if;
end $$;
insert into public.lots (id, farm_id, nome, paddock_id, paddock_desde) values
  (pg_temp.id('lotA'), pg_temp.id('farmA'), 'Lote A teste', pg_temp.id('modA1'), current_date - 10),
  (pg_temp.id('lotB'), pg_temp.id('farmB'), 'Lote B teste', null, null);

select pg_temp.as_user(pg_temp.id('vaq'));
-- 4 pares sobre a reta massa = 5000 x NDVI - 500: ainda sem calibração (mínimo 5)
insert into public.forage_samples (farm_id, paddock_id, data, massa_kg_ha, ndvi, imagem_data) values
  (pg_temp.id('farmA'), pg_temp.id('modA1'), current_date - 40, 2000, 0.5, current_date - 41),
  (pg_temp.id('farmA'), pg_temp.id('modA1'), current_date - 30, 2500, 0.6, current_date - 31),
  (pg_temp.id('farmA'), pg_temp.id('modA2'), current_date - 20, 3000, 0.7, current_date - 21),
  (pg_temp.id('farmA'), pg_temp.id('modA2'), current_date - 10, 1500, 0.4, current_date - 11);
select pg_temp.expect((select tipo_capim from public.forage_samples limit 1) = 'Mombaça', 'medição copia o capim do módulo');
select pg_temp.expect((select count(*) from public.forage_calibrations) = 0, '4 pares: ainda reta genérica');

-- Medição sem NDVI não entra na reta
insert into public.forage_samples (farm_id, paddock_id, data, massa_kg_ha) values (pg_temp.id('farmA'), pg_temp.id('modA1'), current_date, 9000);
select pg_temp.expect((select count(*) from public.forage_calibrations) = 0, 'medição sem NDVI não conta');

insert into public.forage_samples (farm_id, paddock_id, data, massa_kg_ha, ndvi, imagem_data) values
  (pg_temp.id('farmA'), pg_temp.id('modA1'), current_date - 5, 3500, 0.8, current_date - 6);
select pg_temp.expect((select n_amostras from public.forage_calibrations where capim_chave = 'mombaça') = 5, '5 pares: reta calibrada');
select pg_temp.expect((select abs(inclinacao - 5000) < 0.01 and abs(intercepto + 500) < 0.01 and abs(r2 - 1) < 0.0001
                       from public.forage_calibrations where capim_chave = 'mombaça'), 'regressão acha 5000 x NDVI - 500');

select pg_temp.expect_error(format($s$insert into public.forage_calibrations (farm_id, capim_chave, inclinacao, intercepto, n_amostras) values (%L, 'x', 1, 1, 9) $s$, pg_temp.id('farmA')), 'ninguém grava calibração direto');
select pg_temp.expect_error(format($s$insert into public.forage_samples (farm_id, paddock_id, massa_kg_ha) values (%L, %L, 1000) $s$, pg_temp.id('farmA'), pg_temp.id('modB1')), 'medição não aponta para módulo de outra fazenda');

-- Vaqueiro não apaga; dono apaga e a calibração volta para a genérica
delete from public.forage_samples where massa_kg_ha = 3500;
select pg_temp.expect((select count(*) from public.forage_samples where massa_kg_ha = 3500) = 1, 'vaqueiro não apaga medição');
select pg_temp.as_user(pg_temp.id('ana'));
delete from public.forage_samples where massa_kg_ha = 3500;
select pg_temp.expect((select count(*) from public.forage_calibrations) = 0, 'apagar medição recalcula (volta à genérica)');

-- Mínimo de amostras vem de rule_config
insert into public.rule_config (farm_id, chave, valor) values (pg_temp.id('farmA'), 'min_amostras_calibracao', 4);
select pg_temp.expect((select n_amostras from public.forage_calibrations where capim_chave = 'mombaça') = 4, 'mínimo 4 em rule_config recalibra');

select pg_temp.as_user(pg_temp.id('bruno'));
select pg_temp.expect((select count(*) from public.forage_samples) = 0, 'outra fazenda não vê medições');
select pg_temp.expect((select count(*) from public.forage_calibrations) = 0, 'outra fazenda não vê calibração');

-- ---------------------------------------------------------------------------
-- Planos de rotação
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('vaq'));
select pg_temp.expect_error(format($s$insert into public.rotation_plans (farm_id, lot_id, paddock_id, entrada_prevista) values (%L, %L, %L, current_date) $s$, pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('modB1')), 'plano não aponta para módulo de outra fazenda');
insert into public.rotation_plans (farm_id, lot_id, paddock_id, entrada_prevista, saida_prevista, origem, status, regra, confianca, calibracao)
values (pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('modA2'), current_date + 2, current_date + 9, 'sugestao', 'pendente', 'maior massa acima da entrada', 'media', 'generica');
select pg_temp.expect((select decidido_em is null from public.rotation_plans), 'sugestão nasce pendente, sem decisão');
select pg_temp.expect_error(format($s$insert into public.rotation_plans (farm_id, lot_id, paddock_id, entrada_prevista) values (%L, %L, %L, current_date) $s$, pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('modA1')), 'um só plano aberto por lote');
select pg_temp.expect_error(format($s$insert into public.rotation_plans (farm_id, lot_id, paddock_id, entrada_prevista, saida_prevista) values (%L, %L, %L, current_date, current_date - 1) $s$, pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('modA2')), 'saída antes da entrada');

update public.rotation_plans set status = 'aceito';
select pg_temp.expect((select decidido_por = pg_temp.id('vaq') and decidido_em is not null from public.rotation_plans), 'aceitar registra quem decidiu');

select pg_temp.as_user(pg_temp.id('bruno'));
select pg_temp.expect((select count(*) from public.rotation_plans) = 0, 'outra fazenda não vê planos');
select pg_temp.expect_error(format($s$select public.execute_rotation_plan(%L)$s$, (select id from public.rotation_plans limit 1)), 'outra fazenda não executa plano');

select pg_temp.as_user(pg_temp.id('vaq'));
select pg_temp.expect_error(format($s$select public.execute_rotation_plan(%L, current_date + 1)$s$, (select id from public.rotation_plans limit 1)), 'não executa com data futura');
select public.execute_rotation_plan((select id from public.rotation_plans limit 1), current_date);
select pg_temp.expect((select status = 'executado' and executado_em = current_date from public.rotation_plans), 'executar marca o plano');
select pg_temp.expect((select paddock_id = pg_temp.id('modA2') from public.lots where id = pg_temp.id('lotA')), 'executar leva o lote ao módulo');
select pg_temp.expect((select count(*) from public.movements where lot_id = pg_temp.id('lotA') and tipo = 'troca_piquete') = 1, 'executar registra a movimentação');
select pg_temp.expect_error(format($s$select public.execute_rotation_plan(%L)$s$, (select id from public.rotation_plans limit 1)), 'não executa plano encerrado');

-- Mover por outra tela fecha o plano aberto: cancelado se foi para outro módulo
insert into public.rotation_plans (farm_id, lot_id, paddock_id, entrada_prevista) values (pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('modA2'), current_date);
select public.move_lot(pg_temp.id('lotA'), pg_temp.id('modA1'), current_date);
select pg_temp.expect((select status from public.rotation_plans where status not in ('executado')) = 'cancelado', 'lote movido para outro módulo cancela o plano');

insert into public.rotation_plans (farm_id, lot_id, paddock_id, entrada_prevista) values (pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('modA2'), current_date);
select public.move_lot(pg_temp.id('lotA'), pg_temp.id('modA2'), current_date);
select pg_temp.expect((select count(*) from public.rotation_plans where status = 'executado') = 2, 'lote movido para o módulo planejado executa o plano');

select pg_temp.expect_error(format($s$update public.rotation_plans set lot_id = %L$s$, pg_temp.id('lotB')), 'plano não troca de lote');

-- Vaqueiro não apaga plano; dono apaga
delete from public.rotation_plans;
select pg_temp.expect((select count(*) from public.rotation_plans) = 3, 'vaqueiro não apaga plano');
select pg_temp.as_user(pg_temp.id('ana'));
delete from public.rotation_plans;
select pg_temp.expect((select count(*) from public.rotation_plans) = 0, 'dono apaga plano');

rollback;
