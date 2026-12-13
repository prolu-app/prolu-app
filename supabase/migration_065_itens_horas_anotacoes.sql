-- ════════════════════════════════════════════════════════════════
-- MIGRATION 065 — Gestão de Projetos: horas trabalhadas e anotações dos itens
-- Rodar no SQL Editor do Supabase DEPOIS da 063 (e da 064). Idempotente.
-- Testes: diagnosticos/testar_migration_065.sql.
-- Desfazer: diagnosticos/desfazer_migration_065.sql.
--
-- projeto_itens ganha:
--   horas_realizadas numeric(8,2) NOT NULL DEFAULT 0
--     Zero, e não null: hora trabalhada começa em zero (é um fato, não um
--     "não informado" como a estimativa) e as somas da tela não precisam
--     tratar vazio. Mesmo teto da estimativa (0…100 000).
--   anotacoes jsonb (null = sem anotação)
--     JSON do editor de texto (TipTap/ProseMirror), nunca HTML. O app limpa
--     ao salvar e de novo ao exibir (src/utils/anotacoes.js); aqui o banco
--     recusa o que escapar disso:
--       • precisa ser um objeto {"type": "doc", …}
--       • até 120 000 caracteres em jsonb::text (o app corta em 100 000 do
--         JSON compacto; a folga cobre os espaços que o jsonb::text põe)
--       • nenhum link fora de http(s):// (javascript:, data:, vbscript: …)
--
-- PERMISSÕES: nada muda. As colunas novas seguem a RLS de projeto_itens da 063
-- ("projeto_itens: le" / "projeto_itens: equipe grava" / "plano libera *"):
-- qualquer papel do escritório grava fora de projeto arquivado; arquivado só o
-- master; prolu_admin só lê outros escritórios. Nenhuma coluna nova é de R$, e
-- projeto_financeiro não é tocado (gestor e comum seguem sem ler valores).
-- O gatilho projeto_itens_1_integridade (063) continua valendo para tudo.
-- ════════════════════════════════════════════════════════════════

alter table projeto_itens add column if not exists horas_realizadas numeric(8, 2) not null default 0;
alter table projeto_itens add column if not exists anotacoes jsonb;

alter table projeto_itens drop constraint if exists projeto_itens_horas_realizadas_validas;
alter table projeto_itens add constraint projeto_itens_horas_realizadas_validas
  check (horas_realizadas between 0 and 100000);

alter table projeto_itens drop constraint if exists projeto_itens_anotacoes_valida;
alter table projeto_itens add constraint projeto_itens_anotacoes_valida check (
  anotacoes is null
  or (
    jsonb_typeof(anotacoes) = 'object'
    and anotacoes->>'type' = 'doc'
    and char_length(anotacoes::text) <= 120000
    and not jsonb_path_exists(
      anotacoes,
      '$.** ? (@.type == "link" && (@.attrs.href.type() != "string" || !(@.attrs.href like_regex "^https?://" flag "i")))'
    )
  )
);

comment on column projeto_itens.horas_realizadas is
  'Horas trabalhadas no item (0 a 100000). Itens com filhos: a tela soma própria + filhos.';
comment on column projeto_itens.anotacoes is
  'Anotações em JSON do editor (TipTap), limpas pelo app (src/utils/anotacoes.js). Só links http(s). Máx. 120000 caracteres.';

notify pgrst, 'reload schema';
