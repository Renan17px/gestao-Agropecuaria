-- Precisa das migrações da fundação e das notas fiscais.
-- Testes das notas fiscais: só dono e gerente leem, ninguém grava pelo app.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_notas_fiscais.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@teste.dev'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@teste.dev'),
  ('00000000-0000-0000-0000-0000000000c1', 'vaqueiro@teste.dev');

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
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

-- Fazendas: Ana é dona da A (com um vaqueiro); Bruno é dono da B.
insert into public.farms (id, name) values
  ('00000000-0000-0000-0000-00000000fa01', 'Fazenda A'),
  ('00000000-0000-0000-0000-00000000fb01', 'Fazenda B');
insert into public.farm_members (farm_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000000a1', 'dono'),
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000000c1', 'vaqueiro'),
  ('00000000-0000-0000-0000-00000000fb01', '00000000-0000-0000-0000-0000000000b1', 'dono');

-- O que as Edge Functions gravam (chave de serviço).
insert into public.fiscal_owners (id, farm_id, nome, cpf, status) values
  ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000fa01', 'Ana', '52998224725', 'ativo');
insert into public.fiscal_invoices (farm_id, owner_id, chave_acesso, valor, resumo) values
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000001a1', repeat('1', 44), 1000, true);

select pg_temp.expect_error($$insert into public.fiscal_invoices (farm_id, owner_id, chave_acesso) values ('00000000-0000-0000-0000-00000000fb01', '00000000-0000-0000-0000-0000000001a1', repeat('2', 44))$$,
  'nota de um titular apontando para outra fazenda');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select count(*) from public.fiscal_owners) = 1, 'dona vê o titular da fazenda');
select pg_temp.expect((select count(*) from public.fiscal_invoices) = 1, 'dona vê a nota');
select pg_temp.expect_error($$insert into public.fiscal_owners (farm_id, nome, cpf) values ('00000000-0000-0000-0000-00000000fa01', 'X', '11144477735')$$, 'dona não grava titular pelo app');
select pg_temp.expect_error($$update public.fiscal_invoices set valor = 1$$, 'dona não altera nota pelo app');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.fiscal_owners) = 0, 'vaqueiro não vê titulares');
select pg_temp.expect((select count(*) from public.fiscal_invoices) = 0, 'vaqueiro não vê notas');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect((select count(*) from public.fiscal_invoices) = 0, 'outra fazenda não vê as notas');
delete from public.fiscal_invoices;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select count(*) from public.fiscal_invoices) = 1, 'outra fazenda não apaga as notas');
delete from public.fiscal_invoices;
select pg_temp.expect((select count(*) from public.fiscal_invoices) = 0, 'dona apaga nota');

rollback;
