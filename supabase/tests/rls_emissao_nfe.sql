-- Precisa das migrações da fundação, da gestão da pecuária, das notas fiscais e da emissão.
-- Testes da emissão: só dono e gerente leem, ninguém grava pelo app, numeração sem buraco.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_emissao_nfe.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@teste.dev'),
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

insert into public.farms (id, name) values ('00000000-0000-0000-0000-00000000fa01', 'Fazenda A');
insert into public.farm_members (farm_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000000a1', 'dono'),
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000000c1', 'vaqueiro');
insert into public.fiscal_owners (id, farm_id, nome, cpf, status) values
  ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000fa01', 'Ana', '52998224725', 'ativo');
insert into public.fiscal_emission_settings (owner_id, farm_id, proximo_numero_producao) values
  ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000fa01', 120);

select pg_temp.expect(public.reserve_nfe_number('00000000-0000-0000-0000-0000000001a1', 'homologacao') = 1, 'primeiro número de teste é 1');
select pg_temp.expect(public.reserve_nfe_number('00000000-0000-0000-0000-0000000001a1', 'homologacao') = 2, 'depois vem o 2');
select pg_temp.expect(public.reserve_nfe_number('00000000-0000-0000-0000-0000000001a1', 'producao') = 120, 'produção continua a numeração informada');
select pg_temp.expect_error($$select public.reserve_nfe_number('00000000-0000-0000-0000-0000000009a9', 'producao')$$, 'titular sem configuração');

insert into public.fiscal_emissions (farm_id, owner_id, ambiente, serie, numero, valor, destinatario, itens) values
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000001a1', 'homologacao', 1, 1, 1000, '{}', '[]');
select pg_temp.expect_error($$insert into public.fiscal_emissions (farm_id, owner_id, ambiente, serie, numero, valor, destinatario, itens) values ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000001a1', 'homologacao', 1, 1, 5, '{}', '[]')$$, 'número repetido na mesma série');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select count(*) from public.fiscal_emissions) = 1, 'dona vê a nota emitida');
select pg_temp.expect((select count(*) from public.fiscal_emission_settings) = 1, 'dona vê as regras');
select pg_temp.expect_error($$update public.fiscal_emission_settings set ambiente = 'producao'$$, 'dona não muda regras direto pelo app');
select pg_temp.expect_error($$select public.reserve_nfe_number('00000000-0000-0000-0000-0000000001a1', 'producao')$$, 'app não reserva número sozinho');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.fiscal_emissions) = 0, 'vaqueiro não vê notas emitidas');
select pg_temp.expect((select count(*) from public.fiscal_emission_settings) = 0, 'vaqueiro não vê regras');

rollback;
