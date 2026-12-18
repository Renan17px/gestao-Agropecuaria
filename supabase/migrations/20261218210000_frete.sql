-- Gestão de frete: caminhões, motoristas, fretes, abastecimentos e gastos do caminhão.
--
-- Mesma empresa, mesmo banco: tudo fica preso à fazenda (farm_id), com RLS pela
-- área nova "frete". Como envolve dinheiro, o padrão do vaqueiro é não ver
-- (igual ao financeiro); dono e gerente editam.
--
-- Regras de cálculo (confirmadas com o dono, conferidas com o frete 514183 da planilha):
--   valor bruto      = peso × tarifa
--   frete líquido    = adiantamento + saldo − seguro
--   comissão         = % do adiantamento + % do saldo (cada parte arredondada)
--   sobra            = frete líquido − (diesel + comissão + pedágio + outros gastos do frete)
-- As contas ficam no app (src/frete/calculo.ts); o banco guarda só o que é digitado.

-- ---------------------------------------------------------------------------
-- 1. Área "frete" nas permissões
-- ---------------------------------------------------------------------------
create or replace function public.permissao_areas()
returns text[]
language sql immutable
set search_path = ''
as $$
  select array['rebanho', 'manejo', 'pastos', 'nutricao', 'confinamento', 'estoque',
               'tarefas', 'financeiro', 'notas_fiscais', 'parceiros', 'relatorios', 'frete']
$$;

create or replace function public.nivel_permissao(p_role public.farm_role, p_permissoes jsonb, p_area text)
returns int
language sql immutable
set search_path = ''
as $$
  select case
    when p_role = 'dono' then 2
    when p_area in ('notas_fiscais') and p_role <> 'gerente' then 0
    when p_permissoes ? p_area then
      case p_permissoes ->> p_area when 'editar' then 2 when 'ver' then 1 else 0 end
    when p_role = 'gerente' then 2
    when p_area in ('financeiro', 'notas_fiscais', 'frete') then 0
    else 2
  end
$$;

-- ---------------------------------------------------------------------------
-- 2. Tabelas
-- ---------------------------------------------------------------------------
create table public.frete_caminhoes (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references public.farms (id) on delete cascade,
  placa         text not null check (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  modelo        text not null default '',
  ano           int check (ano between 1950 and 2100),
  capacidade_t  numeric(10,3) check (capacidade_t >= 0),
  km_atual      int check (km_atual >= 0),
  ativo         boolean not null default true,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  editado_por   uuid references auth.users (id) on delete set null,
  editado_em    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, farm_id)
);
create unique index frete_caminhoes_placa_unica on public.frete_caminhoes (farm_id, placa);

create table public.frete_motoristas (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references public.farms (id) on delete cascade,
  nome          text not null check (length(trim(nome)) > 0),
  cpf           text not null default '' check (cpf ~ '^([0-9]{11})?$'),
  telefone      text not null default '' check (telefone ~ '^([0-9]{10,11})?$'),
  cnh           text not null default '' check (cnh ~ '^[0-9]{0,11}$'),
  cnh_validade  date,
  comissao_pct  numeric(5,2) not null default 12 check (comissao_pct between 0 and 100),
  ativo         boolean not null default true,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  editado_por   uuid references auth.users (id) on delete set null,
  editado_em    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, farm_id)
);
create index frete_motoristas_farm_idx on public.frete_motoristas (farm_id);

create table public.fretes (
  id             uuid primary key default gen_random_uuid(),
  farm_id        uuid not null references public.farms (id) on delete cascade,
  numero         text not null default '' check (numero ~ '^[0-9]{0,12}$'),
  data           date not null,
  cliente        text not null default '',
  -- Cidade = {"codigo": código IBGE, "nome": "...", "uf": "PA"}
  origem         jsonb,
  destino        jsonb,
  distancia_km   int check (distancia_km >= 0),
  caminhao_id    uuid,
  motorista_id   uuid,
  peso_t         numeric(10,3) not null default 0 check (peso_t >= 0),
  tarifa         numeric(12,2) not null default 0 check (tarifa >= 0),
  adiantamento   numeric(12,2) not null default 0 check (adiantamento >= 0),
  saldo          numeric(12,2) not null default 0 check (saldo >= 0),
  seguro         numeric(12,2) not null default 0 check (seguro >= 0),
  pedagio        numeric(12,2) not null default 0 check (pedagio >= 0),
  comissao_pct   numeric(5,2) not null default 12 check (comissao_pct between 0 and 100),
  km_inicial     int check (km_inicial >= 0),
  km_final       int check (km_final >= 0),
  status         text not null default 'em_andamento' check (status in ('em_andamento', 'finalizado', 'pago')),
  observacao     text not null default '',
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  editado_por    uuid references auth.users (id) on delete set null,
  editado_em     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, farm_id),
  check (km_final is null or km_inicial is null or km_final >= km_inicial),
  foreign key (caminhao_id, farm_id) references public.frete_caminhoes (id, farm_id) on delete set null (caminhao_id),
  foreign key (motorista_id, farm_id) references public.frete_motoristas (id, farm_id) on delete set null (motorista_id)
);
create index fretes_farm_data_idx on public.fretes (farm_id, data desc);
create index fretes_caminhao_idx on public.fretes (farm_id, caminhao_id);
create index fretes_motorista_idx on public.fretes (farm_id, motorista_id);

create table public.frete_abastecimentos (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references public.farms (id) on delete cascade,
  frete_id    uuid not null,
  data        date not null,
  posto       text not null default '',
  litros      numeric(10,3) not null check (litros > 0),
  total       numeric(12,2) not null check (total > 0),
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  editado_por uuid references auth.users (id) on delete set null,
  editado_em  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (frete_id, farm_id) references public.fretes (id, farm_id) on delete cascade
);
create index frete_abastecimentos_frete_idx on public.frete_abastecimentos (frete_id);
create index frete_abastecimentos_farm_idx on public.frete_abastecimentos (farm_id, data);

create table public.frete_gastos (
  id           uuid primary key default gen_random_uuid(),
  farm_id      uuid not null references public.farms (id) on delete cascade,
  caminhao_id  uuid,
  frete_id     uuid,
  data         date not null,
  categoria    text not null check (length(trim(categoria)) > 0),
  descricao    text not null default '',
  valor        numeric(12,2) not null check (valor > 0),
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  editado_por  uuid references auth.users (id) on delete set null,
  editado_em   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (caminhao_id, farm_id) references public.frete_caminhoes (id, farm_id) on delete set null (caminhao_id),
  foreign key (frete_id, farm_id) references public.fretes (id, farm_id) on delete cascade
);
create index frete_gastos_farm_data_idx on public.frete_gastos (farm_id, data);
create index frete_gastos_frete_idx on public.frete_gastos (frete_id);
create index frete_gastos_caminhao_idx on public.frete_gastos (farm_id, caminhao_id);

-- ---------------------------------------------------------------------------
-- 3. updated_at, autoria e RLS (área "frete"; apagar só dono e gerente)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  v_ver text := 'public.pode(farm_id, ''{frete}''::text[], ''ver'')';
  v_edit text := 'public.pode(farm_id, ''{frete}''::text[], ''editar'')';
  v_del text := 'public.has_farm_role(farm_id, array[''dono'', ''gerente'']::public.farm_role[]) and public.pode(farm_id, ''{frete}''::text[], ''editar'')';
begin
  foreach t in array array['frete_caminhoes', 'frete_motoristas', 'fretes', 'frete_abastecimentos', 'frete_gastos'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
    execute format('create trigger autoria before insert or update on public.%I for each row execute function public.registrar_autoria()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (%s)', t || '_select', t, v_ver);
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', t || '_insert', t, v_edit);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', t || '_update', t, v_edit, v_edit);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', t || '_delete', t, v_del);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
