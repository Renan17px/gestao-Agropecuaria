-- Troca de provedor de NF-e: Nuvem Fiscal (encerrou em 31/07/2026) -> Notaas.
--
-- Na Notaas cada titular (dono pessoa física) é um "projeto" com o próprio
-- certificado A1 e a própria chave de API. O certificado fica só na Notaas.
-- A chave de API de cada titular fica cifrada no Supabase Vault; só as Edge
-- Functions (service_role) conseguem gravar e ler.
--
-- A Notaas numera as notas sozinha, então saem a reserva de número e os campos
-- de "próximo número". Produtor rural com CPF emite na série 920 a 969.

-- 1) Chave de API do titular, guardada no Vault ---------------------------------
create table public.fiscal_owner_keys (
  owner_id   uuid primary key references public.fiscal_owners(id) on delete cascade,
  secret_id  uuid not null,
  sufixo     text not null check (char_length(sufixo) = 4), -- últimos 4 caracteres, para mostrar qual chave está salva
  updated_at timestamptz not null default now()
);
alter table public.fiscal_owner_keys enable row level security;
-- Sem policies: cliente nenhum lê ou grava. Só o service_role (que ignora RLS).
revoke all on public.fiscal_owner_keys from public, anon, authenticated;

create or replace function public.set_fiscal_owner_key(p_owner_id uuid, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret uuid;
begin
  if p_key is null or p_key !~ '^ntaas_[A-Za-z0-9_\-]{8,}$' or p_key like 'ntaas_org_%' then
    raise exception 'Chave de API inválida';
  end if;
  select secret_id into v_secret from public.fiscal_owner_keys where owner_id = p_owner_id;
  if v_secret is null then
    v_secret := vault.create_secret(p_key, 'notaas_owner_' || p_owner_id::text, 'Chave de API Notaas do titular');
  else
    perform vault.update_secret(v_secret, p_key);
  end if;
  insert into public.fiscal_owner_keys (owner_id, secret_id, sufixo)
  values (p_owner_id, v_secret, right(p_key, 4))
  on conflict (owner_id) do update set secret_id = excluded.secret_id, sufixo = excluded.sufixo, updated_at = now();
end;
$$;

create or replace function public.get_fiscal_owner_key(p_owner_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.decrypted_secret
  from public.fiscal_owner_keys k
  join vault.decrypted_secrets s on s.id = k.secret_id
  where k.owner_id = p_owner_id;
$$;

-- Ao apagar o titular (ou a linha da chave), apaga também o segredo no Vault.
create or replace function public.fiscal_owner_keys_apaga_segredo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end;
$$;
create trigger fiscal_owner_keys_apaga_segredo
  after delete on public.fiscal_owner_keys
  for each row execute function public.fiscal_owner_keys_apaga_segredo();

revoke all on function public.set_fiscal_owner_key(uuid, text) from public, anon, authenticated;
revoke all on function public.get_fiscal_owner_key(uuid) from public, anon, authenticated;
revoke all on function public.fiscal_owner_keys_apaga_segredo() from public, anon, authenticated;
grant execute on function public.set_fiscal_owner_key(uuid, text) to service_role;
grant execute on function public.get_fiscal_owner_key(uuid) to service_role;

-- O app mostra só se o titular tem chave salva e o final dela (nunca a chave).
create or replace function public.fiscal_owner_key_info(p_farm_id uuid)
returns table (owner_id uuid, sufixo text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select k.owner_id, k.sufixo, k.updated_at
  from public.fiscal_owner_keys k
  join public.fiscal_owners o on o.id = k.owner_id
  where o.farm_id = p_farm_id
    and public.has_farm_role(p_farm_id, array['dono','gerente']::public.farm_role[]);
$$;
revoke all on function public.fiscal_owner_key_info(uuid) from public, anon;
grant execute on function public.fiscal_owner_key_info(uuid) to authenticated;

-- 2) Nome neutro para o id do documento no provedor ----------------------------
alter table public.fiscal_invoices rename column nuvem_id to provedor_id;
alter table public.fiscal_emissions rename column nuvem_id to provedor_id;

-- 3) Emissão: série de produtor rural e numeração pela Notaas -------------------
alter table public.fiscal_emission_settings drop constraint fiscal_emission_settings_serie_check;
alter table public.fiscal_emission_settings alter column serie set default 920;
update public.fiscal_emission_settings set serie = 920 where serie not between 920 and 969;
alter table public.fiscal_emission_settings
  add constraint fiscal_emission_settings_serie_check check (serie between 920 and 969);
alter table public.fiscal_emission_settings drop column proximo_numero_homologacao;
alter table public.fiscal_emission_settings drop column proximo_numero_producao;
-- Produtor rural com CPF é sempre Regime Normal (CRT 3).
update public.fiscal_emission_settings set crt = 3 where crt <> 3;

-- Número e série chegam depois, quando a Notaas devolve a nota autorizada.
alter table public.fiscal_emissions alter column numero drop not null;
alter table public.fiscal_emissions alter column serie drop not null;

drop function public.reserve_nfe_number(uuid, text);
