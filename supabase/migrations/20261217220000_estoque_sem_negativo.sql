-- Estoque nunca fica negativo.
--
-- Vale para toda movimentação: saída manual, ajuste, baixa da sanidade e baixa
-- do trato. Só barra a mudança que DIMINUI o saldo e o deixa abaixo de zero;
-- assim um item que já estava negativo antes desta regra ainda aceita entrada
-- e correção, e a edição de uma aplicação (que apaga e refaz a baixa) passa
-- quando o resultado final cabe no saldo.

create or replace function public.stock_moves_saldo_nao_negativo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item  uuid;
  v_delta numeric;
  v_saldo numeric;
  v_nome  text;
  v_un    text;
begin
  foreach v_item in array array_remove(array[
    case when tg_op <> 'DELETE' then new.item_id end,
    case when tg_op <> 'INSERT' then old.item_id end
  ], null)
  loop
    v_delta := 0;
    if tg_op <> 'DELETE' and new.item_id = v_item then
      v_delta := v_delta + case new.tipo when 'saida' then -new.quantidade else new.quantidade end;
    end if;
    if tg_op <> 'INSERT' and old.item_id = v_item then
      v_delta := v_delta - case old.tipo when 'saida' then -old.quantidade else old.quantidade end;
    end if;
    continue when v_delta >= 0;

    -- Trava o item para duas baixas simultâneas não passarem juntas.
    select nome, unidade into v_nome, v_un from public.stock_items where id = v_item for update;
    continue when not found; -- item sendo apagado (as movimentações vão junto)

    select coalesce(sum(case tipo when 'saida' then -quantidade else quantidade end), 0)
      into v_saldo
      from public.stock_moves
     where item_id = v_item;

    if v_saldo < 0 then
      raise exception 'Estoque insuficiente de %: faltam % %. Lance a entrada em Estoque antes.',
        v_nome, replace(rtrim(rtrim((-v_saldo)::text, '0'), '.'), '.', ','), v_un
        using errcode = 'P0001';
    end if;
  end loop;
  return null;
end;
$$;

revoke execute on function public.stock_moves_saldo_nao_negativo() from public, anon, authenticated;

create trigger stock_moves_saldo_nao_negativo
  after insert or update or delete on public.stock_moves
  for each row execute function public.stock_moves_saldo_nao_negativo();
