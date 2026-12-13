-- ════════════════════════════════════════════════════════════════
-- Desfaz a migration_064 (projeto a partir do CRM): tira a função.
-- NÃO apaga projetos já criados por ela; eles continuam como projetos
-- normais (origem 'crm', com crm_linha_id e precificacao_id). Lembre de
-- voltar também o front (botão na gaveta do CRM).
-- Para ver quantos existem antes:
--   select count(*) from projetos where origem = 'crm';
-- Idempotente.
-- ════════════════════════════════════════════════════════════════

drop function if exists projeto_criar_da_precificacao(uuid, uuid, boolean, text);

notify pgrst, 'reload schema';
