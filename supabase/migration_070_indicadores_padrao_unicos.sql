-- ════════════════════════════════════════════════════════════════
-- MIGRATION 070 — Indicadores padrão: sem duplicatas
-- Rodar no SQL Editor do Supabase DEPOIS da limpeza
-- (diagnosticos/limpeza_indicadores_duplicados.sql, com COMMIT): ela confere
-- e para se ainda houver duplicadas. Idempotente. Publicar o front NO
-- MESMO DIA (Indicadores.jsx passa a chamar a função abaixo).
-- Testes: diagnosticos/testar_migration_070.sql.
-- Desfazer: diagnosticos/desfazer_migration_070.sql.
--
-- Causa (diagnóstico de 15/12/2026): a tela Indicadores decidia no navegador
-- "tem 0 indicadores, então grava os 6 padrão", sem trava no banco. Duas
-- cargas simultâneas (StrictMode em desenvolvimento, duas abas) liam 0 e
-- gravavam duas vezes — escritório "teste", cópias a 37 ms uma da outra.
--
-- 1. Índice único PARCIAL em (empresa_id, fonte_coluna) onde fonte_coluna
--    não é nula. fonte_coluna é o identificador estável dos padrão
--    automáticos ('faturamento', 'ticket_medio', 'projetos_fechados',
--    'pedidos_orcamento', 'taxa_conversao', 'propostas_enviadas'); os
--    indicadores que o usuário cria (manuais, ou "automático" pelo modal)
--    gravam fonte_coluna nula e ficam FORA da trava — podem repetir nome.
-- 2. indicadores_garantir_padrao(p_empresa_id): cria os padrão que faltarem
--    com insert … on conflict do nothing (chamadas simultâneas não
--    duplicam: a segunda espera a primeira no índice e não insere nada).
--    Metas do ano corrente (0) só para os que ela mesma criou.
--
-- SEGURANÇA da função:
--   • SECURITY INVOKER (não DEFINER): grava como o próprio usuário, então
--     passa pelas mesmas policies de sempre — "financeiro: grava"
--     (fin_pode_gravar, 062) e as RESTRICTIVE "plano libera …" (045). Não
--     precisa de privilégio extra, então não ganha nenhum.
--   • p_empresa_id vem do app, mas só é usado se fin_pode_gravar() aceitar:
--     tem de ser o escritório do PRÓPRIO usuário (auth_empresa_id()) e o
--     papel master/prolu_admin. Também exige empresa_libera(…,'indicadores').
--     Fora disso devolve 0 e não grava nada (nem erro).
--   • prolu_admin "entrando como escritório": auth_empresa_id() continua
--     sendo o escritório dele, então p_empresa_id de cliente → 0, nada é
--     criado no cliente (igual às regras atuais: a RLS já barrava o insert
--     antigo, que dava o aviso "Não foi possível preparar os indicadores").
--   • search_path fixo (public); execute só para authenticated.
-- ════════════════════════════════════════════════════════════════

-- ───────── 0. Trava: a limpeza tem de ter rodado ─────────
do $$
declare
  v_grupos int;
begin
  select count(*) into v_grupos
    from (select 1 from indicadores
           where fonte_coluna is not null
           group by empresa_id, fonte_coluna
          having count(*) > 1) g;
  if v_grupos > 0 then
    raise exception 'Ainda há % indicador(es) padrão duplicado(s). Rode diagnosticos/limpeza_indicadores_duplicados.sql com COMMIT antes desta migration.', v_grupos;
  end if;
end $$;

-- ───────── 1. Índice único dos padrão ─────────
create unique index if not exists indicadores_padrao_unico
  on indicadores (empresa_id, fonte_coluna)
  where fonte_coluna is not null;

-- ───────── 2. Criação idempotente dos padrão ─────────
create or replace function indicadores_garantir_padrao(p_empresa_id uuid)
returns integer
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_ano int := extract(year from (now() at time zone 'America/Sao_Paulo'))::int;
  v_ids uuid[];
begin
  if p_empresa_id is null
     or not coalesce(fin_pode_gravar(p_empresa_id), false)
     or not coalesce(empresa_libera(p_empresa_id, 'indicadores'), false) then
    return 0;
  end if;

  -- created_at com microssegundos de diferença: a tela ordena por created_at
  with padrao(ordem, nome, unidade, grupo, fonte) as (
    values (1, 'Faturamento',          'R$', 'Financeiro', 'faturamento'),
           (2, 'Ticket médio',         'R$', 'Financeiro', 'ticket_medio'),
           (3, 'Projetos fechados',    '#',  'Comercial',  'projetos_fechados'),
           (4, 'Pedidos de orçamento', '#',  'Comercial',  'pedidos_orcamento'),
           (5, 'Taxa de conversão',    '%',  'Comercial',  'taxa_conversao'),
           (6, 'Propostas enviadas',   '#',  'Comercial',  'propostas_enviadas')
  ),
  novos as (
    insert into indicadores (empresa_id, nome, unidade, grupo, tipo, fonte_coluna, created_at)
    select p_empresa_id, p.nome, p.unidade, p.grupo, 'automatico', p.fonte,
           clock_timestamp() + p.ordem * interval '1 microsecond'
      from padrao p
     order by p.ordem
    on conflict (empresa_id, fonte_coluna) where fonte_coluna is not null do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from novos;

  -- comando separado: a policy das metas (fin_empresa_do_indicador) precisa
  -- enxergar os indicadores recém-criados
  if array_length(v_ids, 1) > 0 then
    insert into indicador_metas (indicador_id, ano, meta)
    select unnest(v_ids), v_ano, 0
    on conflict (indicador_id, ano) do nothing;
  end if;

  return coalesce(array_length(v_ids, 1), 0);
end $$;

revoke all on function indicadores_garantir_padrao(uuid) from public, anon;
grant execute on function indicadores_garantir_padrao(uuid) to authenticated;

notify pgrst, 'reload schema';
