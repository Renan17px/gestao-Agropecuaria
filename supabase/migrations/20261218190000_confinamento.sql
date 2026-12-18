-- =============================================================================
-- Confinamento: baias, leitura de cocho, trato programado e tarefas
-- =============================================================================
-- Tabelas novas:
--   feedlot_settings  parâmetros do confinamento da fazenda: quantos tratos por
--                     dia e a % de cada um, responsável padrão pela fabricação
--                     da ração, fases por faixa de dias e a escala de escore de
--                     cocho (nota -> ajuste % do trato do dia seguinte).
--                     Sem linha = padrões do app.
--   feedlot_pens      baias: nome, capacidade, lote alojado (um lote por baia),
--                     data de entrada do lote na baia e tratador responsável.
--   feedlot_days      um registro por baia e dia: escore de cocho lido de manhã
--                     e o trato programado do dia (dieta, kg, se veio da regra
--                     ou do ajuste do gestor).
-- Colunas novas:
--   feedings.pen_id, feedings.trato_num   o trato lançado diz de que baia e de
--                                         qual trato do dia ele é. Continua
--                                         baixando o estoque pelo gatilho que já
--                                         existe (e o estoque nunca fica negativo).
--   tasks.pen_id, tasks.trato_num,        tarefas geradas pelo confinamento
--   tasks.diet_id, tasks.origem           (cada trato de cada baia e a ordem de
--                                         fabricação de cada dieta).
-- Regras de acesso (permissões por área, área "confinamento"):
--   * Quem vê a área lê; quem edita lança escore, trato e edita baias.
--   * Parâmetros do confinamento e gerar tarefas: só dono e gerente.
--   * Apagar baia ou registro do dia: só dono e gerente.
--   * FKs compostas (id, farm_id): nada aponta para dado de outra fazenda.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Parâmetros
-- ---------------------------------------------------------------------------
create table public.feedlot_settings (
  farm_id                    uuid primary key references public.farms (id) on delete cascade,
  tratos_pct                 numeric(5,2)[] not null default '{34,33,33}',
  fabricacao_responsavel_id  uuid,
  fases                      jsonb not null default
    '[{"de":0,"ate":21,"nome":"Adaptação"},{"de":22,"ate":70,"nome":"Crescimento"},{"de":71,"ate":null,"nome":"Terminação"}]',
  escala                     jsonb not null default
    '[{"nota":0,"descricao":"Cocho limpo e lambido","ajuste_pct":10},
      {"nota":1,"descricao":"Poucas sobras espalhadas","ajuste_pct":0},
      {"nota":2,"descricao":"Sobra de até metade do trato","ajuste_pct":-5},
      {"nota":3,"descricao":"Sobra de mais da metade","ajuste_pct":-10},
      {"nota":4,"descricao":"Trato quase intocado","ajuste_pct":-15}]',
  updated_by                 uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at                 timestamptz not null default now(),
  foreign key (farm_id, fabricacao_responsavel_id)
    references public.farm_members (farm_id, user_id) on delete set null (fabricacao_responsavel_id)
);

create trigger feedlot_settings_set_updated_at
  before update on public.feedlot_settings
  for each row execute function public.set_updated_at();

-- Confere os parâmetros com mensagens em português.
create or replace function public.feedlot_settings_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_soma numeric;
  v_n int;
  f jsonb;
  e jsonb;
  v_prev_ate int := -1;
  v_i int := 0;
begin
  v_n := coalesce(cardinality(new.tratos_pct), 0);
  if v_n < 1 or v_n > 8 then
    raise exception 'Use de 1 a 8 tratos por dia.' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(new.tratos_pct) p where p is null or p <= 0) then
    raise exception 'Cada trato precisa ter uma porcentagem maior que zero.' using errcode = '23514';
  end if;
  select sum(p) into v_soma from unnest(new.tratos_pct) p;
  if v_soma <> 100 then
    raise exception 'As porcentagens dos tratos somam %; precisam somar 100%%.', replace(v_soma::text, '.', ',') || '%'
      using errcode = '23514';
  end if;

  if jsonb_typeof(new.fases) <> 'array' or jsonb_array_length(new.fases) = 0 then
    raise exception 'Cadastre pelo menos uma fase do confinamento.' using errcode = '23514';
  end if;
  for f in select value from jsonb_array_elements(new.fases)
  loop
    v_i := v_i + 1;
    if coalesce(trim(f->>'nome'), '') = '' then
      raise exception 'A fase % está sem nome.', v_i using errcode = '23514';
    end if;
    if jsonb_typeof(f->'de') <> 'number' or (f->>'de')::int < 0 then
      raise exception 'A fase "%" precisa de um dia inicial.', f->>'nome' using errcode = '23514';
    end if;
    if (f->>'de')::int <= v_prev_ate then
      raise exception 'A fase "%" começa antes do fim da fase anterior.', f->>'nome' using errcode = '23514';
    end if;
    if f->'ate' is null or jsonb_typeof(f->'ate') = 'null' then
      if v_i < jsonb_array_length(new.fases) then
        raise exception 'Só a última fase pode ficar sem dia final.' using errcode = '23514';
      end if;
    elsif (f->>'ate')::int < (f->>'de')::int then
      raise exception 'Na fase "%" o dia final é menor que o inicial.', f->>'nome' using errcode = '23514';
    else
      v_prev_ate := (f->>'ate')::int;
    end if;
  end loop;

  if jsonb_typeof(new.escala) <> 'array' or jsonb_array_length(new.escala) < 2 then
    raise exception 'A escala de escore precisa de pelo menos duas notas.' using errcode = '23514';
  end if;
  for e in select value from jsonb_array_elements(new.escala)
  loop
    if jsonb_typeof(e->'nota') <> 'number' or jsonb_typeof(e->'ajuste_pct') <> 'number' then
      raise exception 'Cada nota do escore precisa de número e ajuste em %%.' using errcode = '23514';
    end if;
    if (e->>'ajuste_pct')::numeric not between -50 and 50 then
      raise exception 'O ajuste da nota % precisa ficar entre -50%% e 50%%.', e->>'nota' using errcode = '23514';
    end if;
  end loop;
  if (select count(distinct (value->>'nota')::numeric) from jsonb_array_elements(new.escala)) <> jsonb_array_length(new.escala) then
    raise exception 'Há nota repetida na escala de escore.' using errcode = '23514';
  end if;

  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger feedlot_settings_validate
  before insert or update on public.feedlot_settings
  for each row execute function public.feedlot_settings_validate();

-- ---------------------------------------------------------------------------
-- Baias
-- ---------------------------------------------------------------------------
create table public.feedlot_pens (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references public.farms (id) on delete cascade,
  nome            text not null check (length(trim(nome)) between 1 and 40),
  capacidade_cab  int check (capacidade_cab > 0),
  area_m2         numeric(10,1) check (area_m2 > 0),
  lot_id          uuid,
  entrada_data    date,
  responsavel_id  uuid,
  ordem           int not null default 0,
  ativo           boolean not null default true,
  observacao      text,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, farm_id),
  foreign key (lot_id, farm_id) references public.lots (id, farm_id) on delete set null (lot_id),
  foreign key (farm_id, responsavel_id) references public.farm_members (farm_id, user_id) on delete set null (responsavel_id)
);
create index feedlot_pens_farm_idx on public.feedlot_pens (farm_id, ordem);
create unique index feedlot_pens_nome_unico on public.feedlot_pens (farm_id, lower(trim(nome)));
-- Um lote fica em uma baia só.
create unique index feedlot_pens_lote_unico on public.feedlot_pens (lot_id) where lot_id is not null;
create index feedlot_pens_responsavel_idx on public.feedlot_pens (farm_id, responsavel_id);

create trigger feedlot_pens_set_updated_at
  before update on public.feedlot_pens
  for each row execute function public.set_updated_at();

-- Lote entrando na baia: guarda a data de entrada e marca o lote como confinado.
-- Baia vazia não guarda data de entrada.
create or replace function public.feedlot_pens_sync_lot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.lot_id is null then
    new.entrada_data := null;
  elsif tg_op = 'INSERT' or new.lot_id is distinct from old.lot_id then
    new.entrada_data := coalesce(new.entrada_data, current_date);
    update public.lots set sistema = 'confinamento'
     where id = new.lot_id and farm_id = new.farm_id and sistema <> 'confinamento';
  end if;
  return new;
end;
$$;

create trigger feedlot_pens_sync_lot
  before insert or update on public.feedlot_pens
  for each row execute function public.feedlot_pens_sync_lot();

-- ---------------------------------------------------------------------------
-- Dia da baia: escore de cocho e trato programado
-- ---------------------------------------------------------------------------
create table public.feedlot_days (
  id             uuid primary key default gen_random_uuid(),
  farm_id        uuid not null references public.farms (id) on delete cascade,
  pen_id         uuid not null,
  data           date not null,
  escore         numeric(3,1) check (escore between -5 and 10),
  escore_por     uuid references auth.users (id) on delete set null,
  escore_em      timestamptz,
  diet_id        uuid,
  kg_programado  numeric(12,2) check (kg_programado > 0),
  kg_sugerido    numeric(12,2) check (kg_sugerido > 0),
  n_animais      int check (n_animais >= 1),
  origem         text check (origem in ('regra', 'gestor')),
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, farm_id),
  unique (pen_id, data),
  foreign key (pen_id, farm_id) references public.feedlot_pens (id, farm_id) on delete cascade,
  foreign key (diet_id, farm_id) references public.diets (id, farm_id) on delete set null (diet_id)
);
create index feedlot_days_farm_data_idx on public.feedlot_days (farm_id, data);
create index feedlot_days_diet_idx on public.feedlot_days (diet_id);

create trigger feedlot_days_set_updated_at
  before update on public.feedlot_days
  for each row execute function public.set_updated_at();

-- Quem leu o escore e quando: sempre o próprio usuário, nunca o cliente.
create or replace function public.feedlot_days_track_escore()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.escore is null then
    new.escore_por := null;
    new.escore_em := null;
  elsif tg_op = 'INSERT' or new.escore is distinct from old.escore then
    new.escore_por := auth.uid();
    new.escore_em := now();
  else
    new.escore_por := old.escore_por;
    new.escore_em := old.escore_em;
  end if;
  return new;
end;
$$;

create trigger feedlot_days_track_escore
  before insert or update on public.feedlot_days
  for each row execute function public.feedlot_days_track_escore();

-- ---------------------------------------------------------------------------
-- Trato lançado por baia
-- ---------------------------------------------------------------------------
alter table public.feedings add column pen_id uuid;
alter table public.feedings add column trato_num smallint check (trato_num between 1 and 8);
alter table public.feedings
  add constraint feedings_pen_fk foreign key (pen_id, farm_id)
  references public.feedlot_pens (id, farm_id) on delete set null (pen_id);
create index feedings_pen_data_idx on public.feedings (pen_id, data);

-- ---------------------------------------------------------------------------
-- Tarefas do confinamento
-- ---------------------------------------------------------------------------
alter table public.tasks add column pen_id uuid;
alter table public.tasks add column trato_num smallint check (trato_num between 1 and 8);
alter table public.tasks add column diet_id uuid;
alter table public.tasks add column origem text
  check (origem in ('confinamento_trato', 'confinamento_fabricacao'));
alter table public.tasks
  add constraint tasks_pen_fk foreign key (pen_id, farm_id)
  references public.feedlot_pens (id, farm_id) on delete cascade;
alter table public.tasks
  add constraint tasks_diet_fk foreign key (diet_id, farm_id)
  references public.diets (id, farm_id) on delete set null (diet_id);
create index tasks_pen_idx on public.tasks (pen_id, data_prevista);
create index tasks_diet_idx on public.tasks (diet_id);

-- Trato lançado conclui a tarefa daquele trato; apagado, reabre.
create or replace function public.feedings_close_feedlot_task()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.pen_id is not null and old.trato_num is not null then
    if not exists (
      select 1 from public.feedings f
       where f.pen_id = old.pen_id and f.trato_num = old.trato_num and f.data = old.data and f.id <> old.id
    ) then
      update public.tasks set status = 'a_fazer'
       where farm_id = old.farm_id and pen_id = old.pen_id and trato_num = old.trato_num
         and data_prevista = old.data and origem = 'confinamento_trato' and status = 'feita';
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.pen_id is not null and new.trato_num is not null then
    update public.tasks set status = 'feita'
     where farm_id = new.farm_id and pen_id = new.pen_id and trato_num = new.trato_num
       and data_prevista = new.data and origem = 'confinamento_trato' and status <> 'feita';
  end if;
  return null;
end;
$$;

create trigger feedings_close_feedlot_task
  after insert or update or delete on public.feedings
  for each row execute function public.feedings_close_feedlot_task();

-- Gera as tarefas de um dia a partir do trato programado: uma por trato de
-- cada baia (para o tratador da baia) e uma ordem de fabricação por dieta
-- (para o responsável pela fabricação). Refaz as que ainda não foram feitas.
-- Roda com as permissões de quem chama (RLS vale); só dono e gerente.
create or replace function public.feedlot_generate_tasks(p_farm_id uuid, p_data date)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_pct numeric[];
  v_resp_fab uuid;
  v_n int := 0;
  v_qtd int;
  r record;
  i int;
  v_kg numeric;
  v_resto numeric;
begin
  if not public.has_farm_role(p_farm_id, array['dono', 'gerente']::public.farm_role[]) then
    raise exception 'Só o dono ou o gerente geram as tarefas do confinamento.' using errcode = '42501';
  end if;

  select s.tratos_pct, s.fabricacao_responsavel_id into v_pct, v_resp_fab
    from public.feedlot_settings s where s.farm_id = p_farm_id;
  v_pct := coalesce(v_pct, '{34,33,33}'::numeric[]);

  delete from public.tasks
   where farm_id = p_farm_id and data_prevista = p_data
     and origem in ('confinamento_trato', 'confinamento_fabricacao') and status <> 'feita';

  for r in
    select d.pen_id, d.kg_programado, d.n_animais, p.nome as baia, p.lot_id, p.responsavel_id,
           dt.nome as dieta, d.diet_id
      from public.feedlot_days d
      join public.feedlot_pens p on p.id = d.pen_id
      left join public.diets dt on dt.id = d.diet_id
     where d.farm_id = p_farm_id and d.data = p_data and d.kg_programado > 0 and p.ativo and p.lot_id is not null
     order by p.ordem, p.nome
  loop
    v_resto := r.kg_programado;
    for i in 1 .. cardinality(v_pct) loop
      -- O último trato fica com o que sobrar do arredondamento.
      v_kg := case when i = cardinality(v_pct) then v_resto else round(r.kg_programado * v_pct[i] / 100) end;
      v_resto := v_resto - v_kg;
      if exists (select 1 from public.tasks t
                  where t.farm_id = p_farm_id and t.pen_id = r.pen_id and t.trato_num = i
                    and t.data_prevista = p_data and t.origem = 'confinamento_trato') then
        continue; -- já feita
      end if;
      if exists (select 1 from public.feedings f
                  where f.pen_id = r.pen_id and f.trato_num = i and f.data = p_data) then
        continue; -- já lançado
      end if;
      insert into public.tasks (farm_id, titulo, descricao, data_prevista, responsavel_id, lot_id,
                                pen_id, trato_num, diet_id, origem)
      values (p_farm_id,
              format('%sº trato · %s · %s kg', i, r.baia, rtrim(translate(to_char(v_kg, 'FM999,999,990.##'), ',.', '.,'), ',')),
              concat_ws(' · ', coalesce(r.dieta, 'Sem dieta'), case when r.n_animais is not null then r.n_animais || ' cabeças' end),
              p_data, r.responsavel_id, r.lot_id, r.pen_id, i, r.diet_id, 'confinamento_trato');
      v_n := v_n + 1;
    end loop;
  end loop;

  for r in
    select d.diet_id, dt.nome as dieta, sum(d.kg_programado) as kg
      from public.feedlot_days d
      join public.feedlot_pens p on p.id = d.pen_id
      join public.diets dt on dt.id = d.diet_id
     where d.farm_id = p_farm_id and d.data = p_data and d.kg_programado > 0 and p.ativo and p.lot_id is not null
     group by d.diet_id, dt.nome
     order by dt.nome
  loop
    select count(*) into v_qtd from public.tasks t
     where t.farm_id = p_farm_id and t.data_prevista = p_data and t.diet_id = r.diet_id
       and t.origem = 'confinamento_fabricacao';
    if v_qtd > 0 then continue; end if;
    insert into public.tasks (farm_id, titulo, descricao, data_prevista, responsavel_id, diet_id, origem, prioridade)
    values (p_farm_id,
            format('Fabricar %s kg de %s', translate(to_char(round(r.kg), 'FM999,999,990'), ',', '.'), r.dieta),
            'Ordem de fabricação do trato do dia',
            p_data, v_resp_fab, r.diet_id, 'confinamento_fabricacao', 'alta');
    v_n := v_n + 1;
  end loop;

  return v_n;
end;
$$;

-- =============================================================================
-- RLS
-- =============================================================================
alter table public.feedlot_settings enable row level security;
alter table public.feedlot_pens     enable row level security;
alter table public.feedlot_days     enable row level security;

-- Mesmo padrão da migração de permissões por área (20261218060000): a área
-- "confinamento" decide quem vê e quem edita; parâmetros e apagar pedem
-- também dono ou gerente.
create policy feedlot_settings_select on public.feedlot_settings
  for select to authenticated using (public.pode(farm_id, '{confinamento}'::text[], 'ver'));
create policy feedlot_settings_insert on public.feedlot_settings
  for insert to authenticated
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
              and public.pode(farm_id, '{confinamento}'::text[], 'editar'));
create policy feedlot_settings_update on public.feedlot_settings
  for update to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
         and public.pode(farm_id, '{confinamento}'::text[], 'editar'))
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
              and public.pode(farm_id, '{confinamento}'::text[], 'editar'));

do $$
declare
  t text;
begin
  foreach t in array array['feedlot_pens', 'feedlot_days']
  loop
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated using (public.pode(farm_id, '{confinamento}'::text[], 'ver'))$p$, t);
    execute format($p$create policy %1$s_insert on public.%1$I for insert to authenticated with check (public.pode(farm_id, '{confinamento}'::text[], 'editar'))$p$, t);
    execute format($p$create policy %1$s_update on public.%1$I for update to authenticated using (public.pode(farm_id, '{confinamento}'::text[], 'editar')) with check (public.pode(farm_id, '{confinamento}'::text[], 'editar'))$p$, t);
    execute format($p$create policy %1$s_delete on public.%1$I for delete to authenticated using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]) and public.pode(farm_id, '{confinamento}'::text[], 'editar'))$p$, t);
  end loop;
end;
$$;

-- =============================================================================
-- Permissões
-- =============================================================================
revoke all on public.feedlot_settings, public.feedlot_pens, public.feedlot_days from anon, authenticated;
grant select, insert, update on public.feedlot_settings to authenticated;
grant select, insert, update, delete on public.feedlot_pens, public.feedlot_days to authenticated;

revoke execute on function public.feedlot_settings_validate()      from public, anon, authenticated;
revoke execute on function public.feedlot_pens_sync_lot()          from public, anon, authenticated;
revoke execute on function public.feedlot_days_track_escore()      from public, anon, authenticated;
revoke execute on function public.feedings_close_feedlot_task()    from public, anon, authenticated;
revoke execute on function public.feedlot_generate_tasks(uuid, date) from public, anon;
grant execute on function public.feedlot_generate_tasks(uuid, date) to authenticated;
