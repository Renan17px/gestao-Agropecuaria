-- =============================================================================
-- Notas fiscais dos donos (NF-e via Nuvem Fiscal)
-- =============================================================================
-- Cada fazenda cadastra os titulares (donos, pessoa física) cujas NF-e devem ser
-- buscadas. O certificado digital A1 e a senha NÃO ficam aqui: vão direto para
-- a Nuvem Fiscal pela Edge Function nfe-titular. Aqui ficam só o estado do
-- titular e as notas encontradas.
--
-- Quem escreve nas duas tabelas são as Edge Functions (chave de serviço). Pelo
-- app, dono e gerente só leem; dono e gerente podem apagar notas.
-- =============================================================================

create table public.fiscal_owners (
  id                     uuid primary key default gen_random_uuid(),
  farm_id                uuid not null references public.farms (id) on delete cascade,
  nome                   text not null check (length(trim(nome)) > 0),
  cpf                    text not null check (cpf ~ '^[0-9]{11}$'),
  uf                     char(2),
  codigo_municipio       text check (codigo_municipio ~ '^[0-9]{7}$'),
  -- pendente: cadastrado sem certificado; ativo: buscando notas; erro: última tentativa falhou
  status                 text not null default 'pendente' check (status in ('pendente', 'ativo', 'erro')),
  certificado_validade   timestamptz,
  certificado_titular    text,
  ultimo_nsu             bigint not null default 0,
  ultima_busca           timestamptz,
  ultimo_erro            text,
  created_by             uuid references auth.users (id) on delete set null default auth.uid(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (farm_id, cpf),
  unique (id, farm_id)
);

create index fiscal_owners_farm_id_idx on public.fiscal_owners (farm_id);

create trigger fiscal_owners_set_updated_at
  before update on public.fiscal_owners
  for each row execute function public.set_updated_at();

create table public.fiscal_invoices (
  id                     uuid primary key default gen_random_uuid(),
  farm_id                uuid not null references public.farms (id) on delete cascade,
  owner_id               uuid not null,
  chave_acesso           text not null check (chave_acesso ~ '^[0-9]{44}$'),
  nsu                    bigint,
  nuvem_id               text,
  -- compra: o titular recebeu (nota de saída de quem vendeu)
  -- venda: nota de entrada emitida pelo comprador (ex.: frigorífico) para o titular
  -- emitida: o próprio titular emitiu
  direcao                text not null default 'compra' check (direcao in ('compra', 'venda', 'emitida')),
  tipo_nfe               smallint check (tipo_nfe in (0, 1)),
  numero                 text,
  serie                  text,
  natureza_operacao      text,
  emitente_cpf_cnpj      text,
  emitente_nome          text,
  emitente_ie            text,
  valor                  numeric(14, 2),
  data_emissao           timestamptz,
  numero_protocolo       text,
  -- true enquanto a SEFAZ só mandou o resumo (antes da ciência da operação)
  resumo                 boolean not null default true,
  situacao               text not null default 'autorizada' check (situacao in ('autorizada', 'cancelada')),
  xml                    text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (owner_id, chave_acesso),
  foreign key (owner_id, farm_id) references public.fiscal_owners (id, farm_id) on delete cascade
);

create index fiscal_invoices_farm_data_idx on public.fiscal_invoices (farm_id, data_emissao desc);

create trigger fiscal_invoices_set_updated_at
  before update on public.fiscal_invoices
  for each row execute function public.set_updated_at();

-- RLS ------------------------------------------------------------------------
-- CPF e valores são dados financeiros: só dono e gerente veem.
alter table public.fiscal_owners enable row level security;
alter table public.fiscal_invoices enable row level security;

create policy fiscal_owners_select on public.fiscal_owners
  for select to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

create policy fiscal_invoices_select on public.fiscal_invoices
  for select to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

create policy fiscal_invoices_delete on public.fiscal_invoices
  for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

-- Sem políticas de insert/update: só as Edge Functions (service_role) gravam.
revoke all on public.fiscal_owners from anon;
revoke all on public.fiscal_invoices from anon;
revoke insert, update, delete on public.fiscal_owners from authenticated;
revoke insert, update on public.fiscal_invoices from authenticated;
grant select on public.fiscal_owners to authenticated;
grant select, delete on public.fiscal_invoices to authenticated;
