-- Levar registros de uma fazenda para outra do mesmo usuário.
--
-- Regra do renan (17/12): a fazenda de origem GUARDA o registro como
-- "transferido" (os relatórios passados dela continuam certos) e a fazenda de
-- destino recebe uma cópia com o histórico. O financeiro fica onde foi lançado.
--
--   * transfer_animals: animal sai da origem (status 'transferido', movimentação
--     'transferencia_saida') e entra no destino (origem 'transferido',
--     movimentação 'transferencia_entrada') com pesagens, sanidade e reprodução
--     copiadas. Entra no lote escolhido do destino e no Pasto desse lote.
--     Se o destino tem um registro antigo do mesmo brinco que tinha saído de lá
--     transferido, esse registro volta a ficar ativo (o boi foi e voltou).
--   * transfer_lot: o lote inteiro (animais com brinco e cabeças sem brinco)
--     vai para um lote do destino (o de mesmo nome, ou um novo); o lote da
--     origem sai do Pasto e fica encerrado.
--   * transfer_stock: saída na origem e entrada no destino, com o custo médio.
--   * transfer_diet / transfer_partner: copiam a dieta (com ingredientes) e o
--     parceiro para o destino; o original continua na origem.
--
-- Só dono ou gerente nas DUAS fazendas pode transferir. As funções rodam com a
-- permissão de quem chama: o RLS vale normalmente.
-- Movimentações das duas pontas ficam ligadas por transfer_id.

-- ---------------------------------------------------------------------------
-- Novos valores
-- ---------------------------------------------------------------------------
alter table public.animals drop constraint animals_status_check;
alter table public.animals add constraint animals_status_check
  check (status in ('ativo', 'vendido', 'morto', 'transferido'));

alter table public.animals drop constraint animals_origem_check;
alter table public.animals add constraint animals_origem_check
  check (origem in ('nascido', 'comprado', 'outro', 'transferido'));

alter table public.movements drop constraint movements_tipo_check;
alter table public.movements add constraint movements_tipo_check
  check (tipo in ('compra', 'nascimento', 'venda', 'morte', 'troca_lote', 'troca_piquete', 'ajuste',
                  'transferencia_saida', 'transferencia_entrada'));

alter table public.movements   add column transfer_id uuid, add column outra_fazenda text;
alter table public.stock_moves add column transfer_id uuid, add column outra_fazenda text;
create index movements_transfer_id_idx   on public.movements (transfer_id)   where transfer_id is not null;
create index stock_moves_transfer_id_idx on public.stock_moves (transfer_id) where transfer_id is not null;

-- Animal que chega transferido gera 'transferencia_entrada' (sem valor de compra).
create or replace function public.animals_log_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.movements (farm_id, data, tipo, animal_id, lot_id, quantidade, peso_total_kg, valor_total, created_by)
  values (new.farm_id, new.data_entrada,
          case new.origem when 'nascido' then 'nascimento' when 'comprado' then 'compra'
                          when 'transferido' then 'transferencia_entrada' else 'ajuste' end,
          new.id, new.lot_id, 1, new.peso_entrada_kg,
          case when new.origem = 'transferido' then null else new.valor_compra end,
          new.created_by);
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Conferência comum: duas fazendas diferentes, dono ou gerente nas duas.
-- Devolve o nome da fazenda de destino.
-- ---------------------------------------------------------------------------
create or replace function public.transfer_check(p_origem uuid, p_destino uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_nome text;
begin
  if p_destino is null or p_origem = p_destino then
    raise exception 'Escolha outra fazenda de destino' using errcode = '22023';
  end if;
  if not public.has_farm_role(p_origem, array['dono', 'gerente']::public.farm_role[])
     or not public.has_farm_role(p_destino, array['dono', 'gerente']::public.farm_role[]) then
    raise exception 'Só quem é dono ou gerente das duas fazendas pode transferir' using errcode = '42501';
  end if;
  select name into v_nome from public.farms where id = p_destino;
  return v_nome;
end;
$$;

-- ---------------------------------------------------------------------------
-- Animais
-- ---------------------------------------------------------------------------
create or replace function public.transfer_animals(
  p_animal_ids    uuid[],
  p_farm_destino  uuid,
  p_lot_destino   uuid default null,
  p_data          date default current_date
)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_origem     uuid;
  v_n          int;
  v_nome_dest  text;
  v_nome_orig  text;
  v_transfer   uuid := gen_random_uuid();
  v_conflito   text;
  v_paddock    uuid;
  v_map        jsonb := '{}'::jsonb;
  v_novo       uuid;
  v_desde_lote date;
  r            record;
begin
  select count(*), min(farm_id::text)::uuid into v_n, v_origem
  from public.animals where id = any (p_animal_ids) and status = 'ativo';
  if v_n = 0 then
    raise exception 'Nenhum animal ativo selecionado' using errcode = 'P0002';
  end if;
  if (select count(distinct farm_id) from public.animals where id = any (p_animal_ids)) > 1 then
    raise exception 'Animais de fazendas diferentes' using errcode = '22023';
  end if;

  v_nome_dest := public.transfer_check(v_origem, p_farm_destino);
  select name into v_nome_orig from public.farms where id = v_origem;

  if p_lot_destino is not null then
    select paddock_id into v_paddock from public.lots
    where id = p_lot_destino and farm_id = p_farm_destino and ativo;
    if not found then
      raise exception 'Lote de destino não encontrado' using errcode = 'P0002';
    end if;
  end if;

  select string_agg(a.brinco, ', ' order by a.brinco) into v_conflito
  from public.animals a
  join public.animals d
    on d.farm_id = p_farm_destino
   and upper(trim(d.brinco)) = upper(trim(a.brinco))
   and d.status <> 'transferido'
  where a.id = any (p_animal_ids) and a.status = 'ativo';
  if v_conflito is not null then
    raise exception 'Já existe animal com o brinco % em %. Mude o brinco antes de transferir.', v_conflito, v_nome_dest using errcode = '23505';
  end if;

  for r in
    select a.*, w.peso_kg as ultimo_peso
    from public.animals a
    left join public.animal_last_weight w on w.animal_id = a.id
    where a.id = any (p_animal_ids) and a.status = 'ativo'
    order by a.brinco
    for update of a
  loop
    -- O boi já passou pelo destino antes? Reativa o registro antigo.
    select id into v_novo from public.animals
    where farm_id = p_farm_destino and upper(trim(brinco)) = upper(trim(r.brinco)) and status = 'transferido';

    if found then
      update public.animals
         set status = 'ativo', data_saida = null, lot_id = p_lot_destino, paddock_id = v_paddock,
             nome = r.nome, raca = r.raca, categoria = r.categoria, pelagem = r.pelagem, pai = r.pai,
             data_entrada = greatest(p_data, coalesce(nascimento, p_data)),
             peso_entrada_kg = coalesce(r.ultimo_peso, r.peso_entrada_kg, peso_entrada_kg)
       where id = v_novo;
      insert into public.movements (farm_id, data, tipo, animal_id, lot_id, paddock_destino_id, quantidade,
                                    peso_total_kg, motivo, transfer_id, outra_fazenda)
      values (p_farm_destino, p_data, 'transferencia_entrada', v_novo, p_lot_destino, v_paddock, 1,
              coalesce(r.ultimo_peso, r.peso_entrada_kg), 'Veio de ' || v_nome_orig, v_transfer, v_nome_orig);
    else
      insert into public.animals (farm_id, brinco, nome, raca, sexo, nascimento, categoria, pelagem, pai,
                                  origem, data_entrada, peso_entrada_kg, valor_compra, observacao, lot_id, paddock_id)
      values (p_farm_destino, r.brinco, r.nome, r.raca, r.sexo, r.nascimento, r.categoria, r.pelagem, r.pai,
              'transferido', greatest(p_data, coalesce(r.nascimento, p_data)),
              coalesce(r.ultimo_peso, r.peso_entrada_kg), r.valor_compra, r.observacao, p_lot_destino, v_paddock)
      returning id into v_novo;
      update public.movements
         set motivo = 'Veio de ' || v_nome_orig, transfer_id = v_transfer, outra_fazenda = v_nome_orig,
             paddock_destino_id = v_paddock
       where animal_id = v_novo and tipo = 'transferencia_entrada' and transfer_id is null;
    end if;
    v_map := v_map || jsonb_build_object(r.id::text, v_novo::text);

    -- Histórico copiado (sem repetir o que o destino já tem).
    insert into public.weighings (farm_id, data, animal_id, peso_kg, n_animais, observacao, created_by)
    select p_farm_destino, w.data, v_novo, w.peso_kg, 1, w.observacao, w.created_by
    from public.weighings w
    where w.animal_id = r.id
      and not exists (select 1 from public.weighings x
                      where x.animal_id = v_novo and x.data = w.data and x.peso_kg = w.peso_kg);

    insert into public.health_events (farm_id, data, tipo, produto, dose, animal_id, n_animais, proxima_dose,
                                      carencia_dias, responsavel, observacao, created_by)
    select p_farm_destino, h.data, h.tipo, h.produto, h.dose, v_novo, 1, h.proxima_dose,
           h.carencia_dias, h.responsavel, h.observacao, h.created_by
    from public.health_events h
    where h.animal_id = r.id
      and not exists (select 1 from public.health_events x
                      where x.animal_id = v_novo and x.data = h.data and x.tipo = h.tipo and x.produto = h.produto);

    -- Sanidade aplicada no lote enquanto o animal estava nele (carência importa).
    if r.lot_id is not null then
      select coalesce(max(m.data), r.data_entrada) into v_desde_lote
      from public.movements m
      where m.animal_id = r.id and m.tipo = 'troca_lote' and m.lot_id = r.lot_id;

      insert into public.health_events (farm_id, data, tipo, produto, dose, animal_id, n_animais, proxima_dose,
                                        carencia_dias, responsavel, observacao, created_by)
      select p_farm_destino, h.data, h.tipo, h.produto, h.dose, v_novo, 1, h.proxima_dose,
             h.carencia_dias, h.responsavel,
             concat_ws(' · ', 'Aplicado no lote ' || l.nome || ' em ' || v_nome_orig, h.observacao), h.created_by
      from public.health_events h
      join public.lots l on l.id = h.lot_id
      where h.lot_id = r.lot_id and h.data >= v_desde_lote
        and not exists (select 1 from public.health_events x
                        where x.animal_id = v_novo and x.data = h.data and x.tipo = h.tipo and x.produto = h.produto);
    end if;

    if r.sexo = 'F' then
      insert into public.repro_events (farm_id, animal_id, data, tipo, touro, resultado, previsao_parto, observacao, created_by)
      select p_farm_destino, v_novo, e.data, e.tipo, e.touro, e.resultado, e.previsao_parto, e.observacao, e.created_by
      from public.repro_events e
      where e.animal_id = r.id
        and not exists (select 1 from public.repro_events x
                        where x.animal_id = v_novo and x.data = e.data and x.tipo = e.tipo);
    end if;
  end loop;

  -- Mãe que foi junto continua ligada à cria.
  update public.animals d
     set mae_id = (v_map ->> a.mae_id::text)::uuid
    from public.animals a
   where a.id = any (p_animal_ids) and a.status = 'ativo'
     and v_map ? a.mae_id::text
     and d.id = (v_map ->> a.id::text)::uuid;

  -- Saída na origem.
  insert into public.movements (farm_id, data, tipo, animal_id, lot_origem_id, paddock_origem_id, quantidade,
                                peso_total_kg, motivo, transfer_id, outra_fazenda)
  select a.farm_id, p_data, 'transferencia_saida', a.id, a.lot_id, a.paddock_id, 1,
         w.peso_kg, 'Foi para ' || v_nome_dest, v_transfer, v_nome_dest
  from public.animals a
  left join public.animal_last_weight w on w.animal_id = a.id
  where a.id = any (p_animal_ids) and a.status = 'ativo';

  update public.animals set status = 'transferido', data_saida = p_data
  where id = any (p_animal_ids) and status = 'ativo';

  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Dieta e parceiro: cópia no destino (reaproveita a de mesmo nome)
-- ---------------------------------------------------------------------------
create or replace function public.transfer_diet(p_diet_id uuid, p_farm_destino uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_diet  public.diets;
  v_novo  uuid;
  v_item  uuid;
  r       record;
begin
  select * into v_diet from public.diets where id = p_diet_id;
  if not found then
    raise exception 'Dieta não encontrada' using errcode = 'P0002';
  end if;
  perform public.transfer_check(v_diet.farm_id, p_farm_destino);

  select id into v_novo from public.diets
  where farm_id = p_farm_destino and lower(trim(nome)) = lower(trim(v_diet.nome));
  if found then
    return v_novo;
  end if;

  insert into public.diets (farm_id, nome, tipo, consumo_kg_cab_dia, observacao, ativo)
  values (p_farm_destino, v_diet.nome, v_diet.tipo, v_diet.consumo_kg_cab_dia, v_diet.observacao, v_diet.ativo)
  returning id into v_novo;

  for r in
    select di.proporcao_pct, i.*
    from public.diet_items di join public.stock_items i on i.id = di.item_id
    where di.diet_id = p_diet_id
  loop
    select id into v_item from public.stock_items
    where farm_id = p_farm_destino and lower(trim(nome)) = lower(trim(r.nome));
    if not found then
      insert into public.stock_items (farm_id, nome, categoria, unidade, estoque_minimo, observacao)
      values (p_farm_destino, r.nome, r.categoria, r.unidade, r.estoque_minimo, r.observacao)
      returning id into v_item;
    end if;
    -- diet_items_check_unit barra ingrediente que no destino não está em kg.
    insert into public.diet_items (farm_id, diet_id, item_id, proporcao_pct)
    values (p_farm_destino, v_novo, v_item, r.proporcao_pct);
  end loop;

  return v_novo;
end;
$$;

create or replace function public.transfer_partner(p_partner_id uuid, p_farm_destino uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_p     public.partners;
  v_novo  uuid;
begin
  select * into v_p from public.partners where id = p_partner_id;
  if not found then
    raise exception 'Parceiro não encontrado' using errcode = 'P0002';
  end if;
  perform public.transfer_check(v_p.farm_id, p_farm_destino);

  select id into v_novo from public.partners
  where farm_id = p_farm_destino and lower(trim(nome)) = lower(trim(v_p.nome));
  if found then
    return v_novo;
  end if;

  insert into public.partners (farm_id, nome, tipo, documento, telefone, email, cidade, uf, observacao, ativo)
  values (p_farm_destino, v_p.nome, v_p.tipo, v_p.documento, v_p.telefone, v_p.email, v_p.cidade, v_p.uf,
          v_p.observacao, v_p.ativo)
  returning id into v_novo;
  return v_novo;
end;
$$;

-- ---------------------------------------------------------------------------
-- Estoque: saída na origem, entrada no destino com o custo médio da origem.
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
    insert into public.stock_items (farm_id, nome, categoria, unidade, estoque_minimo, observacao)
    values (p_farm_destino, v_item.nome, v_item.categoria, v_item.unidade, v_item.estoque_minimo, v_item.observacao)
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

-- ---------------------------------------------------------------------------
-- Lote inteiro
-- ---------------------------------------------------------------------------
create or replace function public.transfer_lot(
  p_lot_id        uuid,
  p_farm_destino  uuid,
  p_lot_destino   uuid default null,
  p_data          date default current_date
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_lot        public.lots;
  v_nome_dest  text;
  v_nome_orig  text;
  v_dest       public.lots;
  v_novo_lote  boolean := false;
  v_ids        uuid[];
  v_peso_sb    numeric;
  v_transfer   uuid := gen_random_uuid();
begin
  select * into v_lot from public.lots where id = p_lot_id and ativo for update;
  if not found then
    raise exception 'Lote não encontrado' using errcode = 'P0002';
  end if;
  v_nome_dest := public.transfer_check(v_lot.farm_id, p_farm_destino);
  select name into v_nome_orig from public.farms where id = v_lot.farm_id;

  if p_lot_destino is not null then
    select * into v_dest from public.lots where id = p_lot_destino and farm_id = p_farm_destino and ativo for update;
    if not found then
      raise exception 'Lote de destino não encontrado' using errcode = 'P0002';
    end if;
  else
    select * into v_dest from public.lots
    where farm_id = p_farm_destino and ativo and lower(trim(nome)) = lower(trim(v_lot.nome))
    for update;
    if not found then
      insert into public.lots (farm_id, nome, categoria, sistema, peso_alvo_kg, data_inicio, observacao, diet_id)
      values (p_farm_destino, v_lot.nome, v_lot.categoria, v_lot.sistema, v_lot.peso_alvo_kg, p_data, v_lot.observacao,
              case when v_lot.diet_id is not null then public.transfer_diet(v_lot.diet_id, p_farm_destino) end)
      returning * into v_dest;
      v_novo_lote := true;
    end if;
  end if;

  -- O lote sai do Pasto na origem (fica no histórico do Pasto e fecha a rotação).
  if v_lot.paddock_id is not null then
    perform public.move_lot(p_lot_id, null, p_data);
  end if;

  -- Histórico do lote só vai quando o lote é novo no destino.
  if v_novo_lote then
    insert into public.weighings (farm_id, data, lot_id, peso_kg, n_animais, observacao, created_by)
    select p_farm_destino, w.data, v_dest.id, w.peso_kg, w.n_animais, w.observacao, w.created_by
    from public.weighings w where w.lot_id = p_lot_id;

    insert into public.health_events (farm_id, data, tipo, produto, dose, lot_id, n_animais, proxima_dose,
                                      carencia_dias, responsavel, observacao, created_by)
    select p_farm_destino, h.data, h.tipo, h.produto, h.dose, v_dest.id, h.n_animais, h.proxima_dose,
           h.carencia_dias, h.responsavel, h.observacao, h.created_by
    from public.health_events h where h.lot_id = p_lot_id;
  end if;

  select array_agg(id) into v_ids from public.animals where lot_id = p_lot_id and status = 'ativo';
  if v_ids is not null then
    perform public.transfer_animals(v_ids, p_farm_destino, v_dest.id, p_data);
  end if;

  if v_lot.cabecas_sem_brinco > 0 then
    select coalesce(
             (select w.peso_kg from public.weighings w where w.lot_id = p_lot_id order by w.data desc, w.created_at desc limit 1),
             v_lot.peso_medio_sem_brinco_kg)
      into v_peso_sb;

    update public.lots set cabecas_sem_brinco = 0 where id = p_lot_id;
    insert into public.movements (farm_id, data, tipo, lot_origem_id, quantidade, peso_total_kg, motivo, transfer_id, outra_fazenda)
    values (v_lot.farm_id, p_data, 'transferencia_saida', p_lot_id, v_lot.cabecas_sem_brinco,
            round(v_peso_sb * v_lot.cabecas_sem_brinco, 2), 'Foi para ' || v_nome_dest, v_transfer, v_nome_dest);

    update public.lots
       set peso_medio_sem_brinco_kg = case
             when v_peso_sb is null then peso_medio_sem_brinco_kg
             when peso_medio_sem_brinco_kg is null or cabecas_sem_brinco = 0 then v_peso_sb
             else round((peso_medio_sem_brinco_kg * cabecas_sem_brinco + v_peso_sb * v_lot.cabecas_sem_brinco)
                        / (cabecas_sem_brinco + v_lot.cabecas_sem_brinco), 2)
           end,
           cabecas_sem_brinco = cabecas_sem_brinco + v_lot.cabecas_sem_brinco
     where id = v_dest.id;
    insert into public.movements (farm_id, data, tipo, lot_id, paddock_destino_id, quantidade, peso_total_kg, motivo, transfer_id, outra_fazenda)
    values (p_farm_destino, p_data, 'transferencia_entrada', v_dest.id, v_dest.paddock_id, v_lot.cabecas_sem_brinco,
            round(v_peso_sb * v_lot.cabecas_sem_brinco, 2), 'Veio de ' || v_nome_orig, v_transfer, v_nome_orig);
  end if;

  update public.lots
     set ativo = false,
         observacao = concat_ws(E'\n', observacao, 'Transferido para ' || v_nome_dest || ' em ' || to_char(p_data, 'DD/MM/YYYY'))
   where id = p_lot_id;

  return v_dest.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
revoke execute on function public.transfer_check(uuid, uuid) from public, anon;
revoke execute on function public.transfer_animals(uuid[], uuid, uuid, date) from public, anon;
revoke execute on function public.transfer_lot(uuid, uuid, uuid, date) from public, anon;
revoke execute on function public.transfer_stock(uuid, uuid, numeric, date) from public, anon;
revoke execute on function public.transfer_diet(uuid, uuid) from public, anon;
revoke execute on function public.transfer_partner(uuid, uuid) from public, anon;

grant execute on function public.transfer_check(uuid, uuid) to authenticated;
grant execute on function public.transfer_animals(uuid[], uuid, uuid, date) to authenticated;
grant execute on function public.transfer_lot(uuid, uuid, uuid, date) to authenticated;
grant execute on function public.transfer_stock(uuid, uuid, numeric, date) to authenticated;
grant execute on function public.transfer_diet(uuid, uuid) to authenticated;
grant execute on function public.transfer_partner(uuid, uuid) to authenticated;
