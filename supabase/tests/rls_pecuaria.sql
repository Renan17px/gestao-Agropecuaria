-- Precisa das migrações da fundação, dos piquetes (mapa) e da parte 2.
-- Testes da parte 2 (gestão da pecuária): isolamento entre fazendas, papéis,
-- operações e gatilhos. Roda numa transação e desfaz tudo no final:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_pecuaria.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@teste.dev'),
  ('00000000-0000-0000-0000-0000000000c1', 'vaqueiro@teste.dev');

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

-- ---------------------------------------------------------------------------
-- Ana: Fazenda A com piquetes, lote, animais, estoque e dieta.
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into ids values ('A', public.create_farm('Fazenda A'));
select pg_temp.expect((select count(*) from public.farm_settings where farm_id = pg_temp.id('A')) = 1, 'fazenda nova nasce com parâmetros');
select public.add_farm_member_by_email(pg_temp.id('A'), 'vaqueiro@teste.dev', 'vaqueiro');

with p as (
  insert into public.paddocks (farm_id, nome, geom) values
    (pg_temp.id('A'), 'Piquete 1', extensions.st_geomfromtext('POLYGON((-52 -23, -51.996 -23, -51.996 -23.003, -52 -23.003, -52 -23))', 4326)),
    (pg_temp.id('A'), 'Piquete 2', extensions.st_geomfromtext('POLYGON((-51.99 -23, -51.987 -23, -51.987 -23.003, -51.99 -23.003, -51.99 -23))', 4326))
  returning id, nome)
insert into ids select case nome when 'Piquete 1' then 'P1' else 'P2' end, id from p;

with l as (insert into public.lots (farm_id, nome, categoria, paddock_id) values (pg_temp.id('A'), 'Engorda', 'boi', pg_temp.id('P1')) returning id)
insert into ids select 'L1', id from l;
with l as (insert into public.lots (farm_id, nome, categoria) values (pg_temp.id('A'), 'Recria', 'garrote') returning id)
insert into ids select 'L2', id from l;

with a as (
  insert into public.animals (farm_id, brinco, sexo, categoria, lot_id, peso_entrada_kg, valor_compra)
  values (pg_temp.id('A'), '001', 'M', 'boi', pg_temp.id('L1'), 380, 3000),
         (pg_temp.id('A'), '002', 'M', 'boi', pg_temp.id('L1'), 390, 3000),
         (pg_temp.id('A'), '003', 'F', 'vaca', pg_temp.id('L1'), 420, null)
  returning id, brinco)
insert into ids select 'AN' || brinco, id from a;

select pg_temp.expect((select count(*) from public.movements where tipo = 'compra' and farm_id = pg_temp.id('A')) = 3, 'cadastro do animal gera movimentação de compra');
select pg_temp.expect_error($$insert into public.animals (farm_id, brinco, sexo, categoria) values (pg_temp.id('A'), ' 001', 'M', 'boi')$$, 'brinco repetido na fazenda');
select pg_temp.expect_error($$insert into public.repro_events (farm_id, animal_id, tipo) values (pg_temp.id('A'), pg_temp.id('AN001'), 'cobertura')$$, 'reprodução em macho');
insert into public.repro_events (farm_id, animal_id, tipo, resultado) values (pg_temp.id('A'), pg_temp.id('AN003'), 'diagnostico', 'prenhe');
select pg_temp.expect_error($$insert into public.weighings (farm_id, peso_kg) values (pg_temp.id('A'), 400)$$, 'pesagem sem animal nem lote');

insert into public.weighings (farm_id, animal_id, data, peso_kg) values
  (pg_temp.id('A'), pg_temp.id('AN001'), current_date - 60, 380),
  (pg_temp.id('A'), pg_temp.id('AN001'), current_date, 440);
select pg_temp.expect((select peso_kg from public.animal_last_weight where animal_id = pg_temp.id('AN001')) = 440, 'última pesagem do animal');

-- Estoque e dieta; trato baixa o estoque.
with i as (insert into public.stock_items (farm_id, nome, unidade) values (pg_temp.id('A'), 'Milho', 'kg'), (pg_temp.id('A'), 'Núcleo', 'kg'), (pg_temp.id('A'), 'Vacina aftosa', 'dose') returning id, nome)
insert into ids select case nome when 'Milho' then 'MILHO' when 'Núcleo' then 'NUCLEO' else 'VAC' end, id from i;
insert into public.stock_moves (farm_id, item_id, tipo, quantidade, valor_total) values
  (pg_temp.id('A'), pg_temp.id('MILHO'), 'entrada', 1000, 1200),
  (pg_temp.id('A'), pg_temp.id('NUCLEO'), 'entrada', 100, 500),
  (pg_temp.id('A'), pg_temp.id('VAC'), 'entrada', 50, 100);

with d as (insert into public.diets (farm_id, nome, tipo) values (pg_temp.id('A'), 'Terminação', 'racao') returning id)
insert into ids select 'D1', id from d;
insert into public.diet_items (farm_id, diet_id, item_id, proporcao_pct) values
  (pg_temp.id('A'), pg_temp.id('D1'), pg_temp.id('MILHO'), 90),
  (pg_temp.id('A'), pg_temp.id('D1'), pg_temp.id('NUCLEO'), 10);
select pg_temp.expect_error($$insert into public.diet_items (farm_id, diet_id, item_id, proporcao_pct) values (pg_temp.id('A'), pg_temp.id('D1'), pg_temp.id('VAC'), 5)$$, 'ingrediente que não é em kg');

with f as (insert into public.feedings (farm_id, lot_id, diet_id, quantidade_kg) values (pg_temp.id('A'), pg_temp.id('L1'), pg_temp.id('D1'), 200) returning id)
insert into ids select 'F1', id from f;
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('MILHO')) = 820, 'trato baixa 180 kg de milho');
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('NUCLEO')) = 80, 'trato baixa 20 kg de núcleo');
select pg_temp.expect((select custo_medio from public.stock_balance where item_id = pg_temp.id('MILHO')) = 1.2, 'custo médio do milho');
update public.feedings set quantidade_kg = 100 where id = pg_temp.id('F1');
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('MILHO')) = 910, 'editar trato refaz a baixa');

insert into public.health_events (farm_id, lot_id, tipo, produto, n_animais, item_id, quantidade_usada, proxima_dose)
values (pg_temp.id('A'), pg_temp.id('L1'), 'vacina', 'Aftosa', 3, pg_temp.id('VAC'), 3, current_date + 180);
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('VAC')) = 47, 'sanidade baixa as doses do estoque');

-- Estoque nunca fica negativo.
select pg_temp.expect_error($$insert into public.stock_moves (farm_id, item_id, tipo, quantidade) values (pg_temp.id('A'), pg_temp.id('VAC'), 'saida', 48)$$, 'saída maior que o saldo');
select pg_temp.expect_error($$insert into public.stock_moves (farm_id, item_id, tipo, quantidade) values (pg_temp.id('A'), pg_temp.id('VAC'), 'ajuste', -48)$$, 'ajuste que deixa negativo');
select pg_temp.expect_error($$insert into public.health_events (farm_id, lot_id, tipo, produto, n_animais, item_id, quantidade_usada) values (pg_temp.id('A'), pg_temp.id('L1'), 'vacina', 'Aftosa', 60, pg_temp.id('VAC'), 60)$$, 'sanidade usa mais do que tem');
select pg_temp.expect_error($$insert into public.feedings (farm_id, lot_id, diet_id, quantidade_kg) values (pg_temp.id('A'), pg_temp.id('L1'), pg_temp.id('D1'), 5000)$$, 'trato maior que o estoque');
select pg_temp.expect_error($$delete from public.stock_moves where item_id = pg_temp.id('VAC') and tipo = 'entrada'$$, 'apagar entrada já consumida');
update public.health_events set quantidade_usada = 50 where item_id = pg_temp.id('VAC');
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('VAC')) = 0, 'editar aplicação pode usar o saldo todo');
select pg_temp.expect_error($$update public.health_events set quantidade_usada = 51 where item_id = pg_temp.id('VAC')$$, 'editar aplicação além do saldo');
update public.health_events set quantidade_usada = 3 where item_id = pg_temp.id('VAC');
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('VAC')) = 47, 'saldo volta depois de corrigir a aplicação');

-- Operações
select public.move_lot(pg_temp.id('L1'), pg_temp.id('P2'));
select pg_temp.expect((select paddock_id from public.lots where id = pg_temp.id('L1')) = pg_temp.id('P2'), 'lote foi para o Piquete 2');
select pg_temp.expect((select quantidade from public.movements where tipo = 'troca_piquete' and lot_id = pg_temp.id('L1')) = 3, 'troca de piquete registra 3 cabeças');

select pg_temp.expect((select count(*) from public.lot_overview where paddock_id = pg_temp.id('P2')) = 1, 'visão do mapa mostra o lote no Piquete 2');
select pg_temp.expect((select peso_medio_kg from public.lot_overview where lot_id = pg_temp.id('L1')) = 416.7, 'peso médio do lote: (440 + 390 + 420) / 3');
select pg_temp.expect(public.move_animals(array[pg_temp.id('AN002')], pg_temp.id('L2')) = 1, 'move 1 animal de lote');
select pg_temp.expect((select cabecas from public.lot_headcount where lot_id = pg_temp.id('L2')) = 1, 'lote Recria com 1 cabeça');

-- Pasto do animal independente do lote
select pg_temp.expect((select paddock_id from public.animals where id = pg_temp.id('AN001')) = pg_temp.id('P2'), 'animal acompanha o lote quando o lote muda de Pasto');
select pg_temp.expect((select paddock_id from public.animals where id = pg_temp.id('AN002')) = pg_temp.id('P2'), 'trocar de lote não muda o Pasto do animal');
select pg_temp.expect(public.move_animals_paddock(array[pg_temp.id('AN003')], pg_temp.id('P1')) = 1, 'move 1 animal de Pasto');
select pg_temp.expect((select lot_id from public.animals where id = pg_temp.id('AN003')) = pg_temp.id('L1'), 'trocar de Pasto não muda o lote');
select pg_temp.expect((select lot_id is null and paddock_destino_id = pg_temp.id('P1') from public.movements where tipo = 'troca_piquete' and animal_id = pg_temp.id('AN003')), 'troca de Pasto do animal fica registrada sem lote');
select pg_temp.expect((select cabecas from public.paddock_occupancy where paddock_id = pg_temp.id('P1')) = 1, 'ocupação conta o animal no Pasto 1');
select pg_temp.expect((select cabecas from public.paddock_occupancy where paddock_id = pg_temp.id('P2')) = 2, 'ocupação conta 2 animais no Pasto 2');
select public.move_lot(pg_temp.id('L1'), pg_temp.id('P1'));
select pg_temp.expect((select paddock_id from public.animals where id = pg_temp.id('AN001')) = pg_temp.id('P1'), 'lote leva quem estava no Pasto antigo dele');
select pg_temp.expect((select paddock_id from public.animals where id = pg_temp.id('AN002')) = pg_temp.id('P2'), 'animal de outro lote fica onde estava');
select public.move_lot(pg_temp.id('L1'), pg_temp.id('P2'));
select pg_temp.expect((select count(*) from public.animals where lot_id = pg_temp.id('L1') and paddock_id = pg_temp.id('P2')) = 2, 'lote volta ao Pasto 2 com os 2 animais');
with a as (insert into public.animals (farm_id, brinco, sexo, categoria, lot_id) values (pg_temp.id('A'), '004', 'M', 'boi', pg_temp.id('L1')) returning paddock_id)
select pg_temp.expect((select paddock_id from a) = pg_temp.id('P2'), 'animal novo entra no Pasto do lote');
delete from public.animals where brinco = '004' and farm_id = pg_temp.id('A');

select public.adjust_lot_headcount(pg_temp.id('L2'), 'compra', 20, current_date, 50000, 6000, null, null, true);
select pg_temp.expect((select cabecas from public.lot_headcount where lot_id = pg_temp.id('L2')) = 21, 'compra de 20 cabeças sem brinco');
select pg_temp.expect((select peso_medio_sem_brinco_kg from public.lots where id = pg_temp.id('L2')) = 300, 'peso médio das cabeças sem brinco');
select pg_temp.expect((select count(*) from public.transactions where categoria = 'compra_animais') = 1, 'compra lançada no financeiro');
select pg_temp.expect_error($$select public.adjust_lot_headcount(pg_temp.id('L2'), 'venda', 50)$$, 'vender mais cabeças do que há');

select pg_temp.expect(public.register_exit(array[pg_temp.id('AN001')], 'venda', current_date, 4800, 450, null, null, true) = 1, 'venda de 1 animal');
select pg_temp.expect((select status from public.animals where id = pg_temp.id('AN001')) = 'vendido', 'animal vendido');
select pg_temp.expect((select valor from public.transactions where categoria = 'venda_animais') = 4800, 'venda lançada no financeiro');
select pg_temp.expect_error($$select public.register_exit(array[pg_temp.id('AN001')], 'venda')$$, 'vender animal já vendido');

-- ---------------------------------------------------------------------------
-- Vaqueiro: lança manejo, não vê financeiro nem apaga.
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.animals) = 3, 'vaqueiro vê os animais');
select pg_temp.expect((select count(*) from public.transactions) = 0, 'vaqueiro não vê o financeiro');
select pg_temp.expect_error($$insert into public.transactions (farm_id, tipo, categoria, descricao, valor) values (pg_temp.id('A'), 'despesa', 'outros', 'x', 1)$$, 'vaqueiro lança no financeiro');
insert into public.weighings (farm_id, lot_id, peso_kg, n_animais) values (pg_temp.id('A'), pg_temp.id('L2'), 310, 10);
select pg_temp.expect((select count(*) from public.weighings where lot_id = pg_temp.id('L2')) = 1, 'vaqueiro lança pesagem por amostra');
update public.feedings set quantidade_kg = 150 where id = pg_temp.id('F1');
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('MILHO')) = 865, 'vaqueiro edita trato e a baixa acompanha');
delete from public.animals where id = pg_temp.id('AN003');
select pg_temp.expect((select count(*) from public.animals where id = pg_temp.id('AN003')) = 1, 'vaqueiro não apaga animal');
select pg_temp.expect_error($$select public.register_exit(array[pg_temp.id('AN003')], 'venda', current_date, 100, null, null, null, true)$$, 'vaqueiro venda com lançamento no financeiro');
select pg_temp.expect((select status from public.animals where id = pg_temp.id('AN003')) = 'ativo', 'venda bloqueada não muda o animal');
update public.farm_settings set peso_ua_kg = 500 where farm_id = pg_temp.id('A');
select pg_temp.expect((select peso_ua_kg from public.farm_settings where farm_id = pg_temp.id('A')) = 450, 'vaqueiro não muda parâmetros');
insert into public.tasks (farm_id, titulo, responsavel_id, status) values (pg_temp.id('A'), 'Consertar cerca', auth.uid(), 'feita');
select pg_temp.expect((select concluida_por from public.tasks where titulo = 'Consertar cerca') = auth.uid(), 'tarefa feita guarda quem concluiu');

-- ---------------------------------------------------------------------------
-- Bruno: outra fazenda, não vê nem mexe em nada da Fazenda A.
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into ids values ('B', public.create_farm('Fazenda B'));
with l as (insert into public.lots (farm_id, nome) values (pg_temp.id('B'), 'Lote B') returning id)
insert into ids select 'LB', id from l;

select pg_temp.expect((select count(*) from public.animals) = 0, 'Bruno não vê animais da A');
select pg_temp.expect((select count(*) from public.lots) = 1, 'Bruno só vê o próprio lote');
select pg_temp.expect((select count(*) from public.movements) = 0, 'Bruno não vê movimentações da A');
select pg_temp.expect((select count(*) from public.stock_balance) = 0, 'Bruno não vê o estoque da A (visão)');
select pg_temp.expect((select count(*) from public.lot_headcount where lot_id = pg_temp.id('L1')) = 0, 'Bruno não vê o lote da A (visão)');
select pg_temp.expect((select count(*) from public.animal_last_weight) = 0, 'Bruno não vê pesagens da A (visão)');
select pg_temp.expect((select count(*) from public.lot_overview) = 1, 'Bruno só vê o próprio lote (visão do mapa)');
select pg_temp.expect((select count(*) from public.farm_settings) = 1, 'Bruno só vê os próprios parâmetros');

select pg_temp.expect_error($$insert into public.animals (farm_id, brinco, sexo, categoria) values (pg_temp.id('A'), 'X', 'M', 'boi')$$, 'Bruno cria animal na A');
select pg_temp.expect_error($$insert into public.animals (farm_id, brinco, sexo, categoria, lot_id) values (pg_temp.id('B'), 'X', 'M', 'boi', pg_temp.id('L1'))$$, 'Bruno põe animal dele num lote da A');
select pg_temp.expect_error($$insert into public.weighings (farm_id, animal_id, peso_kg) values (pg_temp.id('B'), pg_temp.id('AN003'), 1)$$, 'Bruno pesa animal da A');
select pg_temp.expect_error($$insert into public.feedings (farm_id, lot_id, diet_id, quantidade_kg) values (pg_temp.id('B'), pg_temp.id('LB'), pg_temp.id('D1'), 10)$$, 'Bruno usa dieta da A');
select pg_temp.expect_error($$insert into public.stock_moves (farm_id, item_id, tipo, quantidade) values (pg_temp.id('B'), pg_temp.id('MILHO'), 'saida', 10)$$, 'Bruno baixa estoque da A');
select pg_temp.expect_error($$insert into public.tasks (farm_id, titulo, responsavel_id) values (pg_temp.id('B'), 't', '00000000-0000-0000-0000-0000000000a1')$$, 'tarefa para quem não é da fazenda');
select pg_temp.expect_error($$select public.move_lot(pg_temp.id('L1'), null)$$, 'Bruno move lote da A');
select pg_temp.expect_error($$select public.register_exit(array[pg_temp.id('AN003')], 'morte')$$, 'Bruno dá baixa em animal da A');
select pg_temp.expect_error($$select public.adjust_lot_headcount(pg_temp.id('L2'), 'venda', 1)$$, 'Bruno vende cabeças da A');
select pg_temp.expect(public.move_animals(array[pg_temp.id('AN003')], pg_temp.id('LB')) = 0, 'Bruno não move animal da A');
select pg_temp.expect(public.move_animals_paddock(array[pg_temp.id('AN003')], null) = 0, 'Bruno não tira animal da A do Pasto');
update public.animals set lot_id = null where id = pg_temp.id('AN003');
delete from public.stock_items where id = pg_temp.id('MILHO');
update public.lots set farm_id = pg_temp.id('B') where id = pg_temp.id('L1');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select lot_id from public.animals where id = pg_temp.id('AN003')) = pg_temp.id('L1'), 'animal da A intacto');
select pg_temp.expect((select count(*) from public.stock_items where id = pg_temp.id('MILHO')) = 1, 'estoque da A intacto');
select pg_temp.expect((select farm_id from public.lots where id = pg_temp.id('L1')) = pg_temp.id('A'), 'lote da A continua na A');
select pg_temp.expect_error($$update public.lots set farm_id = pg_temp.id('B') where id = pg_temp.id('L2')$$, 'Ana muda lote para fazenda de que não é membro');

-- Anon não lê nada.
reset role;
set local role anon;
select pg_temp.expect_error($$select * from public.animals$$, 'anon lê animais');
select pg_temp.expect_error($$select * from public.stock_balance$$, 'anon lê visão de estoque');

reset role;
do $$ begin raise notice 'TODOS OS TESTES DA PARTE 2 PASSARAM'; end $$;
rollback;
