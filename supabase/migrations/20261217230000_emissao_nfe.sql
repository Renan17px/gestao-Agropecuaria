-- =============================================================================
-- Emissão de NF-e de venda pelos titulares (Nuvem Fiscal)
-- =============================================================================
-- Depende de 20261217220000_notas_fiscais.sql e da gestão da pecuária
-- (partners, transactions).
--
-- fiscal_emission_settings: regras fiscais de cada titular (CFOP, NCM, ICMS,
--   PIS/COFINS, série e numeração). Os valores padrão são só um ponto de
--   partida: o contador da fazenda deve conferir antes de emitir em produção.
-- fiscal_emissions: notas emitidas pelo app, com o comprador e o retorno da SEFAZ.
--
-- Pelo app, dono e gerente só leem. Quem grava são as Edge Functions.
-- =============================================================================

create table public.fiscal_emission_settings (
  owner_id                    uuid primary key,
  farm_id                     uuid not null references public.farms (id) on delete cascade,
  -- homologacao: testes, sem valor fiscal. producao: nota de verdade.
  ambiente                    text not null default 'homologacao' check (ambiente in ('homologacao', 'producao')),
  inscricao_estadual          text,
  crt                         smallint not null default 3 check (crt in (1, 2, 3, 4)),
  serie                       integer not null default 1 check (serie between 0 and 889),
  proximo_numero_homologacao  integer not null default 1 check (proximo_numero_homologacao > 0),
  proximo_numero_producao     integer not null default 1 check (proximo_numero_producao > 0),
  natureza_operacao           text not null default 'Venda de produção do estabelecimento',
  cfop_interna                text not null default '5101' check (cfop_interna ~ '^5[0-9]{3}$'),
  cfop_interestadual          text not null default '6101' check (cfop_interestadual ~ '^6[0-9]{3}$'),
  ncm                         text not null default '01022990' check (ncm ~ '^[0-9]{8}$'),
  -- CST do ICMS (regime normal) ou CSOSN (Simples), dentro e fora do estado
  cst_icms_interna            text not null default '41' check (cst_icms_interna in ('00', '40', '41', '50', '51', '90', '102', '103', '300', '400')),
  aliquota_icms_interna       numeric(5, 2) not null default 0 check (aliquota_icms_interna between 0 and 100),
  cst_icms_interestadual      text not null default '00' check (cst_icms_interestadual in ('00', '40', '41', '50', '51', '90', '102', '103', '300', '400')),
  aliquota_icms_interestadual numeric(5, 2) not null default 12 check (aliquota_icms_interestadual between 0 and 100),
  cst_pis_cofins              text not null default '08' check (cst_pis_cofins in ('04', '05', '06', '07', '08', '09')),
  info_complementar           text,
  revisado_contador           boolean not null default false,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  foreign key (owner_id, farm_id) references public.fiscal_owners (id, farm_id) on delete cascade
);

create index fiscal_emission_settings_farm_id_idx on public.fiscal_emission_settings (farm_id);

create trigger fiscal_emission_settings_set_updated_at
  before update on public.fiscal_emission_settings
  for each row execute function public.set_updated_at();

create table public.fiscal_emissions (
  id                uuid primary key default gen_random_uuid(),
  farm_id           uuid not null references public.farms (id) on delete cascade,
  owner_id          uuid not null,
  partner_id        uuid,
  transaction_id    uuid references public.transactions (id) on delete set null,
  ambiente          text not null check (ambiente in ('homologacao', 'producao')),
  status            text not null default 'pendente'
                    check (status in ('pendente', 'autorizado', 'rejeitado', 'denegado', 'cancelado', 'erro')),
  nuvem_id          text,
  serie             integer not null,
  numero            integer not null,
  chave_acesso      text,
  data_emissao      timestamptz not null default now(),
  valor             numeric(14, 2) not null check (valor > 0),
  cabecas           integer,
  peso_kg           numeric(12, 2),
  -- comprador como foi na nota (nome, documento, IE, endereço)
  destinatario      jsonb not null,
  itens             jsonb not null,
  gta               text,
  mensagem          text,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (owner_id, ambiente, serie, numero),
  foreign key (owner_id, farm_id) references public.fiscal_owners (id, farm_id) on delete cascade,
  foreign key (partner_id, farm_id) references public.partners (id, farm_id) on delete set null (partner_id)
);

create index fiscal_emissions_farm_data_idx on public.fiscal_emissions (farm_id, data_emissao desc);

create trigger fiscal_emissions_set_updated_at
  before update on public.fiscal_emissions
  for each row execute function public.set_updated_at();

-- Reserva o próximo número da série no ambiente, sem corrida entre duas emissões.
create or replace function public.reserve_nfe_number(p_owner_id uuid, p_ambiente text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_numero integer;
begin
  if p_ambiente = 'producao' then
    update public.fiscal_emission_settings
       set proximo_numero_producao = proximo_numero_producao + 1
     where owner_id = p_owner_id
    returning proximo_numero_producao - 1 into v_numero;
  else
    update public.fiscal_emission_settings
       set proximo_numero_homologacao = proximo_numero_homologacao + 1
     where owner_id = p_owner_id
    returning proximo_numero_homologacao - 1 into v_numero;
  end if;
  if v_numero is null then
    raise exception 'Configure a emissão deste titular antes de emitir.';
  end if;
  return v_numero;
end $$;

revoke all on function public.reserve_nfe_number(uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_nfe_number(uuid, text) to service_role;

-- RLS ------------------------------------------------------------------------
alter table public.fiscal_emission_settings enable row level security;
alter table public.fiscal_emissions enable row level security;

create policy fiscal_emission_settings_select on public.fiscal_emission_settings
  for select to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

create policy fiscal_emissions_select on public.fiscal_emissions
  for select to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

revoke all on public.fiscal_emission_settings from anon;
revoke all on public.fiscal_emissions from anon;
revoke insert, update, delete on public.fiscal_emission_settings from authenticated;
revoke insert, update, delete on public.fiscal_emissions from authenticated;
grant select on public.fiscal_emission_settings to authenticated;
grant select on public.fiscal_emissions to authenticated;
