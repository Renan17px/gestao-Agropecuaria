-- Tabelas de mentira para supabase/tests/quem_fez.sql (veja as instruções lá).
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
grant usage on schema public, auth to authenticated;
grant execute on function auth.uid() to authenticated;
do $$ declare t text; begin
foreach t in array array['animals','bank_accounts','castrations','diets','feedings','feedlot_days','feedlot_pens','fiscal_emissions','forage_samples','health_events','lots','movements','paddocks','partners','repro_events','rotation_plans','semen','semen_moves','stock_items','stock_moves','tasks','transactions','weighings'] loop
  execute format('create table public.%I (id serial primary key, x int, ref int, created_by uuid references auth.users(id) default auth.uid(), updated_at timestamptz not null default now())', t);
  execute format('grant all on public.%I to authenticated', t);
  execute format('grant usage on sequence public.%I_id_seq to authenticated', t);
end loop; end $$;
-- cascata: atualizar weighings atualiza animals
create function public.cascata() returns trigger language plpgsql as $$ begin update public.animals set x = new.x where id = new.ref; return new; end $$;
create trigger cascata after update on public.weighings for each row execute function public.cascata();
create function public.transfer_animals(p uuid[], a uuid, b uuid, d date) returns int language plpgsql set search_path = '' as $$
begin insert into public.weighings (x, created_by) values (99, a); return 1; end $$;
create function public.transfer_lot(p uuid, a uuid, b uuid, d date) returns uuid language sql as $$ select null::uuid $$;
grant execute on all functions in schema public to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b1'),('00000000-0000-0000-0000-0000000000c1');
