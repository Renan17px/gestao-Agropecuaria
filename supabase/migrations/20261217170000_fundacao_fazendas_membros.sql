-- =============================================================================
-- Fundação: perfis, fazendas, membros, funções de acesso e RLS
-- =============================================================================
-- Regras:
--   * O usuário só lê e escreve linhas de fazendas em que é membro.
--   * Apenas dono e gerente alteram membros.
--   * Gerente não cria, promove, altera nem remove dono; só dono mexe em dono.
--   * Toda fazenda tem pelo menos um dono (não dá para remover o último).
--   * Quem cria uma fazenda vira dono (via função create_farm).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Papéis
-- ---------------------------------------------------------------------------
create type public.farm_role as enum ('dono', 'gerente', 'vaqueiro');

-- ---------------------------------------------------------------------------
-- Perfis (nome de exibição dos usuários)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Fazendas
-- ---------------------------------------------------------------------------
create table public.farms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 120),
  city        text,
  state       char(2),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Membros
-- ---------------------------------------------------------------------------
create table public.farm_members (
  farm_id     uuid not null references public.farms (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.farm_role not null default 'vaqueiro',
  created_at  timestamptz not null default now(),
  primary key (farm_id, user_id)
);

create index farm_members_user_id_idx on public.farm_members (user_id);

-- ---------------------------------------------------------------------------
-- Funções de acesso (security definer para não cair em recursão de RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_farm_member(p_farm_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.farm_members m
    where m.farm_id = p_farm_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_farm_role(p_farm_id uuid, p_roles public.farm_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.farm_members m
    where m.farm_id = p_farm_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

-- Cria a fazenda e coloca quem chamou como dono, numa transação só.
create or replace function public.create_farm(p_name text, p_city text default null, p_state text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_farm_id uuid;
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;

  insert into public.farms (name, city, state, created_by)
  values (trim(p_name), nullif(trim(p_city), ''), nullif(upper(trim(p_state)), ''), v_uid)
  returning id into v_farm_id;

  insert into public.farm_members (farm_id, user_id, role)
  values (v_farm_id, v_uid, 'dono');

  return v_farm_id;
end;
$$;

-- Adiciona um usuário já cadastrado à fazenda pelo e-mail.
-- Só dono ou gerente; gerente não pode adicionar dono.
create or replace function public.add_farm_member_by_email(p_farm_id uuid, p_email text, p_role public.farm_role)
returns uuid
language plpgsql
security definer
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

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email));

  if v_user_id is null then
    raise exception 'nenhum usuário com esse e-mail; peça para a pessoa criar a conta primeiro'
      using errcode = 'P0002';
  end if;

  insert into public.farm_members (farm_id, user_id, role)
  values (p_farm_id, v_user_id, p_role)
  on conflict (farm_id, user_id) do nothing;

  return v_user_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger farms_set_updated_at
  before update on public.farms
  for each row execute function public.set_updated_at();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Cria o perfil quando um usuário se cadastra.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Impede que a fazenda fique sem dono (remoção ou rebaixamento do último dono).
-- Quando a própria fazenda está sendo apagada (cascade), deixa passar.
create or replace function public.ensure_farm_has_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'dono'
     and (tg_op = 'DELETE' or new.role <> 'dono')
     and exists (select 1 from public.farms f where f.id = old.farm_id)
     and not exists (
       select 1 from public.farm_members m
       where m.farm_id = old.farm_id
         and m.role = 'dono'
         and m.user_id <> old.user_id
     )
  then
    raise exception 'a fazenda precisa ter pelo menos um dono' using errcode = '23514';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger farm_members_keep_owner
  before update or delete on public.farm_members
  for each row execute function public.ensure_farm_has_owner();

-- farm_id e user_id de um vínculo não mudam; para trocar, remova e adicione.
create or replace function public.farm_members_immutable_keys()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.farm_id <> old.farm_id or new.user_id <> old.user_id then
    raise exception 'não é permitido trocar fazenda ou usuário de um vínculo' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger farm_members_immutable_keys
  before update on public.farm_members
  for each row execute function public.farm_members_immutable_keys();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.farms        enable row level security;
alter table public.farm_members enable row level security;

-- profiles: vejo o meu e o de quem divide fazenda comigo; edito só o meu.
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.farm_members other
      where other.user_id = profiles.id
        and public.is_farm_member(other.farm_id)
    )
  );

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- farms: membro lê; dono/gerente edita; só dono apaga.
-- Não há policy de insert: fazendas são criadas pela função create_farm.
create policy farms_select on public.farms
  for select to authenticated
  using (public.is_farm_member(id));

create policy farms_update on public.farms
  for update to authenticated
  using (public.has_farm_role(id, array['dono', 'gerente']::public.farm_role[]))
  with check (public.has_farm_role(id, array['dono', 'gerente']::public.farm_role[]));

create policy farms_delete on public.farms
  for delete to authenticated
  using (public.has_farm_role(id, array['dono']::public.farm_role[]));

-- farm_members: membro lê a lista da fazenda; dono/gerente altera;
-- linhas de dono (e dar papel de dono) só o dono mexe.
create policy farm_members_select on public.farm_members
  for select to authenticated
  using (public.is_farm_member(farm_id));

create policy farm_members_insert on public.farm_members
  for insert to authenticated
  with check (
    public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
    and (role <> 'dono' or public.has_farm_role(farm_id, array['dono']::public.farm_role[]))
  );

create policy farm_members_update on public.farm_members
  for update to authenticated
  using (
    public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
    and (role <> 'dono' or public.has_farm_role(farm_id, array['dono']::public.farm_role[]))
  )
  with check (
    public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
    and (role <> 'dono' or public.has_farm_role(farm_id, array['dono']::public.farm_role[]))
  );

create policy farm_members_delete on public.farm_members
  for delete to authenticated
  using (
    public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
    and (role <> 'dono' or public.has_farm_role(farm_id, array['dono']::public.farm_role[]))
  );

-- ---------------------------------------------------------------------------
-- Permissões: nada para anon; funções só para usuários logados.
-- O Supabase dá ALL (inclusive TRUNCATE, que ignora RLS) por padrão;
-- tiramos tudo e devolvemos só o necessário.
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.farms, public.farm_members from anon, authenticated;

grant select, update            on public.profiles     to authenticated;
grant select, update, delete    on public.farms        to authenticated;
grant select, insert, update, delete on public.farm_members to authenticated;

revoke execute on function public.is_farm_member(uuid)                                   from public, anon;
revoke execute on function public.has_farm_role(uuid, public.farm_role[])                 from public, anon;
revoke execute on function public.create_farm(text, text, text)                           from public, anon;
revoke execute on function public.add_farm_member_by_email(uuid, text, public.farm_role)  from public, anon;
revoke execute on function public.handle_new_user()                                       from public, anon, authenticated;
revoke execute on function public.ensure_farm_has_owner()                                 from public, anon, authenticated;

grant execute on function public.is_farm_member(uuid)                                  to authenticated;
grant execute on function public.has_farm_role(uuid, public.farm_role[])                to authenticated;
grant execute on function public.create_farm(text, text, text)                          to authenticated;
grant execute on function public.add_farm_member_by_email(uuid, text, public.farm_role) to authenticated;
