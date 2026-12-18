-- Financeiro: contas bancárias e categorias de gasto ampliadas (pedido do renan, 18/12).
--
--   * bank_accounts: contas da fazenda (corrente, poupança, investimento,
--     caixa/dinheiro, cartão de crédito, outra) com saldo inicial.
--   * transactions.account_id: cada entrada/saída pode marcar a conta.
--   * bank_account_balance: saldo atual = saldo inicial + recebido − pago.
--   * Categorias novas de despesa e receita (lista de referência das prints).
--
-- Mesma regra do financeiro: só dono e gerente leem e escrevem.

-- ---------------------------------------------------------------------------
-- Contas bancárias
-- ---------------------------------------------------------------------------
create table public.bank_accounts (
  id                  uuid primary key default gen_random_uuid(),
  farm_id             uuid not null references public.farms (id) on delete cascade,
  nome                text not null check (length(trim(nome)) between 1 and 80),
  tipo                text not null default 'corrente'
                      check (tipo in ('corrente', 'poupanca', 'investimento', 'caixa', 'cartao', 'outra')),
  banco               text check (banco is null or length(banco) <= 80),
  agencia             text check (agencia is null or length(agencia) <= 20),
  numero              text check (numero is null or length(numero) <= 30),
  saldo_inicial       numeric(14,2) not null default 0,
  saldo_inicial_data  date not null default current_date,
  ativo               boolean not null default true,
  observacao          text check (observacao is null or length(observacao) <= 500),
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, farm_id)
);
create unique index bank_accounts_nome_uidx on public.bank_accounts (farm_id, lower(trim(nome)));

create trigger bank_accounts_set_updated_at
  before update on public.bank_accounts
  for each row execute function public.set_updated_at();

alter table public.bank_accounts enable row level security;

create policy bank_accounts_select on public.bank_accounts
  for select to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy bank_accounts_insert on public.bank_accounts
  for insert to authenticated
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy bank_accounts_update on public.bank_accounts
  for update to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]))
  with check (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));
create policy bank_accounts_delete on public.bank_accounts
  for delete to authenticated
  using (public.has_farm_role(farm_id, array['dono', 'gerente']::public.farm_role[]));

-- ---------------------------------------------------------------------------
-- Conta no lançamento (FK composta: nunca aponta para conta de outra fazenda).
-- Apagar a conta deixa os lançamentos sem conta, não apaga os lançamentos.
-- ---------------------------------------------------------------------------
alter table public.transactions add column account_id uuid;
alter table public.transactions
  add constraint transactions_account_fk
  foreign key (account_id, farm_id) references public.bank_accounts (id, farm_id) on delete set null (account_id);
create index transactions_account_idx on public.transactions (account_id);
create index transactions_abertos_idx on public.transactions (farm_id, tipo, vencimento) where not pago;

-- ---------------------------------------------------------------------------
-- Categorias. Todas as chaves que já existiam continuam valendo.
-- maquinas_combustivel (antiga, sem uso) fica aceita mas sai das telas: no
-- lugar dela entram combustiveis_lubrificantes e maquinas_veiculos.
-- ---------------------------------------------------------------------------
alter table public.transactions drop constraint transactions_categoria_check;
alter table public.transactions add constraint transactions_categoria_check
  check (categoria in (
    -- receitas
    'venda_animais', 'servicos_prestados', 'arrendamento', 'rendimentos', 'outras_receitas',
    -- despesas
    'administrativo', 'animais_recria_engorda', 'animais_trabalho', 'reprodutores_matrizes',
    'combustiveis_lubrificantes', 'compra_animais', 'despesas_pessoal', 'outros', 'financeiro',
    'impostos_taxas', 'infraestrutura', 'insumos_agricolas', 'sanidade', 'maquinas_veiculos',
    'moveis_utensilios', 'nutricao', 'pastagem', 'servicos', 'mao_de_obra', 'terra',
    -- antiga
    'maquinas_combustivel'
  ));

-- ---------------------------------------------------------------------------
-- Saldo de cada conta (obedece ao RLS de quem consulta).
-- Conta só o que já foi pago/recebido, a partir da data do saldo inicial.
-- ---------------------------------------------------------------------------
create view public.bank_account_balance with (security_invoker = true) as
select
  a.id as account_id,
  a.farm_id,
  a.saldo_inicial
    + coalesce(sum(case when t.tipo = 'receita' then t.valor else -t.valor end), 0) as saldo,
  coalesce(sum(t.valor) filter (where t.tipo = 'receita'), 0) as entradas,
  coalesce(sum(t.valor) filter (where t.tipo = 'despesa'), 0) as saidas,
  max(coalesce(t.data_pagamento, t.data)) as ultimo_movimento
from public.bank_accounts a
left join public.transactions t
  on t.account_id = a.id
 and t.farm_id = a.farm_id
 and t.pago
 and coalesce(t.data_pagamento, t.data) >= a.saldo_inicial_data
group by a.id, a.farm_id, a.saldo_inicial;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
revoke all on public.bank_accounts, public.bank_account_balance from anon, authenticated;
grant select, insert, update, delete on public.bank_accounts to authenticated;
grant select on public.bank_account_balance to authenticated;
