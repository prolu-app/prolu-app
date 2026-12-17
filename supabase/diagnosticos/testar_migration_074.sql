-- ════════════════════════════════════════════════════════════════
-- Testes da migration_074 (Método Prolu no Starter). Rodar DEPOIS dela.
-- UM BLOCO DE CADA VEZ.
--   Bloco 1 só lê.
--   Bloco 2 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Ele cria, só dentro da transação, 15 escritórios temporários
--   ("TESTE 074 …": 5 planos x 3 situações de conta) e compara
--   empresa_libera() com a matriz anterior (migration_063) para todos os
--   recursos. Não toca em escritório de cliente.
-- ════════════════════════════════════════════════════════════════


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'empresa_libera é DEFINER com search_path' as item,
       (select prosecdef and proconfig::text like '%search_path=public%'
          from pg_proc where oid = 'public.empresa_libera(uuid, text)'::regprocedure) as ok
union all select 'authenticated executa empresa_libera, anon NÃO',
       has_function_privilege('authenticated', 'public.empresa_libera(uuid, text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.empresa_libera(uuid, text)', 'EXECUTE')
union all select 'ferramentas_mentoria mapeado para starter',
       pg_get_functiondef('public.empresa_libera(uuid, text)'::regprocedure) like '%''ferramentas_mentoria'' then ''starter''%'
union all select 'policies RESTRICTIVE do método (plano_tags, plano_acoes, icp_perfis) continuam (9)',
       (select count(*) = 9 from pg_policies
         where tablename in ('plano_tags', 'plano_acoes', 'icp_perfis')
           and permissive = 'RESTRICTIVE'
           and coalesce(qual, '') || coalesce(with_check, '') like '%ferramentas_mentoria%');


-- ── 2. Matriz (esperado: erro "RESULTADO DA MIGRATION 074 — falhas: 0 de 212") ──
do $matriz$
declare
  v_planos constant text[] := array['starter', 'pro', 'business', 'mentoria', 'consultoria'];
  v_status constant text[] := array['ativa', 'suspensa', 'encerrando'];
  -- todos os recursos de src/utils/planos.js (RECURSOS), um desconhecido e o nulo
  v_recursos constant text[] := array[
    'crm_precificacao', 'minha_pagina', 'formularios_whatsapp', 'base_conhecimento',
    'selo_removivel', 'painel_comercial', 'indicadores', 'equipe_convites',
    'base_propria', 'kb_painel', 'gestao_projetos', 'ferramentas_mentoria',
    'recurso_inexistente'];
  v_id uuid;
  p text; s text; rc text;
  v_antes boolean; v_agora boolean; v_esperado boolean;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
  v_metodo_ok int := 0;
begin
  foreach p in array v_planos loop
    foreach s in array v_status loop
      insert into empresas (nome, plano, status_conta)
      values (format('TESTE 074 %s %s', p, s), p, s)
      returning id into v_id;
      -- o gatilho de plano (045) só age em chamadas pela API; confere mesmo assim
      update empresas set plano = p, status_conta = s where id = v_id;

      foreach rc in array v_recursos loop
        -- matriz ANTERIOR (empresa_libera da migration_063), calculada aqui
        v_antes := coalesce(s = 'ativa' and plano_nivel(p) >= plano_nivel(case rc
                     when 'painel_comercial'     then 'pro'
                     when 'indicadores'          then 'pro'
                     when 'selo_removivel'       then 'pro'
                     when 'equipe_convites'      then 'business'
                     when 'base_propria'         then 'business'
                     when 'kb_painel'            then 'business'
                     when 'gestao_projetos'      then 'business'
                     when 'ferramentas_mentoria' then 'mentoria'
                   end), false);
        v_esperado := case when rc = 'ferramentas_mentoria' then s = 'ativa' else v_antes end;
        v_agora := empresa_libera(v_id, rc);

        v_total := v_total + 1;
        if v_agora is distinct from v_esperado then
          v_falhas := v_falhas + 1;
          v_texto := v_texto || format('FALHOU %s / %s / %s: esperado %s, veio %s', p, s, rc, v_esperado, v_agora) || E'\n';
        end if;
        if rc = 'ferramentas_mentoria' and s = 'ativa' and v_agora then
          v_metodo_ok := v_metodo_ok + 1;
        end if;
      end loop;

      -- recurso nulo nunca libera
      v_total := v_total + 1;
      if empresa_libera(v_id, null) is distinct from false then
        v_falhas := v_falhas + 1;
        v_texto := v_texto || format('FALHOU %s / %s / null: liberou', p, s) || E'\n';
      end if;
    end loop;
  end loop;

  -- resumo do que mudou
  v_total := v_total + 1;
  if v_metodo_ok <> 5 then
    v_falhas := v_falhas + 1;
    v_texto := v_texto || format('FALHOU método liberado nos 5 planos com conta ativa: %s de 5', v_metodo_ok) || E'\n';
  else
    v_texto := v_texto || 'OK     Método Prolu liberado em Starter, Pro, Business, Mentoria e Consultoria (conta ativa)' || E'\n';
  end if;

  -- escritório inexistente
  v_total := v_total + 1;
  if empresa_libera(gen_random_uuid(), 'ferramentas_mentoria') is distinct from false then
    v_falhas := v_falhas + 1;
    v_texto := v_texto || 'FALHOU escritório inexistente liberou' || E'\n';
  end if;

  if v_falhas = 0 then
    v_texto := v_texto || 'OK     demais recursos iguais à matriz anterior; conta suspensa/encerrando sem acesso' || E'\n';
  end if;

  raise exception E'RESULTADO DA MIGRATION 074 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $matriz$;
