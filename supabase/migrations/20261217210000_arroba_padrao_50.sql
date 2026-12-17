-- Arroba padrão: 1 @ = 30 kg de peso vivo (rendimento de 50%), como o pecuarista conta.
-- 300 kg vivos = 10 @. Antes o padrão era 52% (300 kg = 10,4 @).
alter table public.farm_settings alter column rendimento_carcaca_pct set default 50;

-- Só troca quem ainda está no padrão antigo; quem ajustou o próprio rendimento fica como está.
update public.farm_settings set rendimento_carcaca_pct = 50 where rendimento_carcaca_pct = 52;
