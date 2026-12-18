-- A comissão do motorista é paga em duas partes: a do adiantamento e a do saldo.
-- comissao_paga_em passa a ser a confirmação da parte do adiantamento.
alter table public.fretes add column comissao_saldo_paga_em date;
update public.fretes set comissao_saldo_paga_em = comissao_paga_em where comissao_paga_em is not null;
comment on column public.fretes.comissao_paga_em is 'Data em que a comissão sobre o adiantamento foi paga (null = pendente).';
comment on column public.fretes.comissao_saldo_paga_em is 'Data em que a comissão sobre o saldo foi paga (null = pendente).';
drop index if exists public.fretes_pendentes_idx;
create index fretes_pendentes_idx on public.fretes (farm_id)
  where adiantamento_recebido_em is null or saldo_recebido_em is null or comissao_paga_em is null or comissao_saldo_paga_em is null;
