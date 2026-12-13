-- ════════════════════════════════════════════════════════════════
-- Desfaz a migration_066: tira o gatilho que limita horas_estimadas ao
-- master. Gestor e comum voltam a poder gravar estimadas pela API (a tela
-- continua escondendo o campo deles até o front ser revertido).
-- Não apaga nenhum dado. Idempotente.
-- ════════════════════════════════════════════════════════════════

drop trigger if exists projeto_itens_2_estimadas on projeto_itens;
drop function if exists projeto_itens_estimadas_permissao();

notify pgrst, 'reload schema';
