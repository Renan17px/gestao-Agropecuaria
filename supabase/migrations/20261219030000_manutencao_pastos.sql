-- =============================================================================
-- Manutenção de Pastos: o que já foi feito em cada Pasto e o que falta fazer.
-- =============================================================================
-- Pedido do renan (19/12): tela "Manutenção de Pastos" (abaixo de Rotação),
-- com o mapa em satélite normal só com os Pastos, o histórico completo de
-- cada Pasto e o que ainda resta fazer.
--
-- O que muda:
--   * Tabela paddock_maintenances: cada manutenção de um Pasto (roçada,
--     adubação, cerca, bebedouro, reforma...). "a_fazer" é o que falta fazer
--     (com data prevista); "feita" entra no histórico (com data feita, custo
--     e responsável); "cancelada" sai das duas listas.
--   * Repetir: ao marcar como feita uma manutenção com "repetir a cada N
--     meses", o banco agenda sozinho a próxima (uma só, mesmo se marcar e
--     desmarcar várias vezes).
--   * Apagar o Pasto mantém o histórico (paddock_id null, nome guardado).
--   * Produtos usados nos Pastos continuam em paddock_applications (com baixa
--     no estoque); a tela junta os dois no histórico.
--   * Permissões: área "pastos" (vê / vê e mexe); apagar só dono e gerente.
-- =============================================================================

create table public.paddock_maintenances (
  id             uuid primary key default gen_random_uuid(),
  farm_id        uuid not null references public.farms (id) on delete cascade,
  paddock_id     uuid,
  pasto_nome     text not null default '',
  tipo           text not null default 'outro'
                 check (tipo in ('rocada', 'adubacao', 'calagem', 'invasoras', 'pragas',
                                 'reforma', 'ressemeadura', 'cerca', 'agua', 'cocho',
                                 'aceiro', 'conservacao', 'outro')),
  titulo         text check (titulo is null or length(trim(titulo)) <= 160),
  status         text not null default 'a_fazer' check (status in ('a_fazer', 'feita', 'cancelada')),
  prioridade     text not null default 'normal' check (prioridade in ('normal', 'alta')),
  data_prevista  date,
  data_feita     date,
  area_ha        numeric(12,2) check (area_ha > 0),
  custo          numeric(14,2) check (custo >= 0),
  responsavel    text check (responsavel is null or length(responsavel) <= 120),
  observacao     text check (observacao is null or length(observacao) <= 2000),
  repetir_meses  smallint check (repetir_meses between 1 and 60),
  -- Manutenção feita que gerou esta (pela repetição).
  origem_id      uuid,
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  editado_por    uuid references auth.users (id) on delete set null,
  editado_em     timestamptz,
  unique (id, farm_id),
  check (status <> 'feita' or data_feita is not null),
  foreign key (paddock_id, farm_id) references public.paddocks (id, farm_id) on delete set null (paddock_id),
  foreign key (origem_id, farm_id) references public.paddock_maintenances (id, farm_id) on delete set null (origem_id)
);

create index paddock_maintenances_farm_status_idx on public.paddock_maintenances (farm_id, status, data_prevista);
create index paddock_maintenances_paddock_idx on public.paddock_maintenances (paddock_id, data_feita desc);
-- Uma repetição por manutenção feita.
create unique index paddock_maintenances_origem_uidx on public.paddock_maintenances (origem_id) where origem_id is not null;

comment on table public.paddock_maintenances is
  'Manutenções de cada Pasto: a_fazer (o que falta), feita (histórico), cancelada.';

create trigger paddock_maintenances_set_updated_at
  before update on public.paddock_maintenances
  for each row execute function public.set_updated_at();

create trigger autoria
  before insert or update on public.paddock_maintenances
  for each row execute function public.registrar_autoria();

-- Confere o Pasto e guarda o nome (o histórico não se perde se o Pasto for
-- renomeado ou apagado). Feita sem data vira feita hoje.
create or replace function public.paddock_maintenances_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_pasto text;
begin
  if new.paddock_id is not null then
    select nome into v_pasto from public.paddocks where id = new.paddock_id and farm_id = new.farm_id;
    if not found then
      raise exception 'Pasto não encontrado nesta fazenda.' using errcode = '23503';
    end if;
    new.pasto_nome := v_pasto;
  elsif tg_op = 'INSERT' then
    raise exception 'Escolha o Pasto.' using errcode = '23502';
  end if;
  if new.status = 'feita' and new.data_feita is null then
    new.data_feita := current_date;
  end if;
  if new.status = 'a_fazer' then
    new.data_feita := null;
  end if;
  new.titulo := nullif(trim(new.titulo), '');
  new.responsavel := nullif(trim(new.responsavel), '');
  new.observacao := nullif(trim(new.observacao), '');
  return new;
end;
$$;

create trigger paddock_maintenances_validate
  before insert or update on public.paddock_maintenances
  for each row execute function public.paddock_maintenances_validate();

-- Feita com "repetir a cada N meses": agenda a próxima (se ainda não agendou).
-- Roda com os direitos de quem marcou (precisa poder mexer em Pastos).
create or replace function public.paddock_maintenances_repetir()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'feita' and new.repetir_meses is not null and new.paddock_id is not null
     and (tg_op = 'INSERT' or old.status is distinct from 'feita')
     and not exists (select 1 from public.paddock_maintenances where origem_id = new.id) then
    insert into public.paddock_maintenances
      (farm_id, paddock_id, tipo, titulo, status, prioridade, data_prevista, area_ha,
       responsavel, observacao, repetir_meses, origem_id)
    values
      (new.farm_id, new.paddock_id, new.tipo, new.titulo, 'a_fazer', new.prioridade,
       (new.data_feita + make_interval(months => new.repetir_meses))::date, new.area_ha,
       new.responsavel, null, new.repetir_meses, new.id);
  end if;
  return new;
end;
$$;

create trigger paddock_maintenances_repetir
  after insert or update of status on public.paddock_maintenances
  for each row execute function public.paddock_maintenances_repetir();

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
alter table public.paddock_maintenances enable row level security;

create policy paddock_maintenances_select on public.paddock_maintenances
  for select to authenticated using (public.pode(farm_id, '{pastos}'::text[], 'ver'));
create policy paddock_maintenances_insert on public.paddock_maintenances
  for insert to authenticated with check (public.pode(farm_id, '{pastos}'::text[], 'editar'));
create policy paddock_maintenances_update on public.paddock_maintenances
  for update to authenticated
  using (public.pode(farm_id, '{pastos}'::text[], 'editar'))
  with check (public.pode(farm_id, '{pastos}'::text[], 'editar'));
create policy paddock_maintenances_delete on public.paddock_maintenances
  for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
         and public.pode(farm_id, '{pastos}'::text[], 'editar'));

revoke all on public.paddock_maintenances from anon, authenticated;
grant select, insert, update, delete on public.paddock_maintenances to authenticated;
revoke execute on function public.paddock_maintenances_validate() from public, anon, authenticated;
revoke execute on function public.paddock_maintenances_repetir()  from public, anon, authenticated;
