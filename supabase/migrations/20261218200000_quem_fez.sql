-- =============================================================================
-- Quem fez: autor de cada registro e quem editou por último
-- =============================================================================
-- Pedido do renan (18/12): em todos os históricos do site, mostrar QUEM fez
-- cada lançamento ou alteração.
--
-- O que muda:
--   * editado_por e editado_em nas tabelas de dados da fazenda (colunas novas,
--     vazias até alguém editar o registro). updated_at continua como era.
--   * Trigger registrar_autoria() em todas elas:
--       INSERT  created_by = quem está logado (auth.uid()). O navegador não
--               consegue lançar algo "em nome" de outra pessoa.
--               Exceções: sem usuário logado (Edge Function com service role,
--               cron) mantém o valor enviado; e as funções de transferência
--               entre fazendas, que copiam o histórico com o autor original
--               (elas rodam com kn3.manter_autor = on).
--       UPDATE  created_by nunca muda. Se a pessoa logada mudou alguma coisa
--               de fato, grava editado_por = ela e editado_em = agora.
--               Mudanças em cascata feitas por outros triggers (ex.: castração
--               que atualiza o animal) não contam como edição de ninguém.
--   * Nada de RLS muda: as colunas novas seguem as políticas de cada tabela.
-- =============================================================================

create or replace function public.registrar_autoria()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if v_uid is not null and coalesce(current_setting('kn3.manter_autor', true), '') <> 'on' then
      new.created_by := v_uid;
    elsif new.created_by is null then
      new.created_by := v_uid;
    end if;
    new.editado_por := null;
    new.editado_em := null;
    return new;
  end if;

  -- UPDATE
  new.created_by := old.created_by;
  if v_uid is not null
     and pg_trigger_depth() = 1
     and (to_jsonb(new) - array['updated_at', 'editado_por', 'editado_em'])
         is distinct from (to_jsonb(old) - array['updated_at', 'editado_por', 'editado_em']) then
    new.editado_por := v_uid;
    new.editado_em := now();
  else
    new.editado_por := old.editado_por;
    new.editado_em := old.editado_em;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'animals', 'bank_accounts', 'castrations', 'diets', 'feedings', 'feedlot_days',
    'feedlot_pens', 'fiscal_emissions', 'forage_samples', 'health_events', 'lots',
    'movements', 'paddocks', 'partners', 'repro_events', 'rotation_plans', 'semen',
    'semen_moves', 'stock_items', 'stock_moves', 'tasks', 'transactions', 'weighings'
  ] loop
    execute format('alter table public.%I add column if not exists editado_por uuid references auth.users (id) on delete set null', t);
    execute format('alter table public.%I add column if not exists editado_em timestamptz', t);
    execute format('drop trigger if exists autoria on public.%I', t);
    execute format('create trigger autoria before insert or update on public.%I for each row execute function public.registrar_autoria()', t);
  end loop;
end;
$$;

-- As transferências copiam pesagens, sanidade e reprodução para a fazenda de
-- destino guardando quem lançou cada uma na origem.
alter function public.transfer_animals(uuid[], uuid, uuid, date) set kn3.manter_autor = 'on';
alter function public.transfer_lot(uuid, uuid, uuid, date) set kn3.manter_autor = 'on';
