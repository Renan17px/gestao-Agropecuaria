-- Categorias de equinos no rebanho (pedido do renan, 17/12): cavalo e égua.
-- São cadastrados como os outros animais (brinco/nome, lote, Pasto, pesagem,
-- sanidade); a tela não mostra arroba nem projeção de abate para eles.
alter table public.animals drop constraint animals_categoria_check;
alter table public.animals add constraint animals_categoria_check
  check (categoria in ('bezerro', 'bezerra', 'garrote', 'novilha', 'boi', 'vaca', 'touro', 'cavalo', 'egua'));
