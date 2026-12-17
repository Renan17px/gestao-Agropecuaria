-- =============================================================================
-- Rotação de pastejo: do satélite à decisão (Prompt 6, sem alertas)
-- =============================================================================
-- Tabelas:
--   rule_config          limites das regras por fazenda (chave -> valor). Linha
--                        ausente = valor padrão do app. Nada de número fixo no código.
--   forage_samples       medições de campo de massa de forragem (corte ou régua),
--                        com o NDVI do módulo na imagem mais próxima.
--   forage_calibrations  reta "massa = inclinação x NDVI + intercepto" da fazenda,
--                        por tipo de capim. Recalculada pelo banco (regressão
--                        linear) a cada medição, quando há pares suficientes.
--   rotation_plans       próximo movimento de cada lote: módulo, entrada e saída
--                        previstas, origem (sugestão ou manual) e o que foi
--                        decidido (aceito, ignorado, executado, cancelado).
--
-- Regras de acesso (mesmo padrão das outras partes):
--   * Membros da fazenda leem tudo e lançam medições e planos.
--   * Parâmetros (rule_config): só dono e gerente alteram.
--   * Calibração: ninguém grava direto; só o gatilho das medições.
--   * Apagar medição ou plano: só dono e gerente.
--   * FKs compostas (id, farm_id): nada aponta para dado de outra fazenda.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Parâmetros das regras
-- ---------------------------------------------------------------------------
create table public.rule_config (
  farm_id     uuid not null references public.farms (id) on delete cascade,
  chave       text not null check (chave ~ '^[a-z][a-z0-9_]{1,59}$'),
  valor       numeric not null check (valor between -100000 and 100000),
  updated_by  uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (farm_id, chave)
);

create trigger rule_config_set_updated_at
  before update on public.rule_config
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Medições de campo de massa de forragem
-- ---------------------------------------------------------------------------
create table public.forage_samples (
  id           uuid primary key default gen_random_uuid(),
  farm_id      uuid not null references public.farms (id) on delete cascade,
  paddock_id   uuid not null,
  data         date not null default current_date,
  massa_kg_ha  numeric(8,1) not null check (massa_kg_ha > 0 and massa_kg_ha < 30000),
  metodo       text not null default 'corte' check (metodo in ('corte', 'regua', 'outro')),
  -- NDVI médio do módulo na imagem limpa mais próxima da data (preenchido pelo app).
  ndvi         numeric(5,4) check (ndvi between -1 and 1),
  imagem_data  date,
  -- Capim do módulo no dia da medição (copiado pelo banco).
  tipo_capim   text,
  capim_chave  text not null default '',
  observacao   text,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (id, farm_id),
  check ((ndvi is null) = (imagem_data is null)),
  foreign key (paddock_id, farm_id) references public.paddocks (id, farm_id) on delete cascade
);
create index forage_samples_farm_capim_idx on public.forage_samples (farm_id, capim_chave);
create index forage_samples_paddock_id_idx on public.forage_samples (paddock_id);

-- ---------------------------------------------------------------------------
-- Calibração (reta NDVI -> massa) por fazenda e capim
-- ---------------------------------------------------------------------------
create table public.forage_calibrations (
  farm_id         uuid not null references public.farms (id) on delete cascade,
  capim_chave     text not null,
  tipo_capim      text,
  inclinacao      numeric not null,
  intercepto      numeric not null,
  n_amostras      int not null,
  r2              numeric,
  -- Erro padrão dos resíduos (kg MS/ha) e dados para a faixa de previsão.
  erro_padrao_kg  numeric,
  ndvi_medio      numeric,
  ndvi_sxx        numeric,
  ndvi_min        numeric,
  ndvi_max        numeric,
  updated_at      timestamptz not null default now(),
  primary key (farm_id, capim_chave)
);

-- Copia o capim do módulo e normaliza a chave.
create or replace function public.forage_samples_fill()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.tipo_capim is null or tg_op = 'INSERT' or new.paddock_id is distinct from old.paddock_id then
    select p.tipo_capim into new.tipo_capim
    from public.paddocks p
    where p.id = new.paddock_id and p.farm_id = new.farm_id;
  end if;
  new.capim_chave := lower(trim(coalesce(new.tipo_capim, '')));
  return new;
end;
$$;

create trigger forage_samples_fill
  before insert or update on public.forage_samples
  for each row execute function public.forage_samples_fill();

-- Regressão linear da fazenda para um capim. Abaixo do mínimo de pares
-- (rule_config.min_amostras_calibracao, padrão 5) a calibração é apagada e o
-- app volta para a reta genérica.
create or replace function public.recalibrate_forage(p_farm_id uuid, p_capim_chave text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_min int;
  r record;
begin
  select greatest(3, coalesce((select c.valor::int from public.rule_config c
                               where c.farm_id = p_farm_id and c.chave = 'min_amostras_calibracao'), 5))
    into v_min;

  select count(*)::int                         as n,
         regr_slope(s.massa_kg_ha, s.ndvi)     as b,
         regr_intercept(s.massa_kg_ha, s.ndvi) as a,
         regr_r2(s.massa_kg_ha, s.ndvi)        as r2,
         regr_syy(s.massa_kg_ha, s.ndvi)       as syy,
         regr_sxy(s.massa_kg_ha, s.ndvi)       as sxy,
         regr_sxx(s.massa_kg_ha, s.ndvi)       as sxx,
         avg(s.ndvi)                           as mx,
         min(s.ndvi)                           as xmin,
         max(s.ndvi)                           as xmax,
         (array_agg(s.tipo_capim order by s.data desc))[1] as capim
    into r
  from public.forage_samples s
  where s.farm_id = p_farm_id and s.capim_chave = p_capim_chave and s.ndvi is not null;

  if r.n >= v_min and r.b is not null and r.sxx > 0 then
    insert into public.forage_calibrations as fc
      (farm_id, capim_chave, tipo_capim, inclinacao, intercepto, n_amostras, r2, erro_padrao_kg, ndvi_medio, ndvi_sxx, ndvi_min, ndvi_max, updated_at)
    values
      (p_farm_id, p_capim_chave, r.capim, r.b, r.a, r.n, r.r2,
       case when r.n > 2 then sqrt(greatest(0, (r.syy - r.sxy * r.sxy / r.sxx)) / (r.n - 2)) end,
       r.mx, r.sxx, r.xmin, r.xmax, now())
    on conflict (farm_id, capim_chave) do update set
      tipo_capim = excluded.tipo_capim, inclinacao = excluded.inclinacao, intercepto = excluded.intercepto,
      n_amostras = excluded.n_amostras, r2 = excluded.r2, erro_padrao_kg = excluded.erro_padrao_kg,
      ndvi_medio = excluded.ndvi_medio, ndvi_sxx = excluded.ndvi_sxx, ndvi_min = excluded.ndvi_min,
      ndvi_max = excluded.ndvi_max, updated_at = now();
  else
    delete from public.forage_calibrations where farm_id = p_farm_id and capim_chave = p_capim_chave;
  end if;
end;
$$;

create or replace function public.forage_samples_recalibrate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.recalibrate_forage(new.farm_id, new.capim_chave);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.capim_chave is distinct from new.capim_chave) then
    perform public.recalibrate_forage(old.farm_id, old.capim_chave);
  end if;
  return null;
end;
$$;

create trigger forage_samples_recalibrate
  after insert or update or delete on public.forage_samples
  for each row execute function public.forage_samples_recalibrate();

-- Mudar o mínimo de amostras recalcula as retas da fazenda.
create or replace function public.rule_config_recalibrate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_farm uuid := coalesce(new.farm_id, old.farm_id);
  v_chave text;
begin
  if coalesce(new.chave, old.chave) <> 'min_amostras_calibracao' then
    return null;
  end if;
  for v_chave in select distinct capim_chave from public.forage_samples where farm_id = v_farm loop
    perform public.recalibrate_forage(v_farm, v_chave);
  end loop;
  return null;
end;
$$;

create trigger rule_config_recalibrate
  after insert or update or delete on public.rule_config
  for each row execute function public.rule_config_recalibrate();

-- ---------------------------------------------------------------------------
-- Planos de rotação
-- ---------------------------------------------------------------------------
create table public.rotation_plans (
  id                uuid primary key default gen_random_uuid(),
  farm_id           uuid not null references public.farms (id) on delete cascade,
  lot_id            uuid not null,
  paddock_id        uuid not null,
  entrada_prevista  date not null,
  saida_prevista    date,
  origem            text not null default 'manual' check (origem in ('sugestao', 'manual')),
  -- pendente: sugestão esperando decisão; aceito: planejado; os outros encerram o plano.
  status            text not null default 'aceito'
                    check (status in ('pendente', 'aceito', 'ignorado', 'executado', 'cancelado')),
  ajustado          boolean not null default false,
  -- Rastreabilidade da recomendação: regra, imagem e números usados.
  regra             text,
  motivo            text,
  imagem_data       date,
  ndvi              numeric(5,4) check (ndvi between -1 and 1),
  massa_kg_ha       numeric(8,1),
  massa_min_kg_ha   numeric(8,1),
  massa_max_kg_ha   numeric(8,1),
  confianca         text check (confianca in ('alta', 'media', 'baixa')),
  calibracao        text check (calibracao in ('generica', 'calibrada')),
  dias_descanso     int,
  observacao        text,
  decidido_por      uuid references auth.users (id) on delete set null,
  decidido_em       timestamptz,
  executado_em      date,
  created_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, farm_id),
  check (saida_prevista is null or saida_prevista >= entrada_prevista),
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete cascade,
  foreign key (paddock_id, farm_id) references public.paddocks (id, farm_id) on delete cascade
);
create index rotation_plans_farm_idx on public.rotation_plans (farm_id, entrada_prevista);
create index rotation_plans_lot_id_idx on public.rotation_plans (lot_id);
create index rotation_plans_paddock_id_idx on public.rotation_plans (paddock_id);
-- Um único próximo movimento em aberto por lote.
create unique index rotation_plans_um_aberto_por_lote on public.rotation_plans (lot_id)
  where status in ('pendente', 'aceito');

create trigger rotation_plans_set_updated_at
  before update on public.rotation_plans
  for each row execute function public.set_updated_at();

-- Registra quem decidiu e impede trocar de fazenda ou de lote.
create or replace function public.rotation_plans_track()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.farm_id <> old.farm_id or new.lot_id <> old.lot_id then
      raise exception 'Um plano de rotação não pode mudar de fazenda nem de lote.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      new.decidido_por := auth.uid();
      new.decidido_em := now();
    end if;
  elsif new.status <> 'pendente' then
    new.decidido_por := auth.uid();
    new.decidido_em := now();
  end if;
  return new;
end;
$$;

create trigger rotation_plans_track
  before insert or update on public.rotation_plans
  for each row execute function public.rotation_plans_track();

-- Quando o lote muda de módulo (por qualquer tela) ou é encerrado, o plano em
-- aberto é fechado: executado se foi para o módulo planejado, senão cancelado.
create or replace function public.lots_close_rotation_plans()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not new.ativo then
    update public.rotation_plans set status = 'cancelado'
    where lot_id = new.id and status in ('pendente', 'aceito');
  elsif new.paddock_id is distinct from old.paddock_id and new.paddock_id is not null then
    update public.rotation_plans
       set status = case when paddock_id = new.paddock_id then 'executado' else 'cancelado' end,
           executado_em = case when paddock_id = new.paddock_id then coalesce(new.paddock_desde, current_date) end
    where lot_id = new.id and status in ('pendente', 'aceito');
  end if;
  return null;
end;
$$;

create trigger lots_close_rotation_plans
  after update of paddock_id, ativo on public.lots
  for each row execute function public.lots_close_rotation_plans();

-- Executa o plano: leva o lote para o módulo (move_lot registra a
-- movimentação) e o gatilho acima marca o plano como executado.
create or replace function public.execute_rotation_plan(p_plan_id uuid, p_data date default current_date)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_plan public.rotation_plans;
begin
  select * into v_plan from public.rotation_plans where id = p_plan_id for update;
  if not found then
    raise exception 'Plano de rotação não encontrado.' using errcode = 'P0002';
  end if;
  if v_plan.status not in ('pendente', 'aceito') then
    raise exception 'Este plano já foi encerrado.' using errcode = '22023';
  end if;
  if p_data > current_date then
    raise exception 'A data do movimento não pode ser no futuro.' using errcode = '22023';
  end if;

  perform public.move_lot(v_plan.lot_id, v_plan.paddock_id, p_data);

  -- Lote já estava no módulo: move_lot não faz nada, então fecha aqui.
  update public.rotation_plans set status = 'executado', executado_em = p_data
  where id = p_plan_id and status in ('pendente', 'aceito');
end;
$$;

-- =============================================================================
-- RLS
-- =============================================================================
alter table public.rule_config         enable row level security;
alter table public.forage_samples      enable row level security;
alter table public.forage_calibrations enable row level security;
alter table public.rotation_plans      enable row level security;

create policy rule_config_select on public.rule_config for select to authenticated
  using (public.is_farm_member(farm_id));
create policy rule_config_insert on public.rule_config for insert to authenticated
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy rule_config_update on public.rule_config for update to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]))
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy rule_config_delete on public.rule_config for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

create policy forage_calibrations_select on public.forage_calibrations for select to authenticated
  using (public.is_farm_member(farm_id));

do $$
declare
  t text;
begin
  foreach t in array array['forage_samples', 'rotation_plans'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (public.is_farm_member(farm_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (public.is_farm_member(farm_id))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id))', t);
    execute format($p$create policy %1$s_delete on public.%1$s for delete to authenticated using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]))$p$, t);
  end loop;
end $$;

revoke all on public.rule_config, public.forage_samples, public.forage_calibrations, public.rotation_plans from anon, authenticated;
grant select, insert, update, delete on public.rule_config, public.forage_samples, public.rotation_plans to authenticated;
grant select on public.forage_calibrations to authenticated;

revoke execute on function public.forage_samples_fill()                from public, anon, authenticated;
revoke execute on function public.recalibrate_forage(uuid, text)       from public, anon, authenticated;
revoke execute on function public.forage_samples_recalibrate()         from public, anon, authenticated;
revoke execute on function public.rule_config_recalibrate()            from public, anon, authenticated;
revoke execute on function public.rotation_plans_track()               from public, anon, authenticated;
revoke execute on function public.lots_close_rotation_plans()          from public, anon, authenticated;
revoke execute on function public.execute_rotation_plan(uuid, date)    from public, anon;
grant execute on function public.execute_rotation_plan(uuid, date) to authenticated;
