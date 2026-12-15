-- ════════════════════════════════════════════════════════════════
-- DESFAZER MIGRATION 070 — tira a função e o índice único dos indicadores
-- padrão. Não apaga nem recria indicadores.
-- ATENÇÃO: o front publicado com a 070 chama indicadores_garantir_padrao;
-- sem ela, a tela de Indicadores avisa "Não foi possível preparar os
-- indicadores" (e continua mostrando os que já existem). Volte o front
-- anterior junto.
-- ════════════════════════════════════════════════════════════════

drop function if exists public.indicadores_garantir_padrao(uuid);
drop index if exists public.indicadores_padrao_unico;

notify pgrst, 'reload schema';
