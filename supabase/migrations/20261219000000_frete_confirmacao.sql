-- Financeiro do transporte: nada conta como pago ou recebido sozinho.
--
-- Cada entrada e cada saída que vem dos fretes, do diesel e dos gastos do
-- caminhão fica pendente (contas a pagar / a receber) até o usuário confirmar.
-- A confirmação guarda a data em que o dinheiro entrou ou saiu.

alter table public.fretes
  add column adiantamento_recebido_em date,
  add column saldo_recebido_em        date,
  add column comissao_paga_em         date;

alter table public.frete_abastecimentos add column pago_em date;
alter table public.frete_gastos         add column pago_em date;

-- Fretes que o usuário já marcou como pagos tiveram o saldo confirmado por ele.
update public.fretes
   set saldo_recebido_em = (updated_at at time zone 'America/Sao_Paulo')::date
 where status = 'pago' and saldo_recebido_em is null;

create index fretes_pendentes_idx on public.fretes (farm_id)
  where adiantamento_recebido_em is null or saldo_recebido_em is null or comissao_paga_em is null;
create index frete_abastecimentos_pendentes_idx on public.frete_abastecimentos (farm_id) where pago_em is null;
create index frete_gastos_pendentes_idx on public.frete_gastos (farm_id) where pago_em is null;
