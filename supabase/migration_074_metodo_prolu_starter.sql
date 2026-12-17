-- ════════════════════════════════════════════════════════════════
-- MIGRATION 074 — Método Prolu aberto para o plano Starter.
-- Rodar no SQL Editor do Supabase ANTES de publicar o front (src/utils/
-- planos.js com ferramentas_mentoria = 'starter'). Idempotente.
-- Testes: diagnosticos/testar_migration_074.sql.
-- Desfazer: diagnosticos/desfazer_migration_074.sql.
--
-- O que muda: empresa_libera() passa a liberar 'ferramentas_mentoria'
-- (Plano Prático, Cliente Ideal e Agente Prolu) a partir do Starter. Antes:
-- Mentoria. Todos os outros recursos ficam idênticos à migration_063.
-- A regra de conta ativa continua: conta suspensa ou encerrando não libera.
--
-- Consequência automática (nenhuma policy é alterada aqui): as policies
-- RESTRICTIVE "plano libera insert/update/delete" da migration_045 em
-- plano_tags, plano_acoes (Plano Prático) e icp_perfis (Cliente Ideal)
-- passam a deixar o Starter gravar. As policies de papel dessas tabelas
-- continuam como estão. O Agente Prolu não tem regra no banco.
-- Cursos e acessos de curso não mudam.
-- ════════════════════════════════════════════════════════════════

create or replace function empresa_libera(p_empresa_id uuid, p_recurso text) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select e.status_conta = 'ativa'
       and plano_nivel(e.plano) >= plano_nivel(case p_recurso
             when 'painel_comercial'     then 'pro'
             when 'indicadores'          then 'pro'
             when 'selo_removivel'       then 'pro'
             when 'equipe_convites'      then 'business'
             when 'base_propria'         then 'business'
             when 'kb_painel'            then 'business'
             when 'gestao_projetos'      then 'business'
             when 'ferramentas_mentoria' then 'starter'
           end)
      from empresas e
     where e.id = p_empresa_id
  ), false)
$$;
revoke all on function empresa_libera(uuid, text) from public, anon;
grant execute on function empresa_libera(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
