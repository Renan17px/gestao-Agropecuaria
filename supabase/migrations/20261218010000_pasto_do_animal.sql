-- Pasto do animal independente do lote.
--
-- Antes o Pasto do animal era sempre o Pasto do lote dele. Agora cada animal
-- tem o seu (animals.paddock_id):
--   * trocar o animal de lote (move_animals) NÃO muda o Pasto dele;
--   * trocar o animal de Pasto (move_animals_paddock, nova) NÃO muda o lote;
--   * mudar o lote inteiro de Pasto (move_lot) leva junto os animais do lote
--     que estavam no Pasto antigo do lote; quem tinha sido separado fica onde está;
--   * animal novo entra no Pasto do lote, se nenhum Pasto vier informado.
-- As cabeças sem brinco continuam no Pasto do lote.
-- A visão paddock_occupancy soma, por Pasto, os animais que estão nele.

alter table public.animals add column paddock_id uuid;
alter table public.animals
  add constraint animals_paddock_fk foreign key (paddock_id, farm_id)
  references public.paddocks (id, farm_id) on delete set null (paddock_id);
create index animals_paddock_id_idx on public.animals (paddock_id);

-- Hoje todo animal está no Pasto do lote.
update public.animals a
   set paddock_id = l.paddock_id
  from public.lots l
 where l.id = a.lot_id and l.paddock_id is not null;

-- Animal novo: sem Pasto informado, entra no Pasto do lote.
create or replace function public.animals_default_paddock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.paddock_id is null and new.lot_id is not null then
    select l.paddock_id into new.paddock_id from public.lots l where l.id = new.lot_id;
  end if;
  return new;
end;
$$;

create trigger animals_default_paddock
  before insert on public.animals
  for each row execute function public.animals_default_paddock();

-- Troca animais de Pasto (ou tira de Pasto, com p_paddock_id nulo) sem mexer no lote.
-- A movimentação fica por animal, sem lot_id, para não ser lida como troca do lote.
create or replace function public.move_animals_paddock(p_animal_ids uuid[], p_paddock_id uuid, p_data date default current_date)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_count int;
begin
  with moved as (
    select a.id, a.farm_id, a.paddock_id as origem
    from public.animals a
    where a.id = any (p_animal_ids)
      and a.status = 'ativo'
      and a.paddock_id is distinct from p_paddock_id
    for update
  ), upd as (
    update public.animals a set paddock_id = p_paddock_id
    from moved m where a.id = m.id
    returning a.id
  )
  insert into public.movements (farm_id, data, tipo, animal_id, paddock_origem_id, paddock_destino_id, quantidade)
  select m.farm_id, p_data, 'troca_piquete', m.id, m.origem, p_paddock_id, 1
  from moved m join upd u on u.id = m.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Lote muda de Pasto: os animais dele que estavam no Pasto antigo vão junto.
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

  update public.animals
     set paddock_id = p_paddock_id
   where lot_id = p_lot_id
     and status = 'ativo'
     and paddock_id is not distinct from v_lot.paddock_id;

  insert into public.movements (farm_id, data, tipo, lot_id, paddock_origem_id, paddock_destino_id, quantidade)
  values (v_lot.farm_id, p_data, 'troca_piquete', p_lot_id, v_lot.paddock_id, p_paddock_id,
          greatest(1, v_lot.cabecas_sem_brinco
                      + (select count(*) from public.animals a
                          where a.lot_id = p_lot_id and a.status = 'ativo' and a.paddock_id is not distinct from p_paddock_id)));
end;
$$;

revoke execute on function public.animals_default_paddock() from public, anon, authenticated;
revoke execute on function public.move_animals_paddock(uuid[], uuid, date) from public, anon;
grant execute on function public.move_animals_paddock(uuid[], uuid, date) to authenticated;

-- Ocupação de cada Pasto: animais com brinco que estão nele + cabeças sem brinco
-- dos lotes que estão nele. Peso pelo último peso do animal (ou o de entrada) e,
-- nas cabeças sem brinco, pela última amostra do lote (ou o peso médio informado).
create view public.paddock_occupancy with (security_invoker = true) as
with ult_animal as (
  select distinct on (w.animal_id) w.animal_id, w.peso_kg
  from public.weighings w
  where w.animal_id is not null
  order by w.animal_id, w.data desc, w.created_at desc
), ult_amostra as (
  select distinct on (w.lot_id) w.lot_id, w.peso_kg
  from public.weighings w
  where w.lot_id is not null
  order by w.lot_id, w.data desc, w.created_at desc
), ident as (
  select a.paddock_id, count(*)::int as n, sum(coalesce(u.peso_kg, a.peso_entrada_kg)) as peso
  from public.animals a
  left join ult_animal u on u.animal_id = a.id
  where a.status = 'ativo' and a.paddock_id is not null
  group by a.paddock_id
), sem_brinco as (
  select l.paddock_id, sum(l.cabecas_sem_brinco)::int as n,
         sum(l.cabecas_sem_brinco * coalesce(s.peso_kg, l.peso_medio_sem_brinco_kg)) as peso
  from public.lots l
  left join ult_amostra s on s.lot_id = l.id
  where l.ativo and l.paddock_id is not null and l.cabecas_sem_brinco > 0
  group by l.paddock_id
)
select
  p.id as paddock_id,
  p.farm_id,
  coalesce(i.n, 0) as animais_identificados,
  coalesce(sb.n, 0) as cabecas_sem_brinco,
  (coalesce(i.n, 0) + coalesce(sb.n, 0))::int as cabecas,
  round(coalesce(i.peso, 0) + coalesce(sb.peso, 0), 1) as peso_total_kg
from public.paddocks p
left join ident i on i.paddock_id = p.id
left join sem_brinco sb on sb.paddock_id = p.id;

revoke all on public.paddock_occupancy from anon, authenticated;
grant select on public.paddock_occupancy to authenticated;
