-- Manejo completo e baixa por morte ou perda (pedido do renan, 18/12).
--
--   1. Perdas e mortes: animal pode sair do rebanho como "morto" ou "perdido"
--      (sumiu, roubo), com causa e data. A causa fica em movements.causa (código)
--      e o detalhe em movements.motivo. Uma baixa lançada por engano pode ser
--      desfeita por dono ou gerente (undo_loss), e o animal volta ao rebanho.
--   2. Castração: registro por animal (um ou vários de uma vez). Marca o animal
--      como castrado e, se era touro, passa para boi. Apagar o registro desfaz.
--   3. Controle de sêmen: cadastro das doses por touro (botijão/caneca), entradas,
--      descartes e o uso, que sai sozinho quando a inseminação escolhe o sêmen.
--      Saldo de doses nunca fica negativo (mesma regra do estoque).
--
-- Todas as tabelas novas seguem o modelo: farm_id + RLS por is_farm_member;
-- apagar só dono e gerente.

-- =============================================================================
-- 1. Perdas e mortes
-- =============================================================================
alter table public.animals drop constraint animals_status_check;
alter table public.animals add constraint animals_status_check
  check (status in ('ativo', 'vendido', 'morto', 'perdido', 'transferido'));

alter table public.movements drop constraint movements_tipo_check;
alter table public.movements add constraint movements_tipo_check
  check (tipo in ('compra', 'nascimento', 'venda', 'morte', 'perda', 'troca_lote', 'troca_piquete', 'ajuste',
                  'transferencia_saida', 'transferencia_entrada'));

alter table public.movements add column causa text check (causa is null or length(causa) between 1 and 40);
create index movements_baixas_idx on public.movements (farm_id, data desc) where tipo in ('morte', 'perda');

-- register_exit ganha 'perda' e a causa. A assinatura muda, então a antiga sai.
drop function public.register_exit(uuid[], text, date, numeric, numeric, uuid, text, boolean);

create function public.register_exit(
  p_animal_ids        uuid[],
  p_tipo              text,
  p_data              date default current_date,
  p_valor_total       numeric default null,
  p_peso_total_kg     numeric default null,
  p_partner_id        uuid default null,
  p_motivo            text default null,
  p_lancar_financeiro boolean default false,
  p_causa             text default null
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
  if p_tipo not in ('venda', 'morte', 'perda') then
    raise exception 'tipo de saída inválido' using errcode = '22023';
  end if;
  if p_data > current_date then
    raise exception 'a data não pode ser no futuro' using errcode = '22023';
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

  insert into public.movements (farm_id, data, tipo, animal_id, lot_origem_id, paddock_origem_id, quantidade,
                                peso_total_kg, valor_total, partner_id, motivo, causa)
  select a.farm_id, p_data, p_tipo, a.id, a.lot_id, a.paddock_id, 1,
         case when p_peso_total_kg > 0 then round(p_peso_total_kg / v_n, 2) end,
         case when p_tipo = 'venda' and p_valor_total >= 0 then round(p_valor_total / v_n, 2) end,
         case when p_tipo = 'venda' then p_partner_id end,
         nullif(trim(p_motivo), ''),
         case when p_tipo <> 'venda' then nullif(trim(p_causa), '') end
  from public.animals a
  where a.id = any (p_animal_ids) and a.status = 'ativo';

  update public.animals
  set status = case p_tipo when 'venda' then 'vendido' when 'morte' then 'morto' else 'perdido' end,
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

revoke execute on function public.register_exit(uuid[], text, date, numeric, numeric, uuid, text, boolean, text) from public, anon;
grant execute on function public.register_exit(uuid[], text, date, numeric, numeric, uuid, text, boolean, text) to authenticated;

-- Cabeças sem brinco também podem sair como perda; a causa vai junto.
drop function public.adjust_lot_headcount(uuid, text, int, date, numeric, numeric, uuid, text, boolean);

create function public.adjust_lot_headcount(
  p_lot_id            uuid,
  p_tipo              text,
  p_quantidade        int,
  p_data              date default current_date,
  p_valor_total       numeric default null,
  p_peso_total_kg     numeric default null,
  p_partner_id        uuid default null,
  p_motivo            text default null,
  p_lancar_financeiro boolean default false,
  p_causa             text default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_lot   public.lots;
  v_sinal int;
begin
  if p_tipo not in ('compra', 'nascimento', 'venda', 'morte', 'perda', 'ajuste') then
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
                  when p_tipo in ('venda', 'morte', 'perda') then -1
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

  insert into public.movements (farm_id, data, tipo, lot_id, lot_origem_id, quantidade, peso_total_kg, valor_total, partner_id, motivo, causa)
  values (v_lot.farm_id, p_data, p_tipo,
          case when v_sinal > 0 then p_lot_id end,
          case when v_sinal < 0 then p_lot_id end,
          abs(p_quantidade),
          case when p_peso_total_kg > 0 then p_peso_total_kg end,
          case when p_valor_total >= 0 then p_valor_total end,
          p_partner_id, p_motivo,
          case when p_tipo in ('morte', 'perda') then nullif(trim(p_causa), '') end);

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

revoke execute on function public.adjust_lot_headcount(uuid, text, int, date, numeric, numeric, uuid, text, boolean, text) from public, anon;
grant execute on function public.adjust_lot_headcount(uuid, text, int, date, numeric, numeric, uuid, text, boolean, text) to authenticated;

-- Desfazer uma baixa por morte ou perda (lançada por engano, ou o animal perdido
-- foi achado). Só dono e gerente. Com brinco: o animal volta ao rebanho no lote
-- e Pasto que estava. Sem brinco: as cabeças voltam para o lote.
create function public.undo_loss(p_movement_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_mov public.movements;
begin
  select * into v_mov from public.movements where id = p_movement_id;
  if not found or v_mov.tipo not in ('morte', 'perda') then
    raise exception 'baixa não encontrada' using errcode = 'P0002';
  end if;
  if not public.has_farm_role(v_mov.farm_id, array['dono', 'gerente']::public.farm_role[]) then
    raise exception 'só o dono ou o gerente desfaz uma baixa' using errcode = '42501';
  end if;

  if v_mov.animal_id is not null then
    update public.animals
       set status = 'ativo', data_saida = null,
           lot_id = coalesce(v_mov.lot_origem_id, lot_id),
           paddock_id = coalesce(v_mov.paddock_origem_id, paddock_id)
     where id = v_mov.animal_id
       and status = case v_mov.tipo when 'morte' then 'morto' else 'perdido' end;
    if not found then
      raise exception 'o animal não está mais com essa baixa' using errcode = '22023';
    end if;
  elsif v_mov.lot_origem_id is not null then
    update public.lots set cabecas_sem_brinco = cabecas_sem_brinco + v_mov.quantidade
     where id = v_mov.lot_origem_id;
  end if;

  delete from public.movements where id = v_mov.id;
end;
$$;

revoke execute on function public.undo_loss(uuid) from public, anon;
grant execute on function public.undo_loss(uuid) to authenticated;

-- =============================================================================
-- 2. Castração
-- =============================================================================
alter table public.animals add column castrado boolean not null default false;

create table public.castrations (
  id                  uuid primary key default gen_random_uuid(),
  farm_id             uuid not null references public.farms (id) on delete cascade,
  animal_id           uuid not null,
  data                date not null default current_date,
  metodo              text not null default 'cirurgica'
                      check (metodo in ('cirurgica', 'burdizzo', 'anel', 'imunologica', 'outro')),
  responsavel         text,
  observacao          text,
  categoria_anterior  text,
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  unique (animal_id),
  foreign key (animal_id, farm_id) references public.animals (id, farm_id) on delete cascade
);
create index castrations_farm_data_idx on public.castrations (farm_id, data desc);

-- Só macho; marca castrado e touro vira boi.
create or replace function public.castrations_before()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_sexo char(1);
  v_cat  text;
  v_brinco text;
begin
  select sexo, categoria, brinco into v_sexo, v_cat, v_brinco from public.animals where id = new.animal_id;
  if v_sexo <> 'M' then
    raise exception 'castração só em macho (brinco %)', v_brinco using errcode = '23514';
  end if;
  new.categoria_anterior := v_cat;
  return new;
end;
$$;

create trigger castrations_before
  before insert on public.castrations
  for each row execute function public.castrations_before();

create or replace function public.castrations_sync_animal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.animals
       set castrado = true,
           categoria = case when categoria = 'touro' then 'boi' else categoria end
     where id = new.animal_id;
    return new;
  else
    update public.animals
       set castrado = false,
           categoria = case when categoria = 'boi' and old.categoria_anterior = 'touro' then 'touro' else categoria end
     where id = old.animal_id;
    return old;
  end if;
end;
$$;

create trigger castrations_sync_animal
  after insert or delete on public.castrations
  for each row execute function public.castrations_sync_animal();

-- =============================================================================
-- 3. Controle de sêmen
-- =============================================================================
create table public.semen (
  id           uuid primary key default gen_random_uuid(),
  farm_id      uuid not null references public.farms (id) on delete cascade,
  touro        text not null check (length(trim(touro)) between 1 and 80),
  raca         text,
  registro     text,
  partner_id   uuid,
  partida      text,
  botijao      text,
  caneca       text,
  valor_dose   numeric(12,2) check (valor_dose >= 0),
  ativo        boolean not null default true,
  observacao   text,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, farm_id),
  foreign key (partner_id, farm_id) references public.partners (id, farm_id) on delete set null (partner_id)
);
create index semen_farm_idx on public.semen (farm_id);
create index semen_partner_idx on public.semen (partner_id);

create trigger semen_set_updated_at before update on public.semen
  for each row execute function public.set_updated_at();

create table public.semen_moves (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references public.farms (id) on delete cascade,
  semen_id         uuid not null,
  data             date not null default current_date,
  tipo             text not null check (tipo in ('entrada', 'uso', 'descarte', 'ajuste')),
  doses            int not null check (doses <> 0),
  valor_total      numeric(14,2) check (valor_total >= 0),
  repro_event_id   uuid unique,
  observacao       text,
  created_by       uuid references auth.users (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  check (tipo = 'ajuste' or doses > 0),
  check (tipo = 'entrada' or valor_total is null),
  check ((tipo = 'uso') = (repro_event_id is not null)),
  foreign key (semen_id, farm_id) references public.semen (id, farm_id) on delete cascade
);
create index semen_moves_semen_idx on public.semen_moves (semen_id, data);
create index semen_moves_farm_idx on public.semen_moves (farm_id, data desc);

-- Inseminação aponta para o sêmen usado.
alter table public.repro_events add column semen_id uuid;
alter table public.repro_events
  add constraint repro_events_semen_fk foreign key (semen_id, farm_id)
  references public.semen (id, farm_id) on delete set null (semen_id);
create index repro_events_semen_idx on public.repro_events (semen_id);
alter table public.repro_events add constraint repro_events_semen_so_inseminacao
  check (semen_id is null or tipo = 'inseminacao');

alter table public.repro_events add constraint repro_events_id_farm_key unique (id, farm_id);
alter table public.semen_moves
  add constraint semen_moves_repro_fk foreign key (repro_event_id, farm_id)
  references public.repro_events (id, farm_id) on delete cascade;

-- A inseminação com sêmen escolhido gasta 1 dose. Security definer pelo mesmo
-- motivo do trato: editar a inseminação refaz o uso, e apagar movimento de
-- sêmen é só para dono e gerente. A linha da inseminação já passou pelo RLS.
create or replace function public.repro_events_sync_semen()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.semen_moves where repro_event_id = new.id;
  if new.tipo = 'inseminacao' and new.semen_id is not null then
    insert into public.semen_moves (farm_id, semen_id, data, tipo, doses, repro_event_id, created_by)
    values (new.farm_id, new.semen_id, new.data, 'uso', 1, new.id, new.created_by);
  end if;
  return new;
end;
$$;

create trigger repro_events_sync_semen
  after insert or update on public.repro_events
  for each row execute function public.repro_events_sync_semen();

-- Saldo de doses nunca negativo (como o estoque).
create or replace function public.semen_moves_saldo_nao_negativo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_delta int;
  v_saldo int;
  v_touro text;
begin
  foreach v_id in array array_remove(array[
    case when tg_op <> 'DELETE' then new.semen_id end,
    case when tg_op <> 'INSERT' then old.semen_id end
  ], null)
  loop
    v_delta := 0;
    if tg_op <> 'DELETE' and new.semen_id = v_id then
      v_delta := v_delta + case when new.tipo in ('uso', 'descarte') then -new.doses else new.doses end;
    end if;
    if tg_op <> 'INSERT' and old.semen_id = v_id then
      v_delta := v_delta - case when old.tipo in ('uso', 'descarte') then -old.doses else old.doses end;
    end if;
    continue when v_delta >= 0;

    select touro into v_touro from public.semen where id = v_id for update;
    continue when not found;

    select coalesce(sum(case when tipo in ('uso', 'descarte') then -doses else doses end), 0)
      into v_saldo from public.semen_moves where semen_id = v_id;

    if v_saldo < 0 then
      raise exception 'Sem doses de sêmen de % no botijão. Lance a entrada em Manejo, Controle de sêmen.', v_touro
        using errcode = 'P0001';
    end if;
  end loop;
  return null;
end;
$$;

create trigger semen_moves_saldo_nao_negativo
  after insert or update or delete on public.semen_moves
  for each row execute function public.semen_moves_saldo_nao_negativo();

create view public.semen_balance with (security_invoker = true) as
select
  s.id as semen_id,
  s.farm_id,
  coalesce(sum(case when m.tipo in ('uso', 'descarte') then -m.doses else m.doses end), 0)::int as saldo,
  coalesce(sum(m.doses) filter (where m.tipo = 'entrada'), 0)::int as entradas,
  coalesce(sum(m.doses) filter (where m.tipo = 'uso'), 0)::int as usadas,
  coalesce(sum(m.doses) filter (where m.tipo = 'descarte'), 0)::int as descartadas,
  max(m.data) filter (where m.tipo = 'uso') as ultimo_uso
from public.semen s
left join public.semen_moves m on m.semen_id = s.id
group by s.id, s.farm_id;

-- =============================================================================
-- RLS e permissões
-- =============================================================================
do $$
declare
  t text;
begin
  foreach t in array array['castrations', 'semen', 'semen_moves']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %1$s_select on public.%1$I for select to authenticated using (public.is_farm_member(farm_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check (public.is_farm_member(farm_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using (public.is_farm_member(farm_id)) with check (public.is_farm_member(farm_id))', t);
    execute format($p$create policy %1$s_delete on public.%1$I for delete to authenticated using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]))$p$, t);
  end loop;
end;
$$;

revoke all on public.castrations, public.semen, public.semen_moves, public.semen_balance from anon, authenticated;
grant select, insert, update, delete on public.castrations, public.semen, public.semen_moves to authenticated;
grant select on public.semen_balance to authenticated;

revoke execute on function public.castrations_before()               from public, anon, authenticated;
revoke execute on function public.castrations_sync_animal()          from public, anon, authenticated;
revoke execute on function public.repro_events_sync_semen()          from public, anon, authenticated;
revoke execute on function public.semen_moves_saldo_nao_negativo()   from public, anon, authenticated;
