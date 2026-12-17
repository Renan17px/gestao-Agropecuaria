-- =============================================================================
-- Parte 2: gestão da pecuária
-- =============================================================================
-- Rebanho (animais, lotes, movimentações), manejo (pesagens, sanidade,
-- reprodução), nutrição (dietas e trato), estoque, tarefas, parceiros,
-- financeiro e parâmetros. Depende de public.paddocks (migração do mapa).
--
-- Regras de acesso (mesmo padrão da migração-modelo):
--   * Toda tabela tem farm_id e RLS: só membros da fazenda leem e escrevem.
--   * Apagar: só dono e gerente.
--   * Financeiro (transactions): só dono e gerente, inclusive para ler.
--   * Parâmetros da fazenda: todos leem, dono e gerente alteram.
--   * Referências entre tabelas usam FK composta (id, farm_id), então uma
--     linha nunca aponta para dado de outra fazenda.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Parâmetros da fazenda
-- ---------------------------------------------------------------------------
create table public.farm_settings (
  farm_id                 uuid primary key references public.farms (id) on delete cascade,
  rendimento_carcaca_pct  numeric(5,2) not null default 52 check (rendimento_carcaca_pct between 30 and 75),
  peso_ua_kg              numeric(6,1) not null default 450 check (peso_ua_kg between 200 and 1000),
  preco_arroba            numeric(10,2) check (preco_arroba >= 0),
  dias_alerta_sanidade    int not null default 15 check (dias_alerta_sanidade between 1 and 120),
  updated_at              timestamptz not null default now()
);

create trigger farm_settings_set_updated_at
  before update on public.farm_settings
  for each row execute function public.set_updated_at();

-- Toda fazenda nova já nasce com parâmetros padrão.
create or replace function public.create_farm_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.farm_settings (farm_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger farms_create_settings
  after insert on public.farms
  for each row execute function public.create_farm_settings();

insert into public.farm_settings (farm_id) select id from public.farms on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Parceiros (fornecedores, compradores, frigoríficos, veterinários...)
-- ---------------------------------------------------------------------------
create table public.partners (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references public.farms (id) on delete cascade,
  nome        text not null check (length(trim(nome)) between 1 and 120),
  tipo        text not null default 'outro'
              check (tipo in ('fornecedor', 'comprador', 'frigorifico', 'veterinario', 'funcionario', 'outro')),
  documento   text,
  telefone    text,
  email       text,
  cidade      text,
  uf          char(2),
  observacao  text,
  ativo       boolean not null default true,
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, farm_id)
);
create index partners_farm_id_idx on public.partners (farm_id);

-- ---------------------------------------------------------------------------
-- Piquetes: a tabela public.paddocks vem da migração do mapa
-- (20261217180000_piquetes.sql), que roda antes desta. Aqui só referenciamos
-- (id, farm_id) dela. A ocupação de cada piquete sai de lots.paddock_id.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Estoque: itens e movimentos
-- ---------------------------------------------------------------------------
create table public.stock_items (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references public.farms (id) on delete cascade,
  nome            text not null check (length(trim(nome)) between 1 and 120),
  categoria       text not null default 'nutricao'
                  check (categoria in ('nutricao', 'sanidade', 'combustivel', 'manutencao', 'outros')),
  unidade         text not null default 'kg'
                  check (unidade in ('kg', 'g', 'L', 'mL', 'dose', 'un', 'sc', 't')),
  estoque_minimo  numeric(14,3) not null default 0 check (estoque_minimo >= 0),
  observacao      text,
  ativo           boolean not null default true,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, farm_id)
);
create index stock_items_farm_id_idx on public.stock_items (farm_id);
create unique index stock_items_nome_unico on public.stock_items (farm_id, lower(trim(nome)));

-- ---------------------------------------------------------------------------
-- Nutrição: dietas e seus ingredientes (itens do estoque, em kg)
-- ---------------------------------------------------------------------------
create table public.diets (
  id                  uuid primary key default gen_random_uuid(),
  farm_id             uuid not null references public.farms (id) on delete cascade,
  nome                text not null check (length(trim(nome)) between 1 and 120),
  tipo                text not null default 'proteinado'
                      check (tipo in ('sal_mineral', 'proteinado', 'racao', 'volumoso', 'dieta_total', 'outro')),
  consumo_kg_cab_dia  numeric(8,3) check (consumo_kg_cab_dia > 0),
  observacao          text,
  ativo               boolean not null default true,
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, farm_id)
);
create index diets_farm_id_idx on public.diets (farm_id);

create table public.diet_items (
  id             uuid primary key default gen_random_uuid(),
  farm_id        uuid not null references public.farms (id) on delete cascade,
  diet_id        uuid not null,
  item_id        uuid not null,
  proporcao_pct  numeric(6,3) not null check (proporcao_pct > 0 and proporcao_pct <= 100),
  created_at     timestamptz not null default now(),
  unique (diet_id, item_id),
  foreign key (diet_id, farm_id) references public.diets (id, farm_id) on delete cascade,
  foreign key (item_id, farm_id) references public.stock_items (id, farm_id) on delete restrict
);
create index diet_items_farm_id_idx on public.diet_items (farm_id);
create index diet_items_item_id_idx on public.diet_items (item_id);

-- Ingrediente de dieta precisa ser medido em kg (é o que o trato baixa do estoque).
create or replace function public.diet_items_check_unit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select unidade from public.stock_items where id = new.item_id) <> 'kg' then
    raise exception 'ingrediente de dieta precisa ser um item de estoque em kg' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger diet_items_check_unit
  before insert or update on public.diet_items
  for each row execute function public.diet_items_check_unit();

-- ---------------------------------------------------------------------------
-- Lotes
-- ---------------------------------------------------------------------------
create table public.lots (
  id                  uuid primary key default gen_random_uuid(),
  farm_id             uuid not null references public.farms (id) on delete cascade,
  nome                text not null check (length(trim(nome)) between 1 and 80),
  categoria           text,
  sistema             text not null default 'pasto'
                      check (sistema in ('pasto', 'semiconfinamento', 'confinamento')),
  paddock_id          uuid,
  paddock_desde       date,
  diet_id             uuid,
  cabecas_sem_brinco  int not null default 0 check (cabecas_sem_brinco >= 0),
  peso_medio_sem_brinco_kg numeric(7,2) check (peso_medio_sem_brinco_kg > 0),
  peso_alvo_kg        numeric(7,2) check (peso_alvo_kg > 0),
  data_inicio         date not null default current_date,
  ativo               boolean not null default true,
  observacao          text,
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, farm_id),
  foreign key (paddock_id, farm_id) references public.paddocks (id, farm_id) on delete set null (paddock_id),
  foreign key (diet_id, farm_id) references public.diets (id, farm_id) on delete set null (diet_id)
);
create index lots_farm_id_idx on public.lots (farm_id);
create index lots_paddock_id_idx on public.lots (paddock_id);
create index lots_diet_id_idx on public.lots (diet_id);
create unique index lots_nome_unico on public.lots (farm_id, lower(trim(nome))) where ativo;

-- ---------------------------------------------------------------------------
-- Animais
-- ---------------------------------------------------------------------------
create table public.animals (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references public.farms (id) on delete cascade,
  brinco           text not null check (length(trim(brinco)) between 1 and 40),
  nome             text,
  raca             text,
  sexo             char(1) not null check (sexo in ('M', 'F')),
  nascimento       date,
  categoria        text not null
                   check (categoria in ('bezerro', 'bezerra', 'garrote', 'novilha', 'boi', 'vaca', 'touro')),
  pelagem          text,
  status           text not null default 'ativo' check (status in ('ativo', 'vendido', 'morto')),
  lot_id           uuid,
  mae_id           uuid,
  pai              text,
  origem           text not null default 'comprado' check (origem in ('nascido', 'comprado', 'outro')),
  data_entrada     date not null default current_date,
  peso_entrada_kg  numeric(7,2) check (peso_entrada_kg > 0 and peso_entrada_kg < 2000),
  valor_compra     numeric(12,2) check (valor_compra >= 0),
  data_saida       date,
  observacao       text,
  created_by       uuid references auth.users (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, farm_id),
  check (nascimento is null or nascimento <= data_entrada),
  check (mae_id is null or mae_id <> id),
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete set null (lot_id),
  foreign key (mae_id, farm_id) references public.animals (id, farm_id) on delete set null (mae_id)
);
create index animals_farm_id_idx on public.animals (farm_id);
create index animals_lot_id_idx on public.animals (lot_id);
create index animals_mae_id_idx on public.animals (mae_id);
create index animals_farm_status_idx on public.animals (farm_id, status);
create unique index animals_brinco_unico on public.animals (farm_id, upper(trim(brinco)));

-- ---------------------------------------------------------------------------
-- Movimentações (entradas, saídas e trocas de lote ou piquete)
-- ---------------------------------------------------------------------------
create table public.movements (
  id                  uuid primary key default gen_random_uuid(),
  farm_id             uuid not null references public.farms (id) on delete cascade,
  data                date not null default current_date,
  tipo                text not null
                      check (tipo in ('compra', 'nascimento', 'venda', 'morte', 'troca_lote', 'troca_piquete', 'ajuste')),
  animal_id           uuid,
  lot_id              uuid,
  lot_origem_id       uuid,
  paddock_origem_id   uuid,
  paddock_destino_id  uuid,
  quantidade          int not null default 1 check (quantidade > 0),
  peso_total_kg       numeric(10,2) check (peso_total_kg > 0),
  valor_total         numeric(14,2) check (valor_total >= 0),
  partner_id          uuid,
  motivo              text,
  observacao          text,
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  unique (id, farm_id),
  foreign key (animal_id, farm_id) references public.animals (id, farm_id) on delete cascade,
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete set null (lot_id),
  foreign key (lot_origem_id, farm_id) references public.lots (id, farm_id) on delete set null (lot_origem_id),
  foreign key (paddock_origem_id, farm_id) references public.paddocks (id, farm_id) on delete set null (paddock_origem_id),
  foreign key (paddock_destino_id, farm_id) references public.paddocks (id, farm_id) on delete set null (paddock_destino_id),
  foreign key (partner_id, farm_id) references public.partners (id, farm_id) on delete set null (partner_id)
);
create index movements_farm_data_idx on public.movements (farm_id, data desc);
create index movements_animal_id_idx on public.movements (animal_id);
create index movements_lot_id_idx on public.movements (lot_id);
create index movements_lot_origem_id_idx on public.movements (lot_origem_id);
create index movements_paddock_origem_id_idx on public.movements (paddock_origem_id);
create index movements_paddock_destino_id_idx on public.movements (paddock_destino_id);
create index movements_partner_id_idx on public.movements (partner_id);

-- ---------------------------------------------------------------------------
-- Pesagens: individual (animal) ou por amostra do lote (peso médio + nº)
-- ---------------------------------------------------------------------------
create table public.weighings (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references public.farms (id) on delete cascade,
  data        date not null default current_date,
  animal_id   uuid,
  lot_id      uuid,
  peso_kg     numeric(7,2) not null check (peso_kg > 0 and peso_kg < 2000),
  n_animais   int not null default 1 check (n_animais >= 1),
  observacao  text,
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  check ((animal_id is null) <> (lot_id is null)),
  check (animal_id is null or n_animais = 1),
  foreign key (animal_id, farm_id) references public.animals (id, farm_id) on delete cascade,
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete cascade
);
create index weighings_farm_data_idx on public.weighings (farm_id, data desc);
create index weighings_animal_idx on public.weighings (animal_id, data);
create index weighings_lot_idx on public.weighings (lot_id, data);

-- ---------------------------------------------------------------------------
-- Sanidade
-- ---------------------------------------------------------------------------
create table public.health_events (
  id                uuid primary key default gen_random_uuid(),
  farm_id           uuid not null references public.farms (id) on delete cascade,
  data              date not null default current_date,
  tipo              text not null
                    check (tipo in ('vacina', 'vermifugo', 'carrapaticida', 'antibiotico', 'vitamina', 'exame', 'outro')),
  produto           text not null check (length(trim(produto)) between 1 and 120),
  dose              text,
  animal_id         uuid,
  lot_id            uuid,
  n_animais         int not null default 1 check (n_animais >= 1),
  proxima_dose      date,
  carencia_dias     int check (carencia_dias >= 0),
  item_id           uuid,
  quantidade_usada  numeric(14,3) check (quantidade_usada > 0),
  responsavel       text,
  observacao        text,
  created_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  unique (id, farm_id),
  check ((animal_id is null) <> (lot_id is null)),
  check (proxima_dose is null or proxima_dose >= data),
  check ((item_id is null) = (quantidade_usada is null)),
  foreign key (animal_id, farm_id) references public.animals (id, farm_id) on delete cascade,
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete cascade,
  foreign key (item_id, farm_id) references public.stock_items (id, farm_id) on delete set null (item_id)
);
create index health_events_farm_data_idx on public.health_events (farm_id, data desc);
create index health_events_proxima_idx on public.health_events (farm_id, proxima_dose) where proxima_dose is not null;
create index health_events_animal_idx on public.health_events (animal_id);
create index health_events_lot_idx on public.health_events (lot_id);
create index health_events_item_idx on public.health_events (item_id);

-- ---------------------------------------------------------------------------
-- Reprodução (sempre ligada à fêmea)
-- ---------------------------------------------------------------------------
create table public.repro_events (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references public.farms (id) on delete cascade,
  animal_id       uuid not null,
  data            date not null default current_date,
  tipo            text not null
                  check (tipo in ('cobertura', 'inseminacao', 'diagnostico', 'parto', 'desmama', 'aborto')),
  touro           text,
  resultado       text check (resultado in ('prenhe', 'vazia')),
  previsao_parto  date,
  bezerro_id      uuid,
  observacao      text,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  check (tipo = 'diagnostico' or resultado is null),
  check (tipo <> 'diagnostico' or resultado is not null),
  foreign key (animal_id, farm_id) references public.animals (id, farm_id) on delete cascade,
  foreign key (bezerro_id, farm_id) references public.animals (id, farm_id) on delete set null (bezerro_id)
);
create index repro_events_farm_data_idx on public.repro_events (farm_id, data desc);
create index repro_events_animal_idx on public.repro_events (animal_id, data);
create index repro_events_bezerro_idx on public.repro_events (bezerro_id);

create or replace function public.repro_events_check_female()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select sexo from public.animals where id = new.animal_id) <> 'F' then
    raise exception 'eventos de reprodução são lançados na fêmea' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger repro_events_check_female
  before insert or update on public.repro_events
  for each row execute function public.repro_events_check_female();

-- ---------------------------------------------------------------------------
-- Trato (fornecimento de dieta ao lote)
-- ---------------------------------------------------------------------------
create table public.feedings (
  id             uuid primary key default gen_random_uuid(),
  farm_id        uuid not null references public.farms (id) on delete cascade,
  data           date not null default current_date,
  lot_id         uuid not null,
  diet_id        uuid not null,
  quantidade_kg  numeric(12,2) not null check (quantidade_kg > 0),
  n_animais      int check (n_animais >= 1),
  observacao     text,
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (id, farm_id),
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete cascade,
  foreign key (diet_id, farm_id) references public.diets (id, farm_id) on delete restrict
);
create index feedings_farm_data_idx on public.feedings (farm_id, data desc);
create index feedings_lot_idx on public.feedings (lot_id, data);
create index feedings_diet_idx on public.feedings (diet_id);

create table public.stock_moves (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references public.farms (id) on delete cascade,
  item_id          uuid not null,
  data             date not null default current_date,
  tipo             text not null check (tipo in ('entrada', 'saida', 'ajuste')),
  quantidade       numeric(14,3) not null check (quantidade <> 0),
  valor_total      numeric(14,2) check (valor_total >= 0),
  lot_id           uuid,
  partner_id       uuid,
  feeding_id       uuid,
  health_event_id  uuid,
  observacao       text,
  created_by       uuid references auth.users (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  unique (id, farm_id),
  check (tipo = 'ajuste' or quantidade > 0),
  check (tipo = 'entrada' or valor_total is null),
  foreign key (item_id, farm_id) references public.stock_items (id, farm_id) on delete cascade,
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete set null (lot_id),
  foreign key (partner_id, farm_id) references public.partners (id, farm_id) on delete set null (partner_id),
  foreign key (feeding_id, farm_id) references public.feedings (id, farm_id) on delete cascade,
  foreign key (health_event_id, farm_id) references public.health_events (id, farm_id) on delete cascade
);
create index stock_moves_farm_data_idx on public.stock_moves (farm_id, data desc);
create index stock_moves_item_idx on public.stock_moves (item_id);
create index stock_moves_lot_idx on public.stock_moves (lot_id);
create index stock_moves_partner_idx on public.stock_moves (partner_id);
create index stock_moves_feeding_idx on public.stock_moves (feeding_id);
create index stock_moves_health_idx on public.stock_moves (health_event_id);

-- O trato baixa do estoque cada ingrediente da dieta, na proporção da receita.
-- Security definer porque refaz as baixas quando o trato é editado (e apagar
-- movimento de estoque é só para dono e gerente); a linha do trato já passou
-- pelo RLS e as baixas ficam na mesma fazenda.
create or replace function public.feedings_sync_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total numeric;
begin
  delete from public.stock_moves where feeding_id = new.id;

  select sum(proporcao_pct) into v_total from public.diet_items where diet_id = new.diet_id;
  if v_total is null or v_total = 0 then
    return new;
  end if;

  insert into public.stock_moves (farm_id, item_id, data, tipo, quantidade, lot_id, feeding_id, observacao, created_by)
  select new.farm_id, di.item_id, new.data, 'saida',
         round(new.quantidade_kg * di.proporcao_pct / v_total, 3),
         new.lot_id, new.id, 'Trato', new.created_by
  from public.diet_items di
  where di.diet_id = new.diet_id
    and round(new.quantidade_kg * di.proporcao_pct / v_total, 3) > 0;

  return new;
end;
$$;

create trigger feedings_sync_stock
  after insert or update on public.feedings
  for each row execute function public.feedings_sync_stock();

-- Produto usado na sanidade baixa do estoque.
create or replace function public.health_events_sync_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.stock_moves where health_event_id = new.id;
  if new.item_id is not null and new.quantidade_usada is not null then
    insert into public.stock_moves (farm_id, item_id, data, tipo, quantidade, lot_id, health_event_id, observacao, created_by)
    values (new.farm_id, new.item_id, new.data, 'saida', new.quantidade_usada, new.lot_id, new.id,
            'Sanidade: ' || new.produto, new.created_by);
  end if;
  return new;
end;
$$;

create trigger health_events_sync_stock
  after insert or update on public.health_events
  for each row execute function public.health_events_sync_stock();

-- ---------------------------------------------------------------------------
-- Tarefas
-- ---------------------------------------------------------------------------
create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references public.farms (id) on delete cascade,
  titulo          text not null check (length(trim(titulo)) between 1 and 160),
  descricao       text,
  data_prevista   date,
  responsavel_id  uuid,
  prioridade      text not null default 'normal' check (prioridade in ('baixa', 'normal', 'alta')),
  status          text not null default 'a_fazer' check (status in ('a_fazer', 'fazendo', 'feita')),
  lot_id          uuid,
  paddock_id      uuid,
  concluida_em    timestamptz,
  concluida_por   uuid references auth.users (id) on delete set null,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- Responsável precisa ser membro da fazenda; se sair da fazenda, a tarefa fica sem responsável.
  foreign key (farm_id, responsavel_id) references public.farm_members (farm_id, user_id) on delete set null (responsavel_id),
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete set null (lot_id),
  foreign key (paddock_id, farm_id) references public.paddocks (id, farm_id) on delete set null (paddock_id)
);
create index tasks_farm_status_idx on public.tasks (farm_id, status, data_prevista);
create index tasks_responsavel_idx on public.tasks (farm_id, responsavel_id);
create index tasks_lot_idx on public.tasks (lot_id);
create index tasks_paddock_idx on public.tasks (paddock_id);

create or replace function public.tasks_track_done()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'feita' and (tg_op = 'INSERT' or old.status <> 'feita') then
    new.concluida_em := now();
    new.concluida_por := auth.uid();
  elsif new.status <> 'feita' then
    new.concluida_em := null;
    new.concluida_por := null;
  end if;
  return new;
end;
$$;

create trigger tasks_track_done
  before insert or update on public.tasks
  for each row execute function public.tasks_track_done();

-- ---------------------------------------------------------------------------
-- Financeiro
-- ---------------------------------------------------------------------------
create table public.transactions (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references public.farms (id) on delete cascade,
  tipo            text not null check (tipo in ('receita', 'despesa')),
  categoria       text not null
                  check (categoria in ('venda_animais', 'compra_animais', 'nutricao', 'sanidade', 'mao_de_obra',
                                       'maquinas_combustivel', 'pastagem', 'impostos_taxas', 'administrativo',
                                       'outras_receitas', 'outros')),
  descricao       text not null check (length(trim(descricao)) between 1 and 200),
  valor           numeric(14,2) not null check (valor > 0),
  data            date not null default current_date,
  vencimento      date,
  pago            boolean not null default true,
  data_pagamento  date,
  lot_id          uuid,
  partner_id      uuid,
  stock_move_id   uuid,
  observacao      text,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (pago or data_pagamento is null),
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete set null (lot_id),
  foreign key (partner_id, farm_id) references public.partners (id, farm_id) on delete set null (partner_id),
  foreign key (stock_move_id, farm_id) references public.stock_moves (id, farm_id) on delete set null (stock_move_id)
);
create index transactions_farm_data_idx on public.transactions (farm_id, data desc);
create index transactions_lot_idx on public.transactions (lot_id);
create index transactions_partner_idx on public.transactions (partner_id);
create index transactions_stock_move_idx on public.transactions (stock_move_id);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create trigger partners_set_updated_at     before update on public.partners     for each row execute function public.set_updated_at();
create trigger stock_items_set_updated_at  before update on public.stock_items  for each row execute function public.set_updated_at();
create trigger diets_set_updated_at        before update on public.diets        for each row execute function public.set_updated_at();
create trigger lots_set_updated_at         before update on public.lots         for each row execute function public.set_updated_at();
create trigger animals_set_updated_at      before update on public.animals      for each row execute function public.set_updated_at();
create trigger tasks_set_updated_at        before update on public.tasks        for each row execute function public.set_updated_at();
create trigger transactions_set_updated_at before update on public.transactions for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Histórico automático: animal cadastrado gera a movimentação de entrada.
-- ---------------------------------------------------------------------------
create or replace function public.animals_log_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.movements (farm_id, data, tipo, animal_id, lot_id, quantidade, peso_total_kg, valor_total, created_by)
  values (new.farm_id, new.data_entrada,
          case when new.origem = 'nascido' then 'nascimento' when new.origem = 'comprado' then 'compra' else 'ajuste' end,
          new.id, new.lot_id, 1, new.peso_entrada_kg, new.valor_compra, new.created_by);
  return new;
end;
$$;

create trigger animals_log_entry
  after insert on public.animals
  for each row execute function public.animals_log_entry();

-- =============================================================================
-- Operações (rodam com a permissão de quem chama: o RLS vale normalmente)
-- =============================================================================

-- Leva o lote para outro piquete (ou tira de piquete, com p_paddock_id nulo).
-- Não mexe no status do piquete: ocupação e descanso saem de lots e movements.
create or replace function public.move_lot(p_lot_id uuid, p_paddock_id uuid, p_data date default current_date)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_lot public.lots;
begin
  select * into v_lot from public.lots where id = p_lot_id for update;
  if not found then
    raise exception 'lote não encontrado' using errcode = 'P0002';
  end if;
  if v_lot.paddock_id is not distinct from p_paddock_id then
    return;
  end if;

  update public.lots set paddock_id = p_paddock_id, paddock_desde = p_data where id = p_lot_id;

  insert into public.movements (farm_id, data, tipo, lot_id, paddock_origem_id, paddock_destino_id, quantidade)
  values (v_lot.farm_id, p_data, 'troca_piquete', p_lot_id, v_lot.paddock_id, p_paddock_id,
          greatest(1, v_lot.cabecas_sem_brinco
                      + (select count(*) from public.animals a where a.lot_id = p_lot_id and a.status = 'ativo')));

end;
$$;

-- Passa animais para outro lote (ou tira de lote, com p_lot_id nulo).
create or replace function public.move_animals(p_animal_ids uuid[], p_lot_id uuid, p_data date default current_date)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_count int;
begin
  with moved as (
    select a.id, a.farm_id, a.lot_id as origem
    from public.animals a
    where a.id = any (p_animal_ids)
      and a.status = 'ativo'
      and a.lot_id is distinct from p_lot_id
    for update
  ), upd as (
    update public.animals a set lot_id = p_lot_id
    from moved m where a.id = m.id
    returning a.id
  )
  insert into public.movements (farm_id, data, tipo, animal_id, lot_id, lot_origem_id, quantidade)
  select m.farm_id, p_data, 'troca_lote', m.id, p_lot_id, m.origem, 1
  from moved m join upd u on u.id = m.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Saída de animais identificados: venda ou morte.
-- O valor e o peso totais são divididos igualmente entre os animais.
-- Com p_lancar_financeiro, cria a receita da venda (só dono e gerente).
create or replace function public.register_exit(
  p_animal_ids        uuid[],
  p_tipo              text,
  p_data              date default current_date,
  p_valor_total       numeric default null,
  p_peso_total_kg     numeric default null,
  p_partner_id        uuid default null,
  p_motivo            text default null,
  p_lancar_financeiro boolean default false
)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_n       int;
  v_farm    uuid;
  v_lots    uuid[];
begin
  if p_tipo not in ('venda', 'morte') then
    raise exception 'tipo de saída inválido' using errcode = '22023';
  end if;

  select count(*), min(farm_id::text)::uuid, array_agg(distinct lot_id)
    into v_n, v_farm, v_lots
  from public.animals
  where id = any (p_animal_ids) and status = 'ativo';

  if v_n = 0 then
    raise exception 'nenhum animal ativo selecionado' using errcode = 'P0002';
  end if;
  if (select count(distinct farm_id) from public.animals where id = any (p_animal_ids)) > 1 then
    raise exception 'animais de fazendas diferentes' using errcode = '22023';
  end if;

  insert into public.movements (farm_id, data, tipo, animal_id, lot_origem_id, quantidade, peso_total_kg, valor_total, partner_id, motivo)
  select a.farm_id, p_data, p_tipo, a.id, a.lot_id, 1,
         case when p_peso_total_kg > 0 then round(p_peso_total_kg / v_n, 2) end,
         case when p_valor_total >= 0 then round(p_valor_total / v_n, 2) end,
         p_partner_id, p_motivo
  from public.animals a
  where a.id = any (p_animal_ids) and a.status = 'ativo';

  update public.animals
  set status = case when p_tipo = 'venda' then 'vendido' else 'morto' end,
      data_saida = p_data
  where id = any (p_animal_ids) and status = 'ativo';

  if p_lancar_financeiro and p_tipo = 'venda' and p_valor_total > 0 then
    insert into public.transactions (farm_id, tipo, categoria, descricao, valor, data, lot_id, partner_id)
    values (v_farm, 'receita', 'venda_animais',
            'Venda de ' || v_n || case when v_n = 1 then ' animal' else ' animais' end,
            p_valor_total, p_data,
            case when array_length(v_lots, 1) = 1 then v_lots[1] end,
            p_partner_id);
  end if;

  return v_n;
end;
$$;

-- Entrada ou saída de cabeças sem brinco (controle só por quantidade no lote).
create or replace function public.adjust_lot_headcount(
  p_lot_id            uuid,
  p_tipo              text,
  p_quantidade        int,
  p_data              date default current_date,
  p_valor_total       numeric default null,
  p_peso_total_kg     numeric default null,
  p_partner_id        uuid default null,
  p_motivo            text default null,
  p_lancar_financeiro boolean default false
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_lot   public.lots;
  v_sinal int;
begin
  if p_tipo not in ('compra', 'nascimento', 'venda', 'morte', 'ajuste') then
    raise exception 'tipo inválido' using errcode = '22023';
  end if;
  if p_quantidade is null or p_quantidade = 0 then
    raise exception 'informe a quantidade' using errcode = '22023';
  end if;

  select * into v_lot from public.lots where id = p_lot_id for update;
  if not found then
    raise exception 'lote não encontrado' using errcode = 'P0002';
  end if;

  v_sinal := case when p_tipo in ('compra', 'nascimento') then 1
                  when p_tipo in ('venda', 'morte') then -1
                  else sign(p_quantidade)::int end;

  if v_lot.cabecas_sem_brinco + v_sinal * abs(p_quantidade) < 0 then
    raise exception 'o lote tem só % cabeças sem brinco', v_lot.cabecas_sem_brinco using errcode = '23514';
  end if;

  update public.lots
  set cabecas_sem_brinco = cabecas_sem_brinco + v_sinal * abs(p_quantidade),
      peso_medio_sem_brinco_kg = case
        when p_tipo = 'compra' and p_peso_total_kg > 0 and cabecas_sem_brinco = 0
          then round(p_peso_total_kg / abs(p_quantidade), 2)
        else peso_medio_sem_brinco_kg end
  where id = p_lot_id;

  insert into public.movements (farm_id, data, tipo, lot_id, lot_origem_id, quantidade, peso_total_kg, valor_total, partner_id, motivo)
  values (v_lot.farm_id, p_data, p_tipo,
          case when v_sinal > 0 then p_lot_id end,
          case when v_sinal < 0 then p_lot_id end,
          abs(p_quantidade),
          case when p_peso_total_kg > 0 then p_peso_total_kg end,
          case when p_valor_total >= 0 then p_valor_total end,
          p_partner_id, p_motivo);

  if p_lancar_financeiro and p_valor_total > 0 and p_tipo in ('compra', 'venda') then
    insert into public.transactions (farm_id, tipo, categoria, descricao, valor, data, lot_id, partner_id)
    values (v_lot.farm_id,
            case when p_tipo = 'venda' then 'receita' else 'despesa' end,
            case when p_tipo = 'venda' then 'venda_animais' else 'compra_animais' end,
            initcap(p_tipo) || ' de ' || abs(p_quantidade) || ' cabeças (' || v_lot.nome || ')',
            p_valor_total, p_data, p_lot_id, p_partner_id);
  end if;
end;
$$;

-- =============================================================================
-- Visões (security_invoker: obedecem ao RLS de quem consulta)
-- =============================================================================

-- Saldo e custo médio de cada item do estoque.
create view public.stock_balance with (security_invoker = true) as
select
  i.id as item_id,
  i.farm_id,
  coalesce(sum(case m.tipo when 'entrada' then m.quantidade when 'saida' then -m.quantidade else m.quantidade end), 0)::numeric(14,3) as saldo,
  case when sum(case when m.tipo = 'entrada' and m.valor_total is not null then m.quantidade end) > 0
       then round(sum(case when m.tipo = 'entrada' then m.valor_total end)
                  / sum(case when m.tipo = 'entrada' and m.valor_total is not null then m.quantidade end), 4)
  end as custo_medio,
  max(m.data) as ultima_movimentacao
from public.stock_items i
left join public.stock_moves m on m.item_id = i.id
group by i.id, i.farm_id;

-- Cabeças de cada lote (animais ativos + cabeças sem brinco).
create view public.lot_headcount with (security_invoker = true) as
select
  l.id as lot_id,
  l.farm_id,
  count(a.id) filter (where a.status = 'ativo')::int as animais_identificados,
  l.cabecas_sem_brinco,
  (count(a.id) filter (where a.status = 'ativo') + l.cabecas_sem_brinco)::int as cabecas
from public.lots l
left join public.animals a on a.lot_id = l.id
group by l.id, l.farm_id, l.cabecas_sem_brinco;

-- Resumo do lote para outras telas (mapa, rotação): cabeças e peso médio
-- estimado (última pesagem de cada animal com brinco + cabeças sem brinco pela
-- última amostra do lote ou pelo peso médio informado na compra).
create view public.lot_overview with (security_invoker = true) as
with ult_animal as (
  select distinct on (w.animal_id) w.animal_id, w.peso_kg
  from public.weighings w
  where w.animal_id is not null
  order by w.animal_id, w.data desc, w.created_at desc
), ult_amostra as (
  select distinct on (w.lot_id) w.lot_id, w.peso_kg, w.data
  from public.weighings w
  where w.lot_id is not null
  order by w.lot_id, w.data desc, w.created_at desc
), ident as (
  select a.lot_id,
         count(*)::int as n,
         sum(coalesce(u.peso_kg, a.peso_entrada_kg)) as soma,
         count(coalesce(u.peso_kg, a.peso_entrada_kg))::int as n_com_peso
  from public.animals a
  left join ult_animal u on u.animal_id = a.id
  where a.status = 'ativo' and a.lot_id is not null
  group by a.lot_id
)
select
  l.id as lot_id,
  l.farm_id,
  l.nome,
  l.categoria,
  l.sistema,
  l.paddock_id,
  l.paddock_desde,
  (coalesce(i.n, 0) + l.cabecas_sem_brinco)::int as cabecas,
  round(
    (coalesce(i.soma, 0) + coalesce(s.peso_kg, l.peso_medio_sem_brinco_kg, 0) * l.cabecas_sem_brinco)
    / nullif(coalesce(i.n_com_peso, 0) + case when coalesce(s.peso_kg, l.peso_medio_sem_brinco_kg) is not null then l.cabecas_sem_brinco else 0 end, 0)
  , 1) as peso_medio_kg
from public.lots l
left join ident i on i.lot_id = l.id
left join ult_amostra s on s.lot_id = l.id
where l.ativo;

-- Última pesagem de cada animal.
create view public.animal_last_weight with (security_invoker = true) as
select distinct on (w.animal_id)
  w.animal_id, w.farm_id, w.data, w.peso_kg
from public.weighings w
where w.animal_id is not null
order by w.animal_id, w.data desc, w.created_at desc;

-- =============================================================================
-- RLS
-- =============================================================================
alter table public.farm_settings  enable row level security;
alter table public.partners       enable row level security;
alter table public.stock_items    enable row level security;
alter table public.diets          enable row level security;
alter table public.diet_items     enable row level security;
alter table public.lots           enable row level security;
alter table public.animals        enable row level security;
alter table public.movements      enable row level security;
alter table public.weighings      enable row level security;
alter table public.health_events  enable row level security;
alter table public.repro_events   enable row level security;
alter table public.feedings       enable row level security;
alter table public.stock_moves    enable row level security;
alter table public.tasks          enable row level security;
alter table public.transactions   enable row level security;

-- Parâmetros: todos leem; dono e gerente alteram.
create policy farm_settings_select on public.farm_settings
  for select to authenticated using (public.is_farm_member(farm_id));
create policy farm_settings_insert on public.farm_settings
  for insert to authenticated
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy farm_settings_update on public.farm_settings
  for update to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]))
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

-- Padrão: membro lê, cria e edita; dono e gerente apagam.
do $$
declare
  t text;
begin
  foreach t in array array['partners', 'stock_items', 'diets', 'diet_items', 'lots', 'animals',
                           'movements', 'weighings', 'health_events', 'repro_events', 'feedings',
                           'stock_moves', 'tasks']
  loop
    execute format('create policy %1$s_select on public.%1$I for select to authenticated using (public.is_farm_member(farm_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check (public.is_farm_member(farm_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id))', t);
    execute format($p$create policy %1$s_delete on public.%1$I for delete to authenticated using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]))$p$, t);
  end loop;
end;
$$;

-- Financeiro: só dono e gerente, para tudo.
create policy transactions_select on public.transactions
  for select to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy transactions_insert on public.transactions
  for insert to authenticated
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy transactions_update on public.transactions
  for update to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]))
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy transactions_delete on public.transactions
  for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

-- =============================================================================
-- Permissões
-- =============================================================================
revoke all on public.farm_settings, public.partners, public.stock_items, public.diets,
              public.diet_items, public.lots, public.animals, public.movements, public.weighings,
              public.health_events, public.repro_events, public.feedings, public.stock_moves,
              public.tasks, public.transactions,
              public.stock_balance, public.lot_headcount, public.lot_overview, public.animal_last_weight
  from anon, authenticated;

grant select, insert, update on public.farm_settings to authenticated;
grant select, insert, update, delete on
  public.partners, public.stock_items, public.diets, public.diet_items, public.lots,
  public.animals, public.movements, public.weighings, public.health_events, public.repro_events,
  public.feedings, public.stock_moves, public.tasks, public.transactions
  to authenticated;
grant select on public.stock_balance, public.lot_headcount, public.lot_overview, public.animal_last_weight to authenticated;

revoke execute on function public.create_farm_settings()      from public, anon, authenticated;
revoke execute on function public.feedings_sync_stock()       from public, anon, authenticated;
revoke execute on function public.health_events_sync_stock()  from public, anon, authenticated;
revoke execute on function public.diet_items_check_unit()     from public, anon, authenticated;
revoke execute on function public.repro_events_check_female() from public, anon, authenticated;
revoke execute on function public.tasks_track_done()          from public, anon, authenticated;
revoke execute on function public.animals_log_entry()         from public, anon, authenticated;

revoke execute on function public.move_lot(uuid, uuid, date) from public, anon;
revoke execute on function public.move_animals(uuid[], uuid, date) from public, anon;
revoke execute on function public.register_exit(uuid[], text, date, numeric, numeric, uuid, text, boolean) from public, anon;
revoke execute on function public.adjust_lot_headcount(uuid, text, int, date, numeric, numeric, uuid, text, boolean) from public, anon;

grant execute on function public.move_lot(uuid, uuid, date) to authenticated;
grant execute on function public.move_animals(uuid[], uuid, date) to authenticated;
grant execute on function public.register_exit(uuid[], text, date, numeric, numeric, uuid, text, boolean) to authenticated;
grant execute on function public.adjust_lot_headcount(uuid, text, int, date, numeric, numeric, uuid, text, boolean) to authenticated;
