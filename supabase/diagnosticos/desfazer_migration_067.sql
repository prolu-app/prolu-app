-- ════════════════════════════════════════════════════════════════
-- Desfaz a migration_067 (Atividade: comentários + histórico).
-- ATENÇÃO: apaga TODOS os comentários e o histórico (a tabela inteira).
-- As anotações antigas continuam na coluna projeto_itens.anotacoes (a 067 não
-- mexeu nela), mas o que foi escrito como comentário depois da 067 se perde.
-- Para voltar a interface às anotações, é preciso também voltar o código.
-- ════════════════════════════════════════════════════════════════

drop trigger if exists projeto_itens_9_atividade on projeto_itens;
drop table if exists projeto_atividades;

drop function if exists projeto_itens_atividade();
drop function if exists proj_atividade_log(uuid, text, text, text, text, text);
drop function if exists proj_nome_pessoa(uuid);
drop function if exists proj_migrar_anotacoes();
drop function if exists projeto_atividades_integridade();
drop function if exists projeto_atividades_protege();
drop function if exists proj_ator_id();

notify pgrst, 'reload schema';
