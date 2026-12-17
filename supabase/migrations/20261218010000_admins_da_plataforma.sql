-- =============================================================================
-- Administradores da plataforma
-- =============================================================================
-- O cadastro público foi fechado: só o administrador cria contas, pela tela
-- "Usuários" do site. Quem é administrador fica nesta tabela, que ninguém lê
-- nem escreve pelo app (só a função is_platform_admin e o servidor).
--
-- Para tornar alguém administrador (no SQL Editor do Supabase):
--   insert into public.platform_admins (user_id)
--   select id from auth.users where email = 'email@da.pessoa';
-- =============================================================================

create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;

-- Quem chamou é administrador? Usada pelo site para mostrar o menu "Usuários".
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

revoke execute on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
