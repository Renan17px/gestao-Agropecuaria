-- =============================================================================
-- Piquetes (paddocks) com geometria PostGIS
-- =============================================================================
-- Regras:
--   * Mesmo RLS das outras tabelas da fazenda: membro lê, cria e edita;
--     só dono e gerente apagam.
--   * O polígono é EPSG 4326 (lon/lat). O banco recusa polígono inválido
--     (autointerseção etc.) e área menor que 1 ha, com mensagem em português.
--   * area_ha é sempre calculada pelo banco (geografia, em hectares); o valor
--     enviado pelo cliente é ignorado.
--   * unique (id, farm_id) permite FK composta das outras tabelas
--     (lots, movements...) e impede apontar para piquete de outra fazenda.
--   * Ocupação (qual lote está no piquete) NÃO fica aqui: vem de lots.paddock_id.
-- =============================================================================

create extension if not exists postgis with schema extensions;

create table public.paddocks (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references public.farms (id) on delete cascade,
  nome        text not null check (length(trim(nome)) between 1 and 60),
  geom        extensions.geometry(Polygon, 4326) not null,
  area_ha     numeric(10, 2) not null default 0,
  tipo_capim  text check (tipo_capim is null or length(trim(tipo_capim)) between 1 and 60),
  -- Condição do pasto, não ocupação.
  status      text not null default 'ativo' check (status in ('ativo', 'em_reforma', 'inativo')),
  -- Piquetes criados pelo botão "Usar dados de exemplo" (podem ser apagados juntos).
  is_exemplo  boolean not null default false,
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint paddocks_id_farm_id_key unique (id, farm_id)
);

create index paddocks_farm_id_idx on public.paddocks (farm_id);
create index paddocks_geom_idx on public.paddocks using gist (geom);
-- Nome único por fazenda, sem diferenciar maiúsculas nem espaços nas pontas.
create unique index paddocks_farm_nome_uidx on public.paddocks (farm_id, lower(trim(nome)));

create trigger paddocks_set_updated_at
  before update on public.paddocks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Validação da geometria e cálculo da área
-- ---------------------------------------------------------------------------
create or replace function public.paddocks_validate_geom()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_area numeric;
begin
  new.geom := extensions.st_force2d(new.geom);

  if extensions.st_isempty(new.geom) then
    raise exception 'O piquete não tem polígono. Desenhe pelo menos três pontos.'
      using errcode = '22023';
  end if;

  if not extensions.st_isvalid(new.geom) then
    raise exception 'O contorno do piquete se cruza ou está incompleto. Mova os pontos para que as linhas não se cruzem.'
      using errcode = '22023';
  end if;

  v_area := round((extensions.st_area(new.geom::extensions.geography) / 10000.0)::numeric, 2);

  if v_area < 1 then
    raise exception 'O piquete tem % ha. A área mínima é 1 ha; aumente o contorno.',
      replace(v_area::text, '.', ',')
      using errcode = '22023';
  end if;

  new.area_ha := v_area;
  return new;
end;
$$;

create trigger paddocks_validate_geom
  before insert or update of geom on public.paddocks
  for each row execute function public.paddocks_validate_geom();

-- Impede trocar o piquete de fazenda e trava area_ha calculada.
create or replace function public.paddocks_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.farm_id <> old.farm_id then
    raise exception 'Um piquete não pode mudar de fazenda.' using errcode = '42501';
  end if;
  if extensions.st_asewkb(new.geom) = extensions.st_asewkb(old.geom) then
    new.area_ha := old.area_ha;
  end if;
  return new;
end;
$$;

create trigger paddocks_guard_update
  before update on public.paddocks
  for each row execute function public.paddocks_guard_update();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.paddocks enable row level security;

create policy paddocks_select on public.paddocks
  for select to authenticated
  using (public.is_farm_member(farm_id));

create policy paddocks_insert on public.paddocks
  for insert to authenticated
  with check (public.is_farm_member(farm_id));

create policy paddocks_update on public.paddocks
  for update to authenticated
  using (public.is_farm_member(farm_id))
  with check (public.is_farm_member(farm_id));

create policy paddocks_delete on public.paddocks
  for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

revoke all on public.paddocks from anon, authenticated;
grant select, insert, update, delete on public.paddocks to authenticated;

-- ---------------------------------------------------------------------------
-- Leitura em GeoJSON (o app não lida com WKB)
-- security_invoker: a visão respeita o RLS de quem consulta.
-- ---------------------------------------------------------------------------
create view public.paddocks_geo
with (security_invoker = true)
as
select
  p.id,
  p.farm_id,
  p.nome,
  p.area_ha,
  p.tipo_capim,
  p.status,
  p.is_exemplo,
  extensions.st_asgeojson(p.geom, 7)::jsonb as geometria,
  p.created_at,
  p.updated_at
from public.paddocks p;

revoke all on public.paddocks_geo from anon, authenticated;
grant select on public.paddocks_geo to authenticated;

-- ---------------------------------------------------------------------------
-- Gravação a partir de GeoJSON
-- security invoker: o RLS de paddocks vale normalmente.
-- p_id nulo cria; p_id preenchido atualiza.
-- ---------------------------------------------------------------------------
create or replace function public.save_paddock(
  p_farm_id     uuid,
  p_nome        text,
  p_geometria   jsonb,
  p_tipo_capim  text default null,
  p_status      text default 'ativo',
  p_id          uuid default null,
  p_is_exemplo  boolean default false
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_geom extensions.geometry;
  v_id   uuid;
begin
  if p_geometria is null then
    raise exception 'O piquete não tem polígono.' using errcode = '22023';
  end if;

  begin
    v_geom := extensions.st_setsrid(extensions.st_geomfromgeojson(p_geometria::text), 4326);
  exception when others then
    raise exception 'O arquivo ou desenho não tem um polígono GeoJSON válido.' using errcode = '22023';
  end;

  -- MultiPolygon com uma parte só (comum em KML exportado) vira Polygon.
  if extensions.geometrytype(v_geom) = 'MULTIPOLYGON' and extensions.st_numgeometries(v_geom) = 1 then
    v_geom := extensions.st_geometryn(v_geom, 1);
  end if;

  if extensions.geometrytype(v_geom) <> 'POLYGON' then
    raise exception 'Cada piquete precisa ser um único polígono (recebido: %).', lower(extensions.geometrytype(v_geom))
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.paddocks (farm_id, nome, geom, tipo_capim, status, is_exemplo)
    values (p_farm_id, trim(p_nome), v_geom, nullif(trim(p_tipo_capim), ''), coalesce(p_status, 'ativo'), coalesce(p_is_exemplo, false))
    returning id into v_id;
  else
    update public.paddocks
       set nome = trim(p_nome),
           geom = v_geom,
           tipo_capim = nullif(trim(p_tipo_capim), ''),
           status = coalesce(p_status, 'ativo')
     where id = p_id
       and farm_id = p_farm_id
    returning id into v_id;

    if v_id is null then
      raise exception 'Piquete não encontrado nesta fazenda.' using errcode = 'P0002';
    end if;
  end if;

  return v_id;
exception
  when unique_violation then
    raise exception 'Já existe um piquete chamado "%" nesta fazenda. Escolha outro nome.', trim(p_nome)
      using errcode = '23505';
end;
$$;

revoke execute on function public.save_paddock(uuid, text, jsonb, text, text, uuid, boolean) from public, anon;
grant execute on function public.save_paddock(uuid, text, jsonb, text, text, uuid, boolean) to authenticated;

revoke execute on function public.paddocks_validate_geom() from public, anon, authenticated;
revoke execute on function public.paddocks_guard_update() from public, anon, authenticated;
