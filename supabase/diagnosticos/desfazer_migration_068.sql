-- ════════════════════════════════════════════════════════════════
-- Desfaz a migration_068 (prazos das etapas da precificação).
-- 1) Rode este arquivo.
-- 2) Rode de novo a supabase/migration_064_projeto_do_crm.sql para voltar a
--    função projeto_criar_da_precificacao de 4 parâmetros.
-- APAGA os prazos digitados nas etapas (dias, tipo e referência).
-- Datas já gravadas em projetos/etapas de projeto ficam como estão.
-- ════════════════════════════════════════════════════════════════

drop function if exists projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb);

alter table precificacao_etapas drop constraint if exists precificacao_etapas_prazo_dias_valido;
alter table precificacao_etapas drop constraint if exists precificacao_etapas_prazo_tipo_valido;
alter table precificacao_etapas drop constraint if exists precificacao_etapas_prazo_apos_outra;

alter table precificacao_etapas drop column if exists prazo_apos_etapa_id;
alter table precificacao_etapas drop column if exists prazo_tipo;
alter table precificacao_etapas drop column if exists prazo_dias;

notify pgrst, 'reload schema';
