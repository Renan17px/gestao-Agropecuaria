-- =============================================================================
-- Produtos para Pastos: estoque separado em "para animais" e "para Pastos",
-- e o uso de produto em cada Pasto (adubo, calcário, herbicida, semente...).
-- =============================================================================
-- Pedido do renan (19/12): na tela de Estoque, separar os produtos para
-- animais e para Pastos, e poder usar um produto em cada Pasto cadastrado,
-- com as mesmas regras dos produtos dos animais (só usa o que tem no estoque
-- e o saldo nunca fica negativo).
--
-- O que muda:
--   * stock_items.destino: 'animais' (padrão; todo item que já existe fica
--     aqui) ou 'pastos'. Categorias novas para Pastos: adubo, corretivo,
--     defensivo, semente.
--   * Tabela paddock_applications: cada uso de produto num Pasto. Como na
--     sanidade, o banco lança e refaz sozinho a saída no estoque
--     (stock_moves.paddock_application_id); o gatilho
--     stock_moves_saldo_nao_negativo continua barrando saldo negativo.
--   * Só aceita produto marcado "para Pastos".
--   * Permissões: quem vê/mexe em Estoque ou em Pastos vê/mexe nos usos;
--     apagar continua só de dono e gerente. Estoque passa a poder ler os
--     nomes dos Pastos, e Pastos passa a poder ler os itens e saldos.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Item de estoque: para animais ou para Pastos
-- ---------------------------------------------------------------------------
alter table public.stock_items
  add column destino text not null default 'animais'
  check (destino in ('animais', 'pastos'));

alter table public.stock_items drop constraint if exists stock_items_categoria_check;
alter table public.stock_items add constraint stock_items_categoria_check
  check (categoria in ('nutricao', 'sanidade', 'combustivel', 'manutencao', 'outros',
                       'adubo', 'corretivo', 'defensivo', 'semente'));

comment on column public.stock_items.destino is
  'animais | pastos. Itens para Pastos são usados em paddock_applications.';

-- ---------------------------------------------------------------------------
-- 2. Uso de produto num Pasto
-- ---------------------------------------------------------------------------
create table public.paddock_applications (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references public.farms (id) on delete cascade,
  paddock_id    uuid,
  pasto_nome    text not null default '',
  item_id       uuid not null,
  produto       text not null default '',
  data          date not null default current_date,
  tipo          text not null default 'adubacao'
                check (tipo in ('adubacao', 'calagem', 'herbicida', 'inseticida', 'semeadura', 'outro')),
  quantidade    numeric(14,3) not null check (quantidade > 0),
  area_ha       numeric(12,2) check (area_ha > 0),
  responsavel   text,
  observacao    text,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  editado_por   uuid references auth.users (id) on delete set null,
  editado_em    timestamptz,
  unique (id, farm_id),
  -- Apagar o Pasto não devolve o produto ao estoque: o uso fica, com o nome guardado.
  foreign key (paddock_id, farm_id) references public.paddocks (id, farm_id) on delete set null (paddock_id),
  -- Item com uso não pode ser apagado (a saída do estoque sumiria junto).
  foreign key (item_id, farm_id) references public.stock_items (id, farm_id) on delete restrict
);
create index paddock_applications_farm_data_idx on public.paddock_applications (farm_id, data desc);
create index paddock_applications_paddock_idx on public.paddock_applications (paddock_id, data desc);
create index paddock_applications_item_idx on public.paddock_applications (item_id);

create trigger paddock_applications_set_updated_at
  before update on public.paddock_applications
  for each row execute function public.set_updated_at();

create trigger autoria
  before insert or update on public.paddock_applications
  for each row execute function public.registrar_autoria();

-- Confere o produto e guarda os nomes (para o histórico não perder o Pasto
-- ou o produto se forem renomeados ou apagados).
create or replace function public.paddock_applications_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_destino text;
  v_nome    text;
  v_pasto   text;
begin
  select destino, nome into v_destino, v_nome
    from public.stock_items where id = new.item_id and farm_id = new.farm_id;
  if not found then
    raise exception 'Produto não encontrado no estoque desta fazenda.' using errcode = '23503';
  end if;
  if v_destino <> 'pastos' and (tg_op = 'INSERT' or new.item_id is distinct from old.item_id) then
    raise exception '% é um produto para animais. Nos Pastos só entram produtos marcados "para Pastos".', v_nome
      using errcode = '23514';
  end if;
  new.produto := v_nome;

  if new.paddock_id is not null then
    select nome into v_pasto from public.paddocks where id = new.paddock_id and farm_id = new.farm_id;
    if not found then
      raise exception 'Pasto não encontrado nesta fazenda.' using errcode = '23503';
    end if;
    new.pasto_nome := v_pasto;
  elsif tg_op = 'INSERT' then
    raise exception 'Escolha o Pasto.' using errcode = '23502';
  end if;
  return new;
end;
$$;

create trigger paddock_applications_validate
  before insert or update on public.paddock_applications
  for each row execute function public.paddock_applications_validate();

-- ---------------------------------------------------------------------------
-- 3. Baixa no estoque (igual à sanidade)
-- ---------------------------------------------------------------------------
alter table public.stock_moves add column paddock_application_id uuid;
alter table public.stock_moves
  add constraint stock_moves_paddock_application_fk
  foreign key (paddock_application_id, farm_id)
  references public.paddock_applications (id, farm_id) on delete cascade;
create index stock_moves_paddock_application_idx
  on public.stock_moves (paddock_application_id) where paddock_application_id is not null;

-- Security definer porque refaz a baixa quando o uso é editado (apagar
-- movimento de estoque é só para dono e gerente); a linha do uso já passou
-- pelo RLS e a baixa fica na mesma fazenda.
create or replace function public.paddock_applications_sync_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Mudança que não mexe na baixa (ex.: o Pasto foi apagado) não refaz nada.
  if tg_op = 'UPDATE'
     and new.item_id = old.item_id and new.quantidade = old.quantidade
     and new.data = old.data and new.pasto_nome = old.pasto_nome then
    return new;
  end if;
  delete from public.stock_moves where paddock_application_id = new.id;
  insert into public.stock_moves (farm_id, item_id, data, tipo, quantidade, paddock_application_id, observacao, created_by)
  values (new.farm_id, new.item_id, new.data, 'saida', new.quantidade, new.id,
          'Pasto ' || coalesce(nullif(new.pasto_nome, ''), '?'), new.created_by);
  return new;
end;
$$;

create trigger paddock_applications_sync_stock
  after insert or update on public.paddock_applications
  for each row execute function public.paddock_applications_sync_stock();

-- ---------------------------------------------------------------------------
-- 4. Permissões
-- ---------------------------------------------------------------------------
alter table public.paddock_applications enable row level security;

create policy paddock_applications_select on public.paddock_applications
  for select to authenticated using (public.pode(farm_id, '{estoque,pastos}'::text[], 'ver'));
create policy paddock_applications_insert on public.paddock_applications
  for insert to authenticated with check (public.pode(farm_id, '{estoque,pastos}'::text[], 'editar'));
create policy paddock_applications_update on public.paddock_applications
  for update to authenticated
  using (public.pode(farm_id, '{estoque,pastos}'::text[], 'editar'))
  with check (public.pode(farm_id, '{estoque,pastos}'::text[], 'editar'));
create policy paddock_applications_delete on public.paddock_applications
  for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[])
         and public.pode(farm_id, '{estoque,pastos}'::text[], 'editar'));

revoke all on public.paddock_applications from anon, authenticated;
grant select, insert, update, delete on public.paddock_applications to authenticated;

revoke execute on function public.paddock_applications_validate()   from public, anon, authenticated;
revoke execute on function public.paddock_applications_sync_stock() from public, anon, authenticated;

-- Quem está em Estoque precisa ler o nome dos Pastos; quem está em Pastos
-- precisa ler os itens e o saldo (a visão stock_balance soma stock_moves).
drop policy if exists paddocks_select on public.paddocks;
create policy paddocks_select on public.paddocks
  for select to authenticated
  using (public.pode(farm_id, '{pastos,rebanho,nutricao,confinamento,estoque}'::text[], 'ver'));

drop policy if exists stock_items_select on public.stock_items;
create policy stock_items_select on public.stock_items
  for select to authenticated
  using (public.pode(farm_id, '{estoque,manejo,nutricao,confinamento,pastos}'::text[], 'ver'));

drop policy if exists stock_moves_select on public.stock_moves;
create policy stock_moves_select on public.stock_moves
  for select to authenticated
  using (public.pode(farm_id, '{estoque,manejo,nutricao,confinamento,pastos}'::text[], 'ver'));

-- ---------------------------------------------------------------------------
-- 5. Levar item para outra fazenda: o destino recebe o item com o mesmo
--    "para animais / para Pastos". Igual à 20261218020000, só com destino.
-- ---------------------------------------------------------------------------
create or replace function public.transfer_stock(
  p_item_id       uuid,
  p_farm_destino  uuid,
  p_quantidade    numeric,
  p_data          date default current_date
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_item       public.stock_items;
  v_nome_dest  text;
  v_nome_orig  text;
  v_saldo      numeric;
  v_custo      numeric;
  v_dest       uuid;
  v_unid       text;
  v_transfer   uuid := gen_random_uuid();
begin
  select * into v_item from public.stock_items where id = p_item_id for update;
  if not found then
    raise exception 'Item de estoque não encontrado' using errcode = 'P0002';
  end if;
  v_nome_dest := public.transfer_check(v_item.farm_id, p_farm_destino);
  select name into v_nome_orig from public.farms where id = v_item.farm_id;

  if p_quantidade is null or p_quantidade <= 0 then
    raise exception 'Informe a quantidade' using errcode = '22023';
  end if;
  select saldo, custo_medio into v_saldo, v_custo from public.stock_balance where item_id = p_item_id;
  if p_quantidade > coalesce(v_saldo, 0) then
    raise exception 'Estoque insuficiente de %: há só % %', v_item.nome,
      replace(rtrim(rtrim(coalesce(v_saldo, 0)::text, '0'), '.'), '.', ','), v_item.unidade using errcode = '23514';
  end if;

  select id, unidade into v_dest, v_unid from public.stock_items
  where farm_id = p_farm_destino and lower(trim(nome)) = lower(trim(v_item.nome));
  if found then
    if v_unid <> v_item.unidade then
      raise exception '% em % está em %, não em %', v_item.nome, v_nome_dest, v_unid, v_item.unidade using errcode = '22023';
    end if;
  else
    insert into public.stock_items (farm_id, nome, categoria, destino, unidade, estoque_minimo, observacao)
    values (p_farm_destino, v_item.nome, v_item.categoria, v_item.destino, v_item.unidade, v_item.estoque_minimo, v_item.observacao)
    returning id into v_dest;
  end if;

  insert into public.stock_moves (farm_id, item_id, data, tipo, quantidade, observacao, transfer_id, outra_fazenda)
  values (v_item.farm_id, p_item_id, p_data, 'saida', p_quantidade, 'Transferência para ' || v_nome_dest, v_transfer, v_nome_dest);

  insert into public.stock_moves (farm_id, item_id, data, tipo, quantidade, valor_total, observacao, transfer_id, outra_fazenda)
  values (p_farm_destino, v_dest, p_data, 'entrada', p_quantidade,
          case when v_custo is not null then round(p_quantidade * v_custo, 2) end,
          'Transferência de ' || v_nome_orig, v_transfer, v_nome_orig);

  return v_dest;
end;
$$;
