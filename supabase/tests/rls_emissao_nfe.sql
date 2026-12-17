-- Precisa das migrações da fundação, da gestão da pecuária, das notas fiscais e da emissão.
-- Testes da emissão: só dono e gerente leem, ninguém grava pelo app, série de produtor
-- rural e chave de API da Notaas guardada no Vault.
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
insert into public.fiscal_emission_settings (owner_id, farm_id) values
  ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000fa01');
select pg_temp.expect((select serie from public.fiscal_emission_settings) = 920, 'série padrão de produtor rural é 920');
select pg_temp.expect_error($$update public.fiscal_emission_settings set serie = 1$$, 'série fora de 920 a 969');

-- A Notaas numera a nota: enquanto não autoriza, número fica vazio.
insert into public.fiscal_emissions (farm_id, owner_id, ambiente, valor, destinatario, itens) values
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000001a1', 'homologacao', 1000, '{}', '[]');
update public.fiscal_emissions set serie = 920, numero = 1;
select pg_temp.expect_error($$insert into public.fiscal_emissions (farm_id, owner_id, ambiente, serie, numero, valor, destinatario, itens) values ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-0000000001a1', 'homologacao', 920, 1, 5, '{}', '[]')$$, 'número repetido na mesma série');

-- Chave de API da Notaas: cifrada no Vault, só o servidor lê.
select public.set_fiscal_owner_key('00000000-0000-0000-0000-0000000001a1', 'ntaas_live_abcdefgh1234');
select pg_temp.expect(public.get_fiscal_owner_key('00000000-0000-0000-0000-0000000001a1') = 'ntaas_live_abcdefgh1234', 'servidor lê a chave');
select public.set_fiscal_owner_key('00000000-0000-0000-0000-0000000001a1', 'ntaas_live_zzzzzzzz9876');
select pg_temp.expect((select count(*) from vault.secrets) = 1, 'trocar a chave não cria segredo novo');
select pg_temp.expect(public.get_fiscal_owner_key('00000000-0000-0000-0000-0000000001a1') = 'ntaas_live_zzzzzzzz9876', 'chave trocada');
select pg_temp.expect_error($$select public.set_fiscal_owner_key('00000000-0000-0000-0000-0000000001a1', 'ntaas_org_abcdefgh1234')$$, 'token de organização não serve como chave do titular');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select count(*) from public.fiscal_emissions) = 1, 'dona vê a nota emitida');
select pg_temp.expect((select count(*) from public.fiscal_emission_settings) = 1, 'dona vê as regras');
select pg_temp.expect_error($$update public.fiscal_emission_settings set ambiente = 'producao'$$, 'dona não muda regras direto pelo app');
select pg_temp.expect_error($$select public.get_fiscal_owner_key('00000000-0000-0000-0000-0000000001a1')$$, 'app não lê a chave');
select pg_temp.expect_error($$select public.set_fiscal_owner_key('00000000-0000-0000-0000-0000000001a1', 'ntaas_live_hackhack0000')$$, 'app não grava a chave');
select pg_temp.expect_error($$select * from public.fiscal_owner_keys$$, 'app não lê a tabela de chaves');
select pg_temp.expect((select sufixo from public.fiscal_owner_key_info('00000000-0000-0000-0000-00000000fa01')) = '9876', 'dona vê só o final da chave');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.fiscal_emissions) = 0, 'vaqueiro não vê notas emitidas');
select pg_temp.expect((select count(*) from public.fiscal_emission_settings) = 0, 'vaqueiro não vê regras');
select pg_temp.expect((select count(*) from public.fiscal_owner_key_info('00000000-0000-0000-0000-00000000fa01')) = 0, 'vaqueiro não vê nem o final da chave');

-- Apagar o titular apaga o segredo do Vault.
select set_config('role', 'postgres', true);
delete from public.fiscal_owners where id = '00000000-0000-0000-0000-0000000001a1';
select pg_temp.expect((select count(*) from vault.secrets) = 0, 'segredo apagado junto com o titular');

rollback;
