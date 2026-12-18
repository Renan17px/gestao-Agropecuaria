-- Financeiro do transporte: lançamentos manuais de entrada e saída, pagos ou
-- futuros (contas a pagar e a receber). Fretes, abastecimentos e gastos do
-- caminhão entram no financeiro sozinhos pelo app; aqui fica o resto
-- (parcela do caminhão, IPVA, seguro, salários, impostos, entradas avulsas).
create table public.frete_lancamentos (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references public.farms (id) on delete cascade,
  tipo          text not null check (tipo in ('entrada', 'saida')),
  categoria     text not null check (length(trim(categoria)) > 0),
  descricao     text not null default '' check (char_length(descricao) <= 200),
  valor         numeric(12,2) not null check (valor > 0),
  vencimento    date not null,
  pago_em       date,                -- null = ainda não pago/recebido
  caminhao_id   uuid,
  motorista_id  uuid,
  grupo         uuid,                -- parcelas lançadas juntas
  parcela       int check (parcela >= 1),
  parcelas      int check (parcelas >= 1 and parcelas <= 120),
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  editado_por   uuid references auth.users (id) on delete set null,
  editado_em    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (caminhao_id, farm_id) references public.frete_caminhoes (id, farm_id) on delete set null (caminhao_id),
  foreign key (motorista_id, farm_id) references public.frete_motoristas (id, farm_id) on delete set null (motorista_id)
);
create index frete_lancamentos_farm_venc_idx on public.frete_lancamentos (farm_id, vencimento);
create index frete_lancamentos_farm_pago_idx on public.frete_lancamentos (farm_id, pago_em);
create index frete_lancamentos_caminhao_idx on public.frete_lancamentos (farm_id, caminhao_id);
create index frete_lancamentos_grupo_idx on public.frete_lancamentos (grupo);

create trigger frete_lancamentos_set_updated_at before update on public.frete_lancamentos
  for each row execute function public.set_updated_at();
create trigger autoria before insert or update on public.frete_lancamentos
  for each row execute function public.registrar_autoria();

alter table public.frete_lancamentos enable row level security;
create policy frete_lancamentos_select on public.frete_lancamentos for select to authenticated
  using (public.pode(farm_id, '{frete}'::text[], 'ver'));
create policy frete_lancamentos_insert on public.frete_lancamentos for insert to authenticated
  with check (public.pode(farm_id, '{frete}'::text[], 'editar'));
create policy frete_lancamentos_update on public.frete_lancamentos for update to authenticated
  using (public.pode(farm_id, '{frete}'::text[], 'editar'))
  with check (public.pode(farm_id, '{frete}'::text[], 'editar'));
create policy frete_lancamentos_delete on public.frete_lancamentos for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
         and public.pode(farm_id, '{frete}'::text[], 'editar'));
revoke all on public.frete_lancamentos from anon;
grant select, insert, update, delete on public.frete_lancamentos to authenticated;
