-- Cópia do preço semanal do boi gordo da Conab (preço recebido pelo produtor, por UF).
-- Dado público (portaldeinformacoes.conab.gov.br), igual para todas as fazendas.
-- Quem grava é só a Edge Function cotacao-arroba (chave de serviço); usuários logados leem.
create table public.arroba_conab (
  uf            char(2) not null,
  semana_inicio date not null,
  semana_fim    date not null,
  valor_kg      numeric(8,2) not null check (valor_kg > 0), -- R$/kg de carcaça; 1 @ = 15 kg
  atualizado_em timestamptz not null default now(),
  primary key (uf, semana_inicio)
);

alter table public.arroba_conab enable row level security;

create policy arroba_conab_leitura on public.arroba_conab
  for select to authenticated using (true);

revoke insert, update, delete on public.arroba_conab from anon, authenticated;
