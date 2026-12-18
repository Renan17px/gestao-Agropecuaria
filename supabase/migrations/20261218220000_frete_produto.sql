-- Produto transportado no frete (ex.: soja, milho, calcário). Texto livre.
alter table public.fretes
  add column if not exists produto text not null default '' check (char_length(produto) <= 120);
