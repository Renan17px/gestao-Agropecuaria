-- Permissões por área para cada pessoa da equipe.
--
-- O dono (e o gerente, para vaqueiros) escolhe, área por área, se a pessoa
-- não vê, só vê ou vê e mexe. Vale no banco (RLS), não só na tela.
--
-- farm_members.permissoes = {"rebanho": "editar", "financeiro": "nenhum", ...}
--   null ou área ausente  -> padrão do papel:
--     dono     -> editar em tudo (sempre; o dono não pode ser limitado)
--     gerente  -> editar em tudo
--     vaqueiro -> editar em tudo, menos financeiro e notas fiscais (nenhum)
--   Ou seja: quem já está na equipe continua exatamente como hoje.
--
-- Apagar continua sendo só do dono e do gerente (e só nas áreas em que
-- eles podem mexer). Notas fiscais e Configurações continuam só de dono e
-- gerente (guardam chave de API e certificado), mesmo que alguém marque.

-- ---------------------------------------------------------------------------
-- 1. Coluna e validação
-- ---------------------------------------------------------------------------
create or replace function public.permissao_areas()
returns text[]
language sql immutable
set search_path = ''
as $$
  select array['rebanho', 'manejo', 'pastos', 'nutricao', 'confinamento', 'estoque',
               'tarefas', 'financeiro', 'notas_fiscais', 'parceiros', 'relatorios']
$$;

create or replace function public.permissoes_validas(p jsonb)
returns boolean
language sql immutable
set search_path = ''
as $$
  select p is null or (
    jsonb_typeof(p) = 'object'
    and not exists (
      select 1 from jsonb_each(p) e
      where e.key <> all (public.permissao_areas())
         or jsonb_typeof(e.value) <> 'string'
         or (e.value #>> '{}') not in ('nenhum', 'ver', 'editar')
    )
  )
$$;

alter table public.farm_members add column if not exists permissoes jsonb;
alter table public.farm_members drop constraint if exists farm_members_permissoes_validas;
alter table public.farm_members
  add constraint farm_members_permissoes_validas check (public.permissoes_validas(permissoes));

comment on column public.farm_members.permissoes is
  'Por área: nenhum | ver | editar. Ausente = padrão do papel (ver nivel_permissao).';

-- ---------------------------------------------------------------------------
-- 2. Nível de uma pessoa numa área (0 nenhum, 1 ver, 2 editar)
-- ---------------------------------------------------------------------------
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
    when p_area in ('financeiro', 'notas_fiscais') then 0
    else 2
  end
$$;

-- Eu (auth.uid()) posso, nesta fazenda, ao menos p_nivel em ALGUMA das áreas?
create or replace function public.pode(p_farm_id uuid, p_areas text[], p_nivel text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.farm_members m
    cross join unnest(p_areas) a(area)
    where m.farm_id = p_farm_id
      and m.user_id = (select auth.uid())
      and public.nivel_permissao(m.role, m.permissoes, a.area)
          >= case p_nivel when 'editar' then 2 when 'ver' then 1 else 3 end
  )
$$;

revoke execute on function public.pode(uuid, text[], text) from public, anon;
grant execute on function public.pode(uuid, text[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Quem pode mudar as permissões de quem
--    Dono: de qualquer pessoa. Gerente: só de vaqueiros, e não as próprias.
-- ---------------------------------------------------------------------------
create or replace function public.farm_members_guard_permissoes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new; -- servidor / SQL do painel
  end if;
  if tg_op = 'UPDATE' and new.permissoes is not distinct from old.permissoes then
    return new;
  end if;
  if tg_op = 'INSERT' and new.permissoes is null then
    return new;
  end if;
  if public.has_farm_role(new.farm_id, array['dono']::public.farm_role[]) then
    return new;
  end if;
  if new.user_id = (select auth.uid()) then
    raise exception 'Você não pode mudar as suas próprias permissões.' using errcode = '42501';
  end if;
  if new.role <> 'vaqueiro' then
    raise exception 'Só o dono muda as permissões de um gerente.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists farm_members_guard_permissoes on public.farm_members;
create trigger farm_members_guard_permissoes
  before insert or update on public.farm_members
  for each row execute function public.farm_members_guard_permissoes();

-- Adicionar pessoa já com as permissões escolhidas.
drop function if exists public.add_farm_member_by_email(uuid, text, public.farm_role);

create or replace function public.add_farm_member_by_email(
  p_farm_id uuid, p_email text, p_role public.farm_role, p_permissoes jsonb default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if not public.has_farm_role(p_farm_id, array['dono', 'gerente']::public.farm_role[]) then
    raise exception 'sem permissão para alterar membros' using errcode = '42501';
  end if;

  if p_role = 'dono' and not public.has_farm_role(p_farm_id, array['dono']::public.farm_role[]) then
    raise exception 'apenas o dono pode adicionar outro dono' using errcode = '42501';
  end if;

  if p_permissoes is not null and p_role = 'gerente'
     and not public.has_farm_role(p_farm_id, array['dono']::public.farm_role[]) then
    raise exception 'Só o dono escolhe as permissões de um gerente.' using errcode = '42501';
  end if;

  if not public.permissoes_validas(p_permissoes) then
    raise exception 'Permissões inválidas.' using errcode = '22023';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email));

  if v_user_id is null then
    raise exception 'nenhum usuário com esse e-mail; peça para a pessoa criar a conta primeiro'
      using errcode = 'P0002';
  end if;

  insert into public.farm_members (farm_id, user_id, role, permissoes)
  values (p_farm_id, v_user_id, p_role, case when p_role = 'dono' then null else p_permissoes end)
  on conflict (farm_id, user_id) do nothing;

  return v_user_id;
end;
$$;

revoke execute on function public.add_farm_member_by_email(uuid, text, public.farm_role, jsonb) from public, anon;
grant execute on function public.add_farm_member_by_email(uuid, text, public.farm_role, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Políticas das tabelas por área
--    ver    = SELECT
--    editar = INSERT e UPDATE
--    apagar = DELETE: dono/gerente E editar na área
--    Tabelas de cadastro (animais, lotes, pastos, itens de estoque, dietas,
--    parceiros) podem ser LIDAS por quem vê uma área que mostra o nome delas.
-- ---------------------------------------------------------------------------
do $$
declare
  -- tabela | ver | inserir | alterar | apagar | escrita só de gestor
  r record;
  v_ver text;
  v_ins text;
  v_upd text;
  v_del text;
  gestor constant text := 'public.has_farm_role(farm_id, array[''dono'', ''gerente'']::public.farm_role[])';
begin
  for r in
    select * from (values
      ('animals',       '{rebanho,manejo,pastos,nutricao,confinamento}', '{rebanho}',                   '{rebanho,manejo,pastos,confinamento}', '{rebanho}',            false),
      ('lots',          '{rebanho,manejo,pastos,nutricao,confinamento}', '{rebanho,confinamento}',      '{rebanho,manejo,pastos,confinamento}', '{rebanho}',            false),
      ('weighings',     '{rebanho,manejo,pastos,nutricao,confinamento}', '{rebanho,confinamento}',      '{rebanho,confinamento}',               '{rebanho,confinamento}', false),
      ('movements',     '{rebanho,pastos,confinamento}',                 '{rebanho,pastos,confinamento}', '{rebanho,pastos,confinamento}',      '{rebanho}',            false),
      ('health_events', '{manejo}',                                      '{manejo}',                    '{manejo}',                             '{manejo}',             false),
      ('repro_events',  '{manejo}',                                      '{manejo}',                    '{manejo}',                             '{manejo}',             false),
      ('castrations',   '{manejo}',                                      '{manejo}',                    '{manejo}',                             '{manejo}',             false),
      ('semen',         '{manejo}',                                      '{manejo}',                    '{manejo}',                             '{manejo}',             false),
      ('semen_moves',   '{manejo}',                                      '{manejo}',                    '{manejo}',                             '{manejo}',             false),
      ('paddocks',      '{pastos,rebanho,nutricao,confinamento}',        '{pastos}',                    '{pastos}',                             '{pastos}',             false),
      ('rotation_plans','{pastos}',                                      '{pastos}',                    '{pastos}',                             '{pastos}',             false),
      ('forage_samples','{pastos}',                                      '{pastos}',                    '{pastos}',                             '{pastos}',             false),
      ('rule_config',   '{pastos}',                                      '{pastos}',                    '{pastos}',                             '{pastos}',             true),
      ('diets',         '{nutricao,confinamento}',                       '{nutricao,confinamento}',     '{nutricao,confinamento}',              '{nutricao,confinamento}', false),
      ('diet_items',    '{nutricao,confinamento}',                       '{nutricao,confinamento}',     '{nutricao,confinamento}',              '{nutricao,confinamento}', false),
      ('feedings',      '{nutricao,confinamento}',                       '{nutricao,confinamento}',     '{nutricao,confinamento}',              '{nutricao,confinamento}', false),
      ('feedlot_pens',  '{confinamento}',                                '{confinamento}',              '{confinamento}',                       '{confinamento}',       false),
      ('feedlot_days',  '{confinamento}',                                '{confinamento}',              '{confinamento}',                       '{confinamento}',       false),
      ('feedlot_settings','{confinamento}',                              '{confinamento}',              '{confinamento}',                       null,                   true),
      ('stock_items',   '{estoque,manejo,nutricao,confinamento}',        '{estoque}',                   '{estoque}',                            '{estoque}',            false),
      ('stock_moves',   '{estoque,manejo,nutricao,confinamento}',        '{estoque}',                   '{estoque}',                            '{estoque}',            false),
      ('tasks',         '{tarefas,nutricao,confinamento}',               '{tarefas,nutricao,confinamento}', '{tarefas,nutricao,confinamento}',  '{tarefas,confinamento}', false),
      ('transactions',  '{financeiro}',                                  '{financeiro}',                '{financeiro}',                         '{financeiro}',         false),
      ('bank_accounts', '{financeiro}',                                  '{financeiro}',                '{financeiro}',                         '{financeiro}',         false),
      ('partners',      '{parceiros,rebanho,financeiro,notas_fiscais}',  '{parceiros,rebanho,financeiro}', '{parceiros,rebanho,financeiro}',    '{parceiros}',          false)
    ) as t(tabela, ver, ins, upd, del, so_gestor)
  loop
    -- Confinamento pode ainda não existir neste banco.
    if to_regclass('public.' || r.tabela) is null then
      raise notice 'pulando % (não existe)', r.tabela;
      continue;
    end if;

    v_ver := format('public.pode(farm_id, %L::text[], ''ver'')', r.ver);
    v_ins := format('public.pode(farm_id, %L::text[], ''editar'')', r.ins);
    v_upd := format('public.pode(farm_id, %L::text[], ''editar'')', r.upd);
    if r.so_gestor then
      v_ins := gestor || ' and ' || v_ins;
      v_upd := gestor || ' and ' || v_upd;
    end if;

    execute format('drop policy if exists %I on public.%I', r.tabela || '_select', r.tabela);
    execute format('create policy %I on public.%I for select to authenticated using (%s)',
                   r.tabela || '_select', r.tabela, v_ver);

    execute format('drop policy if exists %I on public.%I', r.tabela || '_insert', r.tabela);
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)',
                   r.tabela || '_insert', r.tabela, v_ins);

    execute format('drop policy if exists %I on public.%I', r.tabela || '_update', r.tabela);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)',
                   r.tabela || '_update', r.tabela, v_upd, v_upd);

    execute format('drop policy if exists %I on public.%I', r.tabela || '_delete', r.tabela);
    if r.del is not null then
      execute format('create policy %I on public.%I for delete to authenticated using (%s and %s)',
                     r.tabela || '_delete', r.tabela, gestor,
                     format('public.pode(farm_id, %L::text[], ''editar'')', r.del));
    end if;
  end loop;
end $$;

-- Calibração da massa: só leitura (o banco calcula sozinho).
drop policy if exists forage_calibrations_select on public.forage_calibrations;
create policy forage_calibrations_select on public.forage_calibrations
  for select to authenticated using (public.pode(farm_id, '{pastos}'::text[], 'ver'));

-- Notas fiscais: continuam só de dono/gerente, e agora o dono pode tirar do gerente.
do $$
declare
  t text;
  v text := 'public.has_farm_role(farm_id, array[''dono'', ''gerente'']::public.farm_role[]) and public.pode(farm_id, ''{notas_fiscais}''::text[], ''ver'')';
begin
  foreach t in array array['fiscal_owners', 'fiscal_invoices', 'fiscal_emissions', 'fiscal_emission_settings'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (%s)', t || '_select', t, v);
  end loop;
  if to_regclass('public.fiscal_invoices') is not null then
    drop policy if exists fiscal_invoices_delete on public.fiscal_invoices;
    create policy fiscal_invoices_delete on public.fiscal_invoices
      for delete to authenticated
      using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
             and public.pode(farm_id, '{notas_fiscais}'::text[], 'editar'));
  end if;
end $$;

create or replace function public.fiscal_owner_key_info(p_farm_id uuid)
returns table (owner_id uuid, sufixo text, updated_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select k.owner_id, k.sufixo, k.updated_at
  from public.fiscal_owner_keys k
  join public.fiscal_owners o on o.id = k.owner_id
  where o.farm_id = p_farm_id
    and public.has_farm_role(p_farm_id, array['dono','gerente']::public.farm_role[])
    and public.pode(p_farm_id, '{notas_fiscais}'::text[], 'ver');
$$;
