-- Testes do confinamento: isolamento entre fazendas, papéis, parâmetros,
-- trato por baia, tarefas geradas e estoque. Roda numa transação e desfaz tudo:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_confinamento.sql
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

select pg_temp.as_admin();
insert into ids select k, gen_random_uuid() from unnest(array['lotA', 'lotA2', 'lotB', 'milho', 'dieta', 'baiaA', 'baiaB']) k;
insert into public.lots (id, farm_id, nome) values
  (pg_temp.id('lotA'),  pg_temp.id('farmA'), 'Lote A teste'),
  (pg_temp.id('lotA2'), pg_temp.id('farmA'), 'Lote A2 teste'),
  (pg_temp.id('lotB'),  pg_temp.id('farmB'), 'Lote B teste');
insert into public.stock_items (id, farm_id, nome, categoria, unidade) values
  (pg_temp.id('milho'), pg_temp.id('farmA'), 'Milho teste', 'nutricao', 'kg');
insert into public.stock_moves (farm_id, item_id, tipo, quantidade, valor_total) values
  (pg_temp.id('farmA'), pg_temp.id('milho'), 'entrada', 1000, 1000);
insert into public.diets (id, farm_id, nome, tipo) values (pg_temp.id('dieta'), pg_temp.id('farmA'), 'Terminação teste', 'dieta_total');
insert into public.diet_items (farm_id, diet_id, item_id, proporcao_pct) values (pg_temp.id('farmA'), pg_temp.id('dieta'), pg_temp.id('milho'), 100);

-- ---------------------------------------------------------------------------
-- Parâmetros: dono grava, vaqueiro só lê, validação em português
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('ana'));
insert into public.feedlot_settings (farm_id) values (pg_temp.id('farmA'));
select pg_temp.expect((select tratos_pct from public.feedlot_settings) = '{34,33,33}', 'dono grava parâmetros com padrão de 3 tratos');
select pg_temp.expect_error($s$update public.feedlot_settings set tratos_pct = '{50,40}'$s$, 'tratos que não somam 100%');
select pg_temp.expect_error($s$update public.feedlot_settings set fases = '[{"de":0,"ate":null,"nome":"A"},{"de":10,"ate":20,"nome":"B"}]'$s$, 'fase sem fim que não é a última');
select pg_temp.expect_error($s$update public.feedlot_settings set fases = '[{"de":0,"ate":20,"nome":"A"},{"de":15,"ate":null,"nome":"B"}]'$s$, 'fases sobrepostas');
select pg_temp.expect_error($s$update public.feedlot_settings set escala = '[{"nota":0,"ajuste_pct":10},{"nota":0,"ajuste_pct":5}]'$s$, 'nota repetida na escala');
update public.feedlot_settings set tratos_pct = '{60,40}', fabricacao_responsavel_id = pg_temp.id('vaq');
select pg_temp.expect((select cardinality(tratos_pct) from public.feedlot_settings) = 2, 'dono muda para 2 tratos');
select pg_temp.expect_error(format($s$update public.feedlot_settings set fabricacao_responsavel_id = %L$s$, pg_temp.id('bruno')), 'responsável precisa ser da fazenda');

select pg_temp.as_user(pg_temp.id('vaq'));
select pg_temp.expect((select count(*) from public.feedlot_settings) = 1, 'vaqueiro lê parâmetros');
update public.feedlot_settings set tratos_pct = '{100}';
select pg_temp.expect((select cardinality(tratos_pct) from public.feedlot_settings) = 2, 'vaqueiro não altera parâmetros');

select pg_temp.as_user(pg_temp.id('bruno'));
select pg_temp.expect((select count(*) from public.feedlot_settings) = 0, 'outra fazenda não vê parâmetros');

-- ---------------------------------------------------------------------------
-- Baias
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('vaq'));
insert into public.feedlot_pens (id, farm_id, nome, capacidade_cab, lot_id, responsavel_id) values
  (pg_temp.id('baiaA'), pg_temp.id('farmA'), 'Baia 1', 50, pg_temp.id('lotA'), pg_temp.id('vaq'));
select pg_temp.expect((select entrada_data from public.feedlot_pens) = current_date, 'baia com lote ganha data de entrada');
select pg_temp.expect((select sistema from public.lots where id = pg_temp.id('lotA')) = 'confinamento', 'lote na baia vira confinamento');
select pg_temp.expect_error(format($s$insert into public.feedlot_pens (farm_id, nome, lot_id) values (%L, 'Baia 2', %L)$s$, pg_temp.id('farmA'), pg_temp.id('lotA')), 'lote em duas baias');
select pg_temp.expect_error(format($s$insert into public.feedlot_pens (farm_id, nome) values (%L, ' baia 1 ')$s$, pg_temp.id('farmA')), 'nome de baia repetido');
select pg_temp.expect_error(format($s$insert into public.feedlot_pens (farm_id, nome, lot_id) values (%L, 'Baia X', %L)$s$, pg_temp.id('farmA'), pg_temp.id('lotB')), 'baia com lote de outra fazenda');
delete from public.feedlot_pens;
select pg_temp.expect((select count(*) from public.feedlot_pens) = 1, 'vaqueiro não apaga baia');

select pg_temp.as_user(pg_temp.id('bruno'));
select pg_temp.expect((select count(*) from public.feedlot_pens) = 0, 'outra fazenda não vê baias');
select pg_temp.expect_error(format($s$insert into public.feedlot_pens (farm_id, nome) values (%L, 'Intrusa')$s$, pg_temp.id('farmA')), 'outra fazenda não cria baia');
insert into public.feedlot_pens (id, farm_id, nome) values (pg_temp.id('baiaB'), pg_temp.id('farmB'), 'Baia 1');
select pg_temp.expect((select count(*) from public.feedlot_pens) = 1, 'mesmo nome de baia em outra fazenda');

-- ---------------------------------------------------------------------------
-- Dia da baia: escore e plano
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('vaq'));
insert into public.feedlot_days (farm_id, pen_id, data, escore) values (pg_temp.id('farmA'), pg_temp.id('baiaA'), current_date, 1);
select pg_temp.expect((select escore_por from public.feedlot_days) = pg_temp.id('vaq'), 'escore guarda quem leu');
update public.feedlot_days set escore_por = pg_temp.id('ana');
select pg_temp.expect((select escore_por from public.feedlot_days) = pg_temp.id('vaq'), 'quem leu não é editável');
select pg_temp.expect_error(format($s$insert into public.feedlot_days (farm_id, pen_id, data) values (%L, %L, current_date)$s$, pg_temp.id('farmA'), pg_temp.id('baiaB')), 'dia em baia de outra fazenda');
select pg_temp.expect_error(format($s$insert into public.feedlot_days (farm_id, pen_id, data) values (%L, %L, current_date)$s$, pg_temp.id('farmA'), pg_temp.id('baiaA')), 'dois registros da baia no mesmo dia');
update public.feedlot_days set diet_id = pg_temp.id('dieta'), kg_programado = 500, kg_sugerido = 500, n_animais = 50, origem = 'regra';

-- Vaqueiro não gera tarefas; dono gera: 2 tratos + 1 ordem de fabricação
select pg_temp.expect_error(format($s$select public.feedlot_generate_tasks(%L, current_date)$s$, pg_temp.id('farmA')), 'vaqueiro não gera tarefas');
select pg_temp.as_user(pg_temp.id('ana'));
select pg_temp.expect(public.feedlot_generate_tasks(pg_temp.id('farmA'), current_date) = 3, 'gera 2 tratos e 1 fabricação');
select pg_temp.expect((select titulo from public.tasks where trato_num = 1) = '1º trato · Baia 1 · 300 kg', 'título do 1º trato (60%)');
select pg_temp.expect((select titulo from public.tasks where trato_num = 2) = '2º trato · Baia 1 · 200 kg', 'título do 2º trato (40%)');
select pg_temp.expect((select responsavel_id from public.tasks where trato_num = 1) = pg_temp.id('vaq'), 'trato vai para o tratador da baia');
select pg_temp.expect((select responsavel_id from public.tasks where origem = 'confinamento_fabricacao') = pg_temp.id('vaq'), 'fabricação vai para o responsável padrão');
select pg_temp.expect(public.feedlot_generate_tasks(pg_temp.id('farmA'), current_date) = 3, 'gerar de novo não duplica');
select pg_temp.expect((select count(*) from public.tasks) = 3, 'continua com 3 tarefas');

-- Trato lançado na baia: baixa o estoque e conclui a tarefa
select pg_temp.as_user(pg_temp.id('vaq'));
insert into public.feedings (farm_id, lot_id, diet_id, quantidade_kg, pen_id, trato_num) values
  (pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('dieta'), 300, pg_temp.id('baiaA'), 1);
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('milho')) = 700, 'trato baixa o estoque');
select pg_temp.expect((select status from public.tasks where trato_num = 1) = 'feita', 'trato lançado conclui a tarefa');
select pg_temp.expect_error(format($s$insert into public.feedings (farm_id, lot_id, diet_id, quantidade_kg, pen_id, trato_num) values (%L, %L, %L, 800, %L, 2)$s$,
  pg_temp.id('farmA'), pg_temp.id('lotA'), pg_temp.id('dieta'), pg_temp.id('baiaA')), 'trato maior que o estoque');
select pg_temp.expect((select status from public.tasks where trato_num = 2) = 'a_fazer', 'tarefa do 2º trato segue aberta');

select pg_temp.as_user(pg_temp.id('ana'));
select pg_temp.expect(public.feedlot_generate_tasks(pg_temp.id('farmA'), current_date) = 2, 'regerar mantém a tarefa feita');
delete from public.feedings where trato_num = 1;
select pg_temp.expect((select status from public.tasks where trato_num = 1) = 'a_fazer', 'apagar o trato reabre a tarefa');

-- Baia esvaziada perde a data de entrada
update public.feedlot_pens set lot_id = null where id = pg_temp.id('baiaA');
select pg_temp.expect((select entrada_data from public.feedlot_pens where id = pg_temp.id('baiaA')) is null, 'baia vazia sem data de entrada');

-- Dono apaga baia (e o que for dela)
delete from public.feedlot_pens;
select pg_temp.expect((select count(*) from public.feedlot_days) = 0, 'apagar baia apaga os dias');
select pg_temp.expect((select count(*) from public.tasks where origem = 'confinamento_trato') = 0, 'apagar baia apaga as tarefas de trato');

rollback;
