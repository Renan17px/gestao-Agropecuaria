-- Testes da transferência entre fazendas (20261218020000_transferencia_entre_fazendas.sql).
-- Roda numa transação e desfaz tudo no final:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_transferencia.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@teste.dev');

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

-- Ana é dona da Fazenda A e da Fazenda B; Bruno é vaqueiro na B e dono da C.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into ids values ('A', public.create_farm('Fazenda A'));
insert into ids values ('B', public.create_farm('Fazenda B'));
select public.add_farm_member_by_email(pg_temp.id('B'), 'bruno@teste.dev', 'vaqueiro');

with p as (
  insert into public.paddocks (farm_id, nome, geom) values
    (pg_temp.id('A'), 'Pasto A1', extensions.st_geomfromtext('POLYGON((-52 -23, -51.996 -23, -51.996 -23.003, -52 -23.003, -52 -23))', 4326)),
    (pg_temp.id('B'), 'Pasto B1', extensions.st_geomfromtext('POLYGON((-51.99 -23, -51.987 -23, -51.987 -23.003, -51.99 -23.003, -51.99 -23))', 4326))
  returning id, nome)
insert into ids select case nome when 'Pasto A1' then 'PA' else 'PB' end, id from p;

-- Estoque e dieta na A.
with i as (insert into public.stock_items (farm_id, nome, unidade, categoria) values
  (pg_temp.id('A'), 'Milho', 'kg', 'nutricao'), (pg_temp.id('A'), 'Vermífugo', 'mL', 'sanidade') returning id, nome)
insert into ids select case nome when 'Milho' then 'MILHO' else 'VERM' end, id from i;
insert into public.stock_moves (farm_id, item_id, tipo, quantidade, valor_total) values
  (pg_temp.id('A'), pg_temp.id('MILHO'), 'entrada', 1000, 1500),
  (pg_temp.id('A'), pg_temp.id('VERM'), 'entrada', 500, 250);
with d as (insert into public.diets (farm_id, nome, tipo) values (pg_temp.id('A'), 'Engorda milho', 'racao') returning id)
insert into ids select 'DIETA', id from d;
insert into public.diet_items (farm_id, diet_id, item_id, proporcao_pct) values (pg_temp.id('A'), pg_temp.id('DIETA'), pg_temp.id('MILHO'), 100);

-- Lote com Pasto, dieta, 3 animais (mãe e cria) e 5 cabeças sem brinco.
with l as (insert into public.lots (farm_id, nome, categoria, paddock_id, diet_id, cabecas_sem_brinco, peso_medio_sem_brinco_kg)
           values (pg_temp.id('A'), 'Engorda', 'boi', pg_temp.id('PA'), pg_temp.id('DIETA'), 5, 300) returning id)
insert into ids select 'LA', id from l;
with a as (
  insert into public.animals (farm_id, brinco, sexo, categoria, lot_id, peso_entrada_kg, valor_compra)
  values (pg_temp.id('A'), '001', 'M', 'boi', pg_temp.id('LA'), 380, 3000),
         (pg_temp.id('A'), '002', 'F', 'vaca', pg_temp.id('LA'), 420, null),
         (pg_temp.id('A'), '003', 'M', 'bezerro', pg_temp.id('LA'), 120, null)
  returning id, brinco)
insert into ids select 'AN' || brinco, id from a;
update public.animals set mae_id = pg_temp.id('AN002') where id = pg_temp.id('AN003');
insert into public.weighings (farm_id, animal_id, data, peso_kg) values
  (pg_temp.id('A'), pg_temp.id('AN001'), current_date - 30, 400),
  (pg_temp.id('A'), pg_temp.id('AN001'), current_date, 430);
insert into public.weighings (farm_id, lot_id, data, peso_kg, n_animais) values (pg_temp.id('A'), pg_temp.id('LA'), current_date - 1, 320, 5);
insert into public.repro_events (farm_id, animal_id, tipo, resultado) values (pg_temp.id('A'), pg_temp.id('AN002'), 'diagnostico', 'prenhe');
insert into public.health_events (farm_id, tipo, produto, animal_id, item_id, quantidade_usada, carencia_dias)
  values (pg_temp.id('A'), 'vermifugo', 'Vermífugo', pg_temp.id('AN001'), pg_temp.id('VERM'), 10, 28);
insert into public.health_events (farm_id, tipo, produto, lot_id, n_animais, carencia_dias)
  values (pg_temp.id('A'), 'vacina', 'Aftosa', pg_temp.id('LA'), 8, 0);

-- Lote na B.
with l as (insert into public.lots (farm_id, nome, paddock_id) values (pg_temp.id('B'), 'Recria B', pg_temp.id('PB')) returning id)
insert into ids select 'LB', id from l;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into ids values ('C', public.create_farm('Fazenda C'));
select pg_temp.expect_error($$select public.transfer_animals(array[pg_temp.id('AN001')], pg_temp.id('C'))$$, 'quem não é da fazenda de origem não transfere');
select pg_temp.expect_error($$select public.transfer_stock(pg_temp.id('MILHO'), pg_temp.id('C'), 1)$$, 'estoque de outra fazenda não sai');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error($$select public.transfer_animals(array[pg_temp.id('AN001')], pg_temp.id('C'))$$, 'destino em que não sou dono nem gerente');
select pg_temp.expect_error($$select public.transfer_animals(array[pg_temp.id('AN001')], pg_temp.id('A'))$$, 'mesma fazenda');
select pg_temp.expect_error($$select public.transfer_animals(array[pg_temp.id('AN001')], pg_temp.id('B'), pg_temp.id('LA'))$$, 'lote de destino de outra fazenda');

-- ---------------------------------------------------------------------------
-- Animal avulso: 001 vai para o lote Recria B.
-- ---------------------------------------------------------------------------
select pg_temp.expect(public.transfer_animals(array[pg_temp.id('AN001')], pg_temp.id('B'), pg_temp.id('LB')) = 1, 'transfere 1 animal');
select pg_temp.expect((select status from public.animals where id = pg_temp.id('AN001')) = 'transferido', 'na origem fica como transferido');
select pg_temp.expect(exists (select 1 from public.movements where animal_id = pg_temp.id('AN001') and tipo = 'transferencia_saida' and outra_fazenda = 'Fazenda B' and peso_total_kg = 430), 'saída por transferência na origem com o último peso');
insert into ids select 'BN001', id from public.animals where farm_id = pg_temp.id('B') and brinco = '001';
select pg_temp.expect((select status = 'ativo' and origem = 'transferido' and lot_id = pg_temp.id('LB') and paddock_id = pg_temp.id('PB') and peso_entrada_kg = 430
                       from public.animals where id = pg_temp.id('BN001')), 'no destino: ativo, no lote e no Pasto do lote, peso de entrada = último peso');
select pg_temp.expect((select count(*) from public.weighings where animal_id = pg_temp.id('BN001')) = 2, 'pesagens copiadas');
select pg_temp.expect((select count(*) from public.health_events where animal_id = pg_temp.id('BN001')) = 2, 'sanidade do animal e do lote copiadas');
select pg_temp.expect((select item_id is null from public.health_events where animal_id = pg_temp.id('BN001') and produto = 'Vermífugo'), 'sanidade copiada sem baixar estoque do destino');
select pg_temp.expect((select count(*) from public.movements m join public.movements e on e.transfer_id = m.transfer_id
                       where m.animal_id = pg_temp.id('AN001') and m.tipo = 'transferencia_saida' and e.tipo = 'transferencia_entrada' and e.animal_id = pg_temp.id('BN001') and e.valor_total is null) = 1,
                      'entrada no destino ligada à saída, sem valor de compra');
select pg_temp.expect((select count(*) from public.health_events where animal_id = pg_temp.id('AN001')) = 1, 'histórico da origem continua lá');
select pg_temp.expect_error($$select public.transfer_animals(array[pg_temp.id('AN001')], pg_temp.id('B'))$$, 'animal já transferido não sai de novo');

-- Volta para a A: reaproveita o registro antigo.
select pg_temp.expect(public.transfer_animals(array[pg_temp.id('BN001')], pg_temp.id('A'), pg_temp.id('LA')) = 1, 'animal volta para a origem');
select pg_temp.expect((select status from public.animals where id = pg_temp.id('AN001')) = 'ativo', 'registro antigo reativado');
select pg_temp.expect((select count(*) from public.animals where farm_id = pg_temp.id('A') and brinco = '001') = 1, 'sem brinco duplicado');
select pg_temp.expect((select count(*) from public.weighings where animal_id = pg_temp.id('AN001')) = 2, 'pesagens não duplicam na volta');
select pg_temp.expect((select count(*) from public.animals where farm_id = pg_temp.id('B') and status = 'ativo') = 0, 'saiu da B');

-- Brinco já ativo no destino barra.
insert into public.animals (farm_id, brinco, sexo, categoria) values (pg_temp.id('B'), '002', 'F', 'vaca');
select pg_temp.expect_error($$select public.transfer_animals(array[pg_temp.id('AN002')], pg_temp.id('B'))$$, 'brinco que já existe no destino');
delete from public.animals where farm_id = pg_temp.id('B') and brinco = '002';

-- ---------------------------------------------------------------------------
-- Estoque
-- ---------------------------------------------------------------------------
select pg_temp.expect_error($$select public.transfer_stock(pg_temp.id('MILHO'), pg_temp.id('B'), 5000)$$, 'mais do que o saldo');
insert into ids values ('BMILHO', public.transfer_stock(pg_temp.id('MILHO'), pg_temp.id('B'), 400));
select pg_temp.expect((select saldo from public.stock_balance where item_id = pg_temp.id('MILHO')) = 600, 'saldo da origem baixou');
select pg_temp.expect((select saldo = 400 and custo_medio = 1.5 from public.stock_balance where item_id = pg_temp.id('BMILHO')), 'destino recebeu com o mesmo custo');
select public.transfer_stock(pg_temp.id('MILHO'), pg_temp.id('B'), 100);
select pg_temp.expect((select count(*) from public.stock_items where farm_id = pg_temp.id('B') and nome = 'Milho') = 1, 'segunda vez usa o mesmo item');
insert into public.stock_items (farm_id, nome, unidade) values (pg_temp.id('B'), 'Vermífugo', 'L');
select pg_temp.expect_error($$select public.transfer_stock(pg_temp.id('VERM'), pg_temp.id('B'), 10)$$, 'item com outra unidade no destino');

-- ---------------------------------------------------------------------------
-- Lote inteiro: Engorda (001, 002, 003 + 5 sem brinco) vai para a B.
-- ---------------------------------------------------------------------------
insert into ids values ('LB2', public.transfer_lot(pg_temp.id('LA'), pg_temp.id('B')));
select pg_temp.expect((select nome = 'Engorda' and ativo and cabecas_sem_brinco = 5 and peso_medio_sem_brinco_kg = 320 and diet_id is not null
                       from public.lots where id = pg_temp.id('LB2')), 'lote novo no destino com as cabeças sem brinco e a dieta');
select pg_temp.expect((select cabecas from public.lot_headcount where lot_id = pg_temp.id('LB2')) = 8, '8 cabeças no lote do destino');
select pg_temp.expect((select not ativo and paddock_id is null and cabecas_sem_brinco = 0 from public.lots where id = pg_temp.id('LA')), 'lote da origem encerrado e fora do Pasto');
select pg_temp.expect(exists (select 1 from public.movements where lot_id = pg_temp.id('LA') and tipo = 'troca_piquete' and paddock_origem_id = pg_temp.id('PA') and paddock_destino_id is null), 'saída do Pasto registrada');
select pg_temp.expect((select count(*) from public.animals where lot_id = pg_temp.id('LA') and status = 'transferido') = 3, 'animais da origem ficam como transferidos');
select pg_temp.expect((select d.mae_id = m.id from public.animals d join public.animals m on m.farm_id = d.farm_id and m.brinco = '002'
                       where d.farm_id = pg_temp.id('B') and d.brinco = '003'), 'cria continua ligada à mãe no destino');
select pg_temp.expect((select count(*) from public.repro_events r join public.animals a on a.id = r.animal_id where a.farm_id = pg_temp.id('B') and a.brinco = '002') = 1, 'reprodução copiada');
select pg_temp.expect((select count(*) from public.weighings where lot_id = pg_temp.id('LB2')) = 1, 'pesagem do lote copiada');
select pg_temp.expect((select count(*) from public.diet_items di join public.stock_items i on i.id = di.item_id where di.diet_id = (select diet_id from public.lots where id = pg_temp.id('LB2')) and i.farm_id = pg_temp.id('B')) = 1, 'dieta copiada com ingredientes do destino');
select pg_temp.expect(exists (select 1 from public.movements where farm_id = pg_temp.id('B') and lot_id = pg_temp.id('LB2') and tipo = 'transferencia_entrada' and quantidade = 5), 'entrada das cabeças sem brinco');

-- Dieta e parceiro: cópia reaproveita a de mesmo nome.
select pg_temp.expect(public.transfer_diet(pg_temp.id('DIETA'), pg_temp.id('B')) = (select diet_id from public.lots where id = pg_temp.id('LB2')), 'dieta de mesmo nome é reaproveitada');
with p as (insert into public.partners (farm_id, nome, tipo) values (pg_temp.id('A'), 'Frigorífico Sul', 'frigorifico') returning id)
insert into ids select 'PARC', id from p;
insert into ids values ('BPARC', public.transfer_partner(pg_temp.id('PARC'), pg_temp.id('B')));
select pg_temp.expect((select nome = 'Frigorífico Sul' and tipo = 'frigorifico' from public.partners where id = pg_temp.id('BPARC')), 'parceiro copiado');
select pg_temp.expect(exists (select 1 from public.partners where id = pg_temp.id('PARC')), 'parceiro continua na origem');

-- Vaqueiro na B não transfere da B para a C (não é dono/gerente da B).
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_error($$select public.transfer_partner(pg_temp.id('BPARC'), pg_temp.id('C'))$$, 'vaqueiro não transfere');

select 'TODOS OS TESTES DA TRANSFERÊNCIA PASSARAM' as resultado;
rollback;
