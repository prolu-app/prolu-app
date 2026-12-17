-- ════════════════════════════════════════════════════════════════
-- DESFAZER MIGRATION 074 — volta 'ferramentas_mentoria' para a Mentoria
-- (empresa_libera() igual à migration_063). Rodar no SQL Editor.
--
-- ANTES: volte o front (src/utils/planos.js, ferramentas_mentoria =
-- 'mentoria'), senão o Starter vê as telas liberadas e o banco recusa a
-- gravação no Plano Prático e no Cliente Ideal.
-- Nada que o Starter gravou nesse meio-tempo é apagado: fica só leitura.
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
             when 'ferramentas_mentoria' then 'mentoria'
           end)
      from empresas e
     where e.id = p_empresa_id
  ), false)
$$;
revoke all on function empresa_libera(uuid, text) from public, anon;
grant execute on function empresa_libera(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
