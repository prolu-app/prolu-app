-- ════════════════════════════════════════════════════════════════
-- Desfaz a migration_065: tira horas_realizadas e anotacoes de projeto_itens.
-- APAGA as horas trabalhadas e as anotações já digitadas. Para ver quantas
-- existem antes:
--   select count(*) filter (where horas_realizadas > 0) as com_horas,
--          count(*) filter (where anotacoes is not null) as com_anotacoes
--     from projeto_itens;
-- Lembre de voltar também o front (a tela pede essas colunas no select e
-- daria erro 400 sem elas). Idempotente.
-- ════════════════════════════════════════════════════════════════

alter table projeto_itens drop constraint if exists projeto_itens_anotacoes_valida;
alter table projeto_itens drop constraint if exists projeto_itens_horas_realizadas_validas;
alter table projeto_itens drop column if exists anotacoes;
alter table projeto_itens drop column if exists horas_realizadas;

notify pgrst, 'reload schema';
