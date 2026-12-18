-- Testes das contas bancárias (20261218040000_contas_bancarias.sql).
-- Roda numa transação e desfaz tudo no final:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_contas_bancarias.sql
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select v from ids where k = p $$;
create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then raise notice 'ok  (bloqueado) %: %', p_label, sqlerrm; return; end;
  raise exception 'FALHOU: % deveria ter sido bloqueado', p_label;
end $$;
create or replace function pg_temp.expect(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHOU: %', p_label; end if;
  raise notice 'ok  %', p_label;
end $$;

-- Ana é dona da A, Bruno é vaqueiro na A, Carla é dona da C.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into ids values ('A', public.create_farm('Fazenda A'));
select public.add_farm_member_by_email(pg_temp.id('A'), 'bruno@teste.dev', 'vaqueiro');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids values ('C', public.create_farm('Fazenda C'));
with c as (insert into public.bank_accounts (farm_id, nome, tipo) values (pg_temp.id('C'), 'Conta da C', 'corrente') returning id)
insert into ids select 'CC', id from c;

-- Dona cadastra contas e lança.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
with c as (insert into public.bank_accounts (farm_id, nome, tipo, banco, saldo_inicial, saldo_inicial_data)
           values (pg_temp.id('A'), 'Sicredi', 'corrente', 'Sicredi', 1000, '2026-12-01') returning id)
insert into ids select 'SIC', id from c;
with c as (insert into public.bank_accounts (farm_id, nome, tipo, saldo_inicial_data) values (pg_temp.id('A'), 'Caixa', 'caixa', '2026-12-01') returning id)
insert into ids select 'CX', id from c;
select pg_temp.expect_error($$insert into public.bank_accounts (farm_id, nome) values (pg_temp.id('A'), ' sicredi ')$$, 'nome repetido na mesma fazenda');
select pg_temp.expect_error($$insert into public.bank_accounts (farm_id, nome, tipo) values (pg_temp.id('A'), 'X', 'cofre')$$, 'tipo de conta inválido');

insert into public.transactions (farm_id, tipo, categoria, descricao, valor, data, pago, data_pagamento, account_id) values
  (pg_temp.id('A'), 'receita', 'venda_animais',  'Venda',           5000, '2026-12-10', true,  '2026-12-10', pg_temp.id('SIC')),
  (pg_temp.id('A'), 'despesa', 'mao_de_obra',    'Salário',         2000, '2026-12-05', true,  '2026-12-05', pg_temp.id('SIC')),
  (pg_temp.id('A'), 'despesa', 'infraestrutura', 'Cerca (a pagar)', 3000, '2026-12-05', false, null,         pg_temp.id('SIC')),
  (pg_temp.id('A'), 'despesa', 'combustiveis_lubrificantes', 'Diesel antes do saldo', 400, '2026-11-20', true, '2026-11-20', pg_temp.id('SIC')),
  (pg_temp.id('A'), 'despesa', 'terra', 'ITR em dinheiro', 150, '2026-12-06', true, '2026-12-06', pg_temp.id('CX'));

select pg_temp.expect((select saldo from public.bank_account_balance where account_id = pg_temp.id('SIC')) = 4000,
  'saldo = 1000 + 5000 − 2000 (não conta em aberto nem pago antes da data do saldo)');
select pg_temp.expect((select saldo from public.bank_account_balance where account_id = pg_temp.id('CX')) = -150, 'caixa fica negativo com saída');
select pg_temp.expect_error($$insert into public.transactions (farm_id, tipo, categoria, descricao, valor) values (pg_temp.id('A'), 'despesa', 'inventada', 'x', 1)$$, 'categoria fora da lista');
select pg_temp.expect_error($$insert into public.transactions (farm_id, tipo, categoria, descricao, valor, account_id) values (pg_temp.id('A'), 'despesa', 'outros', 'x', 1, pg_temp.id('CC'))$$, 'conta de outra fazenda');

-- Baixa de conta a pagar mexe no saldo.
update public.transactions set pago = true, data_pagamento = '2026-12-15' where descricao = 'Cerca (a pagar)';
select pg_temp.expect((select saldo from public.bank_account_balance where account_id = pg_temp.id('SIC')) = 1000, 'baixa da cerca tira 3000');

-- Vaqueiro não vê nem cria conta.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) from public.bank_accounts) = 0, 'vaqueiro não vê contas');
select pg_temp.expect((select count(*) from public.bank_account_balance) = 0, 'vaqueiro não vê saldos');
select pg_temp.expect_error($$insert into public.bank_accounts (farm_id, nome) values (pg_temp.id('A'), 'Minha')$$, 'vaqueiro não cria conta');

-- Carla não vê as contas da A.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.bank_accounts where farm_id = pg_temp.id('A')) = 0, 'outra fazenda não vê contas da A');
select pg_temp.expect((select count(*) from public.bank_account_balance) = 1, 'Carla vê só o saldo da própria conta');

-- Apagar conta deixa os lançamentos sem conta.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
delete from public.bank_accounts where id = pg_temp.id('CX');
select pg_temp.expect((select account_id is null from public.transactions where descricao = 'ITR em dinheiro'), 'lançamento continua, sem conta');

-- anon não enxerga nada.
reset role;
set local role anon;
select pg_temp.expect_error($$select * from public.bank_accounts$$, 'anon não lê contas');

rollback;
