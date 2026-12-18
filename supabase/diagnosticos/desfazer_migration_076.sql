-- ════════════════════════════════════════════════════════════════
-- DESFAZER MIGRATION 076 — remove a vitrine do Prolu 30. Rodar no SQL Editor.
--
-- ANTES: volte o front (sem a leitura de prolu30_vitrine e sem Admin →
-- Vitrine do Prolu 30), senão a página de apresentação e o Admin tentam ler
-- uma tabela que deixa de existir.
--
-- Apaga a linha da vitrine (próxima turma, preço e WhatsApp). Anote os
-- valores antes, se quiser guardá-los:
--   select * from prolu30_vitrine;
--
-- Nada da 075 é tocado.
-- ════════════════════════════════════════════════════════════════

begin;

drop function if exists salvar_prolu30_vitrine(text, text, text);
drop table if exists prolu30_vitrine;

notify pgrst, 'reload schema';

commit;
