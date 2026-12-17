-- Troca "módulo" por "pasto" nas mensagens de erro que aparecem na tela
-- (pedido do renan, 17/12/2026). Só o texto das mensagens muda: nomes de
-- tabelas, colunas e funções continuam os mesmos (paddocks, save_paddock...).
-- As funções abaixo são cópias das de 20261217230000_modulo_nas_mensagens.sql com o texto novo.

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
    raise exception 'O pasto não tem polígono. Desenhe pelo menos três pontos.'
      using errcode = '22023';
  end if;

  if not extensions.st_isvalid(new.geom) then
    raise exception 'O contorno do pasto se cruza ou está incompleto. Mova os pontos para que as linhas não se cruzem.'
      using errcode = '22023';
  end if;

  v_area := round((extensions.st_area(new.geom::extensions.geography) / 10000.0)::numeric, 2);

  if v_area < 1 then
    raise exception 'O pasto tem % ha. A área mínima é 1 ha; aumente o contorno.',
      replace(v_area::text, '.', ',')
      using errcode = '22023';
  end if;

  new.area_ha := v_area;
  return new;
end;
$$;

create or replace function public.paddocks_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.farm_id <> old.farm_id then
    raise exception 'Um pasto não pode mudar de fazenda.' using errcode = '42501';
  end if;
  if extensions.st_asewkb(new.geom) = extensions.st_asewkb(old.geom) then
    new.area_ha := old.area_ha;
  end if;
  return new;
end;
$$;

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
    raise exception 'O pasto não tem polígono.' using errcode = '22023';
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
    raise exception 'Cada pasto precisa ser um único polígono (recebido: %).', lower(extensions.geometrytype(v_geom))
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
      raise exception 'Pasto não encontrado nesta fazenda.' using errcode = 'P0002';
    end if;
  end if;

  return v_id;
exception
  when unique_violation then
    raise exception 'Já existe um pasto chamado "%" nesta fazenda. Escolha outro nome.', trim(p_nome)
      using errcode = '23505';
end;
$$;
