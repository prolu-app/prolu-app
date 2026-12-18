-- ════════════════════════════════════════════════════════════════
-- Testes da migration_075 (Prolu 30). UM BLOCO DE CADA VEZ.
--   Bloco 0: rode ANTES da 075 e anote as duas linhas (assinatura do
--            Plano Prático). Se a 075 já rodou, pule.
--   Bloco 1: rode DEPOIS da 075. Só lê. Todas as linhas com ok = true, e a
--            assinatura do Plano Prático IGUAL à do bloco 0.
--   Bloco 2: rode DEPOIS da 075. Termina SEMPRE com um erro "RESULTADO …"
--            de propósito: o relatório vem na mensagem e o erro desfaz tudo.
--            Cria, só dentro da transação, 4 escritórios "TESTE 075 …" com
--            usuários de teste e salva um modelo de teste. Não toca em
--            escritório de cliente e não deixa nada gravado.
-- ════════════════════════════════════════════════════════════════


-- ── 0. Assinatura do Plano Prático (rodar ANTES e DEPOIS; tem de ser igual) ──
select 'estrutura' as item, md5(string_agg(x, '|' order by x)) as assinatura from (
  select 'col:' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '')
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('plano_tags', 'plano_acoes', 'plano_modelo_tags', 'plano_modelo_acoes', 'plano_modelo_meta')
  union all
  select 'pol:' || tablename || '.' || policyname || ':' || permissive || ':' || cmd || ':' || array_to_string(roles, ',')
         || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '')
    from pg_policies
   where schemaname = 'public'
     and tablename in ('plano_tags', 'plano_acoes', 'plano_modelo_tags', 'plano_modelo_acoes', 'plano_modelo_meta')
  union all
  select 'idx:' || indexname || ':' || indexdef
    from pg_indexes
   where schemaname = 'public'
     and tablename in ('plano_tags', 'plano_acoes', 'plano_modelo_tags', 'plano_modelo_acoes', 'plano_modelo_meta')
  union all
  select 'fn:' || p.proname || ':' || md5(pg_get_functiondef(p.oid))
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('copiar_plano_modelo', 'empresas_copia_plano_modelo', 'admin_plano_modelo', 'admin_salvar_plano_modelo')
  union all
  select 'trg:' || tgname || ':' || tgenabled::text
    from pg_trigger
   where tgrelid = 'public.empresas'::regclass and not tgisinternal and tgname = 'empresas_copia_plano_modelo'
) s(x)
union all
select 'linhas (tags, ações, modelo)',
       (select count(*) from plano_tags) || ' / ' || (select count(*) from plano_acoes) || ' / '
       || (select count(*) from plano_modelo_tags) || '+' || (select count(*) from plano_modelo_acoes);


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'tabelas novas existem (6)' as item,
       (select count(*) = 6 from pg_tables where schemaname = 'public'
         and tablename in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes',
                           'prolu30_modelo_tags', 'prolu30_modelo_acoes', 'prolu30_modelo_meta')) as ok
union all select 'RLS ligada nas 6 tabelas novas',
       (select count(*) = 6 from pg_class c
         where c.relnamespace = 'public'::regnamespace and c.relrowsecurity
           and c.relname in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes',
                             'prolu30_modelo_tags', 'prolu30_modelo_acoes', 'prolu30_modelo_meta'))
-- Diferença esperada: prolu30_acoes tem "prazo" (date, aceita nulo), que o
-- plano_acoes de produção não tem (a migration_005 não foi aplicada lá). Só
-- ela é aceita: o resto compara nome, tipo e nulabilidade. Se um dia o
-- plano_acoes ganhar "prazo" date nulável (005 aplicada), continua true.
union all select 'colunas de prolu30_acoes = plano_acoes + prazo (date, aceita nulo)',
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'prolu30_acoes'
                  and column_name = 'prazo' and data_type = 'date' and is_nullable = 'YES')
       and (select string_agg(column_name || ':' || data_type || ':' || is_nullable, ',' order by column_name)
              from information_schema.columns
             where table_schema = 'public' and table_name = 'prolu30_acoes' and column_name <> 'prazo')
         = (select string_agg(column_name || ':' || data_type || ':' || is_nullable, ',' order by column_name)
              from information_schema.columns
             where table_schema = 'public' and table_name = 'plano_acoes'
               and not (column_name = 'prazo' and data_type = 'date' and is_nullable = 'YES'))
union all select 'colunas de prolu30_tags = plano_tags',
       (select string_agg(column_name || ':' || data_type, ',' order by column_name) from information_schema.columns
         where table_schema = 'public' and table_name = 'prolu30_tags')
       = (select string_agg(column_name || ':' || data_type, ',' order by column_name) from information_schema.columns
         where table_schema = 'public' and table_name = 'plano_tags')
union all select 'tag única por escritório (prolu30_tags_nome_unico)',
       exists (select 1 from pg_indexes where tablename = 'prolu30_tags' and indexname = 'prolu30_tags_nome_unico')
union all select 'policies RESTRICTIVE em prolu30_tags e prolu30_acoes (5 em cada)',
       (select count(*) = 10 from pg_policies
         where tablename in ('prolu30_tags', 'prolu30_acoes') and permissive = 'RESTRICTIVE')
union all select 'gravação exige empresa_tem_prolu30 (insert, update, delete nas duas tabelas)',
       (select count(*) = 6 from pg_policies
         where tablename in ('prolu30_tags', 'prolu30_acoes') and permissive = 'RESTRICTIVE'
           and cmd in ('INSERT', 'UPDATE', 'DELETE')
           and coalesce(qual, with_check) like '%empresa_tem_prolu30%')
union all select 'funções novas são DEFINER com search_path (7)',
       (select count(*) = 7 from pg_proc
         where pronamespace = 'public'::regnamespace and prosecdef
           and proconfig::text like '%search_path=public%'
           and proname in ('empresa_tem_prolu30', 'copiar_prolu30_modelo', 'ativar_prolu30', 'desativar_prolu30',
                           'admin_prolu30_modelo', 'admin_salvar_prolu30_modelo', 'conta_atual'))
union all select 'anon NÃO executa nenhuma função nova',
       not has_function_privilege('anon', 'public.ativar_prolu30(uuid, text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.desativar_prolu30(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.empresa_tem_prolu30(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.admin_prolu30_modelo()', 'EXECUTE')
       and not has_function_privilege('anon', 'public.admin_salvar_prolu30_modelo(jsonb, jsonb)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.conta_atual()', 'EXECUTE')
union all select 'authenticated NÃO executa copiar_prolu30_modelo',
       not has_function_privilege('authenticated', 'public.copiar_prolu30_modelo(uuid)', 'EXECUTE')
union all select 'authenticated NÃO grava direto em empresa_prolu30',
       not has_table_privilege('authenticated', 'public.empresa_prolu30', 'INSERT')
       and not has_table_privilege('authenticated', 'public.empresa_prolu30', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.empresa_prolu30', 'DELETE')
union all select 'conta_atual() devolve as 4 colunas de antes + prolu30_ativo',
       (select pg_get_function_result('public.conta_atual()'::regprocedure))
       = 'TABLE(empresa_id uuid, nome text, plano text, status_conta text, prolu30_ativo boolean)'
union all select 'Plano Prático: as 8 policies restritivas de antes continuam (021 e 045)',
       (select count(*) = 8 from pg_policies
         where tablename in ('plano_tags', 'plano_acoes') and permissive = 'RESTRICTIVE')
union all select 'Plano Prático: gatilho de cópia na criação do escritório continua',
       exists (select 1 from pg_trigger where tgrelid = 'public.empresas'::regclass and tgname = 'empresas_copia_plano_modelo');


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 075 — falhas: 0 de 50") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_a uuid; v_b uuid; v_d uuid; v_h uuid;  -- A ativado, B ativado e desativado, D nunca ativado, H casa do admin
  v_ma uuid := gen_random_uuid(); v_ga uuid := gen_random_uuid(); v_ca uuid := gen_random_uuid();
  v_mb uuid := gen_random_uuid(); v_md uuid := gen_random_uuid(); v_gd uuid := gen_random_uuid();
  v_p uuid := gen_random_uuid(); v_p_id uuid;
  v_acao_a uuid; v_acao_a2 uuid; v_tag_a uuid;
  r record; v_val text; v_cmd_ok boolean; v_check boolean; v_msg text; v_res text; v_ok boolean;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  -- escritórios e pessoas de teste (como postgres: sem RLS)
  insert into empresas (nome, plano) values ('TESTE 075 A ativado', 'starter') returning id into v_a;
  insert into empresas (nome, plano) values ('TESTE 075 B desativado', 'pro') returning id into v_b;
  insert into empresas (nome, plano) values ('TESTE 075 D sem ativação', 'mentoria') returning id into v_d;
  insert into empresas (nome, plano) values ('TESTE 075 H casa', 'consultoria') returning id into v_h;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select f.a, c_inst, 'authenticated', 'authenticated', f.e, '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
    from (values (v_ma, 'teste075.ma@exemplo.invalid'), (v_ga, 'teste075.ga@exemplo.invalid'),
                 (v_ca, 'teste075.ca@exemplo.invalid'), (v_mb, 'teste075.mb@exemplo.invalid'),
                 (v_md, 'teste075.md@exemplo.invalid'), (v_gd, 'teste075.gd@exemplo.invalid'),
                 (v_p,  'teste075.p@exemplo.invalid')) as f(a, e);

  insert into usuarios (auth_id, empresa_id, nome, email, role) values
    (v_ma, v_a, 'Teste 075 master A', 'teste075.ma@exemplo.invalid', 'master'),
    (v_ga, v_a, 'Teste 075 gestor A', 'teste075.ga@exemplo.invalid', 'gestor'),
    (v_ca, v_a, 'Teste 075 comum A',  'teste075.ca@exemplo.invalid', 'comum'),
    (v_mb, v_b, 'Teste 075 master B', 'teste075.mb@exemplo.invalid', 'master'),
    (v_md, v_d, 'Teste 075 master D', 'teste075.md@exemplo.invalid', 'master'),
    (v_gd, v_d, 'Teste 075 gestor D', 'teste075.gd@exemplo.invalid', 'gestor');
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_p, v_h, 'Teste 075 admin', 'teste075.p@exemplo.invalid', 'prolu_admin') returning id into v_p_id;

  -- como prolu_admin: modelo de teste (2 tags, 3 ações), ativa A e B, desativa B
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_p, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform admin_salvar_prolu30_modelo(
    '[{"chave":"t1","nome":"Precificação","cor":"#3a6ea5"},{"chave":"t2","nome":"Página","cor":"#8050a0"}]'::jsonb,
    '[{"texto":"Modelo 075 ação 1","status":"pend","tag_chave":"t1"},
      {"texto":"Modelo 075 ação 2","status":"prog","tag_chave":"t2"},
      {"texto":"Modelo 075 ação 3","status":"pend","tag_chave":null}]'::jsonb);
  perform ativar_prolu30(v_a, '2027-01');
  perform ativar_prolu30(v_b);
  perform desativar_prolu30(v_b);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  select id into v_acao_a from prolu30_acoes where empresa_id = v_a order by ordem limit 1;
  select id into v_acao_a2 from prolu30_acoes where empresa_id = v_a order by ordem desc limit 1;
  select id into v_tag_a from prolu30_tags where empresa_id = v_a order by created_at limit 1;

  -- cada cenário: prep (como postgres), sql (como o ator), verifica (como postgres);
  -- tudo numa subtransação desfeita no fim do cenário
  for r in select * from (values
    -- ── estado inicial ──
    ('ativação copiou o modelo para A (2 tags, 3 ações, na ordem)', 'passa', 'postgres', null::uuid, null::text,
      format($q$select (select count(*) from prolu30_tags where empresa_id = %1$L) || '/' ||
                       (select string_agg(texto, ',' order by ordem) from prolu30_acoes where empresa_id = %1$L)$q$, v_a),
      '2/Modelo 075 ação 1,Modelo 075 ação 2,Modelo 075 ação 3', null::text),
    ('ação copiada mantém a tag do modelo', 'passa', 'postgres', null, null,
      format($q$select t.nome from prolu30_acoes a join prolu30_tags t on t.id = a.tag_id where a.id = %L$q$, v_acao_a),
      'Precificação', null),
    ('ativação grava turma, quem ativou e a marca da cópia', 'passa', 'postgres', null, null,
      format($q$select turma || '/' || (ativado_por = %L) || '/' || (acoes_copiadas_em is not null) from empresa_prolu30 where empresa_id = %L$q$, v_p_id, v_a),
      '2027-01/true/true', null),
    ('empresa_tem_prolu30: A sim, B (desativado) e D não', 'passa', 'postgres', null, null,
      format('select empresa_tem_prolu30(%L) || %L || empresa_tem_prolu30(%L) || %L || empresa_tem_prolu30(%L)', v_a, '/', v_b, '/', v_d),
      'true/false/false', null),
    -- ── A ativado: master e gestor leem e gravam; comum não ──
    ('master A lê as ações de A', 'passa', 'authenticated', v_ma, null,
      format('select count(*)::text from prolu30_acoes where empresa_id = %L', v_a), '3', null),
    ('gestor A lê as ações de A', 'passa', 'authenticated', v_ga, null,
      format('select count(*)::text from prolu30_acoes where empresa_id = %L', v_a), '3', null),
    ('comum A NÃO lê ações', 'passa', 'authenticated', v_ca, null,
      'select count(*)::text from prolu30_acoes', '0', null),
    ('comum A NÃO lê tags', 'passa', 'authenticated', v_ca, null,
      'select count(*)::text from prolu30_tags', '0', null),
    ('master A cria tag', 'passa', 'authenticated', v_ma, null,
      format($q$insert into prolu30_tags (empresa_id, nome) values (%L, 'Nova 075') returning 'ok'$q$, v_a), 'ok', null),
    ('master A NÃO repete nome de tag', 'falha', 'authenticated', v_ma, null,
      format($q$insert into prolu30_tags (empresa_id, nome) values (%L, ' precificação ') returning 'ok'$q$, v_a), null, null),
    ('gestor A cria ação', 'passa', 'authenticated', v_ga, null,
      format($q$insert into prolu30_acoes (empresa_id, texto) values (%L, 'Ação do gestor') returning 'ok'$q$, v_a), 'ok', null),
    ('gestor A altera ação', 'passa', 'authenticated', v_ga, null,
      format($q$with x as (update prolu30_acoes set status = 'done' where id = %L returning 1) select count(*)::text from x$q$, v_acao_a), '1',
      format($q$select status = 'done' from prolu30_acoes where id = %L$q$, v_acao_a)),
    ('master A apaga ação', 'passa', 'authenticated', v_ma, null,
      format('with x as (delete from prolu30_acoes where id = %L returning 1) select count(*)::text from x', v_acao_a2), '1', null),
    ('master A apaga tag (ações ficam sem tag)', 'passa', 'authenticated', v_ma, null,
      format('with x as (delete from prolu30_tags where id = %L returning 1) select count(*)::text from x', v_tag_a), '1',
      format('select tag_id is null from prolu30_acoes where id = %L', v_acao_a)),
    ('comum A NÃO cria ação', 'falha', 'authenticated', v_ca, null,
      format($q$insert into prolu30_acoes (empresa_id, texto) values (%L, 'x') returning 'ok'$q$, v_a), null, null),
    ('comum A NÃO altera ação', 'passa', 'authenticated', v_ca, null,
      format($q$with x as (update prolu30_acoes set texto = 'x' where id = %L returning 1) select count(*)::text from x$q$, v_acao_a), '0', null),
    ('comum A NÃO apaga ação', 'passa', 'authenticated', v_ca, null,
      format('with x as (delete from prolu30_acoes where id = %L returning 1) select count(*)::text from x', v_acao_a), '0', null),
    -- ── outro escritório e anon ──
    ('master D (outro escritório) NÃO lê A', 'passa', 'authenticated', v_md, null,
      format('select count(*)::text from prolu30_acoes where empresa_id = %L', v_a), '0', null),
    ('master D NÃO cria ação em A', 'falha', 'authenticated', v_md, null,
      format($q$insert into prolu30_acoes (empresa_id, texto) values (%L, 'x') returning 'ok'$q$, v_a), null, null),
    ('master D NÃO altera ação de A', 'passa', 'authenticated', v_md, null,
      format($q$with x as (update prolu30_acoes set texto = 'x' where id = %L returning 1) select count(*)::text from x$q$, v_acao_a), '0', null),
    ('anon NÃO lê prolu30_acoes', 'falha', 'anon', null, null,
      'select count(*)::text from prolu30_acoes', null, null),
    ('anon NÃO cria ação', 'falha', 'anon', null, null,
      format($q$insert into prolu30_acoes (empresa_id, texto) values (%L, 'x') returning 'ok'$q$, v_a), null, null),
    ('prolu_admin lê as ações de A (suporte)', 'passa', 'authenticated', v_p, null,
      format('select count(*)::text from prolu30_acoes where empresa_id = %L', v_a), '3', null),
    ('prolu_admin NÃO grava na lista de A', 'falha', 'authenticated', v_p, null,
      format($q$insert into prolu30_acoes (empresa_id, texto) values (%L, 'x') returning 'ok'$q$, v_a), null, null),
    -- ── sem ativação / desativado ──
    ('master D (sem ativação) NÃO cria tag', 'falha', 'authenticated', v_md, null,
      format($q$insert into prolu30_tags (empresa_id, nome) values (%L, 'x') returning 'ok'$q$, v_d), null, null),
    ('gestor D (sem ativação) NÃO cria ação', 'falha', 'authenticated', v_gd, null,
      format($q$insert into prolu30_acoes (empresa_id, texto) values (%L, 'x') returning 'ok'$q$, v_d), null, null),
    ('master B (desativado) NÃO lê as ações que tinha', 'passa', 'authenticated', v_mb, null,
      'select count(*)::text from prolu30_acoes', '0', null),
    ('master B (desativado) NÃO cria ação', 'falha', 'authenticated', v_mb, null,
      format($q$insert into prolu30_acoes (empresa_id, texto) values (%L, 'x') returning 'ok'$q$, v_b), null, null),
    ('desativar preservou os dados de B', 'passa', 'postgres', null, null,
      format('select count(*)::text from prolu30_acoes where empresa_id = %L', v_b), '3', null),
    ('conta suspensa: master A NÃO lê', 'passa', 'authenticated', v_ma,
      format($q$update empresas set status_conta = 'suspensa' where id = %L$q$, v_a),
      'select count(*)::text from prolu30_acoes', '0', null),
    -- ── ativar e desativar: só prolu_admin ──
    ('master NÃO ativa', 'falha', 'authenticated', v_md, null,
      format('select ativar_prolu30(%L)::text', v_d), null, null),
    ('gestor NÃO ativa', 'falha', 'authenticated', v_gd, null,
      format('select ativar_prolu30(%L)::text', v_d), null, null),
    ('comum NÃO ativa', 'falha', 'authenticated', v_ca, null,
      format('select ativar_prolu30(%L)::text', v_d), null, null),
    ('anon NÃO ativa', 'falha', 'anon', null, null,
      format('select ativar_prolu30(%L)::text', v_d), null, null),
    ('master NÃO desativa', 'falha', 'authenticated', v_ma, null,
      format('select desativar_prolu30(%L)::text', v_a), null, null),
    ('gestor NÃO desativa', 'falha', 'authenticated', v_ga, null,
      format('select desativar_prolu30(%L)::text', v_a), null, null),
    ('master NÃO ativa por escrita direta em empresa_prolu30', 'falha', 'authenticated', v_md, null,
      format($q$insert into empresa_prolu30 (empresa_id) values (%L) returning 'ok'$q$, v_d), null, null),
    ('master NÃO lê nem edita o modelo', 'falha', 'authenticated', v_ma, null,
      'select admin_prolu30_modelo()::text', null, null),
    ('authenticated NÃO chama copiar_prolu30_modelo', 'falha', 'authenticated', v_p, null,
      format('select copiar_prolu30_modelo(%L)::text', v_d), null, null),
    ('ativar escritório inexistente é recusado', 'falha', 'authenticated', v_p, null,
      format('select ativar_prolu30(%L)::text', gen_random_uuid()), null, null),
    -- ── idempotência e regra do modelo ──
    ('ativar A de novo: sem duplicar e com a data original', 'passa', 'authenticated', v_p,
      format($q$update empresa_prolu30 set ativado_em = '2026-01-15 10:00:00+00' where empresa_id = %L$q$, v_a),
      format($q$select (ativar_prolu30(%L, '2027-02')->>'acoes_copiadas')$q$, v_a), '0',
      format($q$select (select count(*) from prolu30_acoes where empresa_id = %1$L) = 3
                   and (select ativado_em = '2026-01-15 10:00:00+00'::timestamptz and turma = '2027-02' and ativo from empresa_prolu30 where empresa_id = %1$L)$q$,
             v_a)),
    ('reativar B: dados de volta, sem nova cópia', 'passa', 'authenticated', v_p, null,
      format($q$select (ativar_prolu30(%L)->>'ativo')$q$, v_b), 'true',
      format($q$select (select count(*) from prolu30_acoes where empresa_id = %1$L) = 3
                   and empresa_tem_prolu30(%1$L)$q$, v_b)),
    ('modelo novo vale na próxima ativação e não muda A', 'passa', 'authenticated', v_p,
      $q$delete from prolu30_modelo_acoes; delete from prolu30_modelo_tags;
         insert into prolu30_modelo_acoes (texto, ordem) values ('Modelo 075 novo', 0)$q$,
      format($q$select (ativar_prolu30(%L)->>'acoes_copiadas')$q$, v_d), '1',
      format($q$select (select string_agg(texto, ',') from prolu30_acoes where empresa_id = %L) = 'Modelo 075 novo'
                   and (select string_agg(texto, ',' order by ordem) from prolu30_acoes where empresa_id = %L)
                       = 'Modelo 075 ação 1,Modelo 075 ação 2,Modelo 075 ação 3'$q$, v_d, v_a)),
    ('escritório que apagou tudo não recebe o modelo de novo', 'passa', 'authenticated', v_p,
      format('delete from prolu30_acoes where empresa_id = %1$L; delete from prolu30_tags where empresa_id = %1$L', v_a),
      format($q$select (ativar_prolu30(%L)->>'acoes_copiadas')$q$, v_a), '0',
      format('select not exists (select 1 from prolu30_acoes where empresa_id = %L)', v_a)),
    -- ── modelo vazio na ativação: sem marca de cópia, recebe quando o modelo tiver tarefas ──
    ('modelo vazio: ativar NÃO grava a marca de cópia', 'passa', 'authenticated', v_p,
      'delete from prolu30_modelo_acoes; delete from prolu30_modelo_tags',
      format($q$select (ativar_prolu30(%L)->>'acoes_copiadas')$q$, v_d), '0',
      format($q$select (select acoes_copiadas_em is null and ativo from empresa_prolu30 where empresa_id = %1$L)
                   and not exists (select 1 from prolu30_acoes where empresa_id = %1$L)$q$, v_d)),
    ('ativado com modelo vazio: ativar de novo com o modelo preenchido copia', 'passa', 'authenticated', v_p,
      format($q$delete from prolu30_modelo_acoes; delete from prolu30_modelo_tags;
         select set_config('request.jwt.claims', %L, true);
         select ativar_prolu30(%L);
         update empresa_prolu30 set ativado_em = '2026-01-15 10:00:00+00' where empresa_id = %2$L;
         insert into prolu30_modelo_acoes (texto, ordem) values ('Modelo 075 tardio', 0)$q$,
         jsonb_build_object('sub', v_p, 'role', 'authenticated')::text, v_d),
      format($q$select (ativar_prolu30(%L)->>'acoes_copiadas')$q$, v_d), '1',
      format($q$select (select string_agg(texto, ',') from prolu30_acoes where empresa_id = %1$L) = 'Modelo 075 tardio'
                   and (select acoes_copiadas_em is not null and ativado_em = '2026-01-15 10:00:00+00'::timestamptz
                          from empresa_prolu30 where empresa_id = %1$L)$q$, v_d)),
    ('ativado com modelo vazio: reativar com o modelo preenchido copia', 'passa', 'authenticated', v_p,
      format($q$delete from prolu30_modelo_acoes; delete from prolu30_modelo_tags;
         select set_config('request.jwt.claims', %L, true);
         select ativar_prolu30(%L); select desativar_prolu30(%2$L);
         insert into prolu30_modelo_acoes (texto, ordem) values ('Modelo 075 tardio', 0)$q$,
         jsonb_build_object('sub', v_p, 'role', 'authenticated')::text, v_d),
      format($q$select (ativar_prolu30(%L)->>'acoes_copiadas')$q$, v_d), '1',
      format($q$select empresa_tem_prolu30(%1$L)
                   and (select count(*) from prolu30_acoes where empresa_id = %1$L) = 1$q$, v_d)),
    ('desativar é idempotente e não apaga nada', 'passa', 'authenticated', v_p, null,
      format($q$select desativar_prolu30(%1$L)::text || desativar_prolu30(%1$L)::text$q$, v_a), null,
      format($q$select (select count(*) from prolu30_acoes where empresa_id = %1$L) = 3
                   and not empresa_tem_prolu30(%1$L)$q$, v_a)),
    -- ── conta_atual ──
    ('conta_atual: master A vê prolu30_ativo = true e o resto igual', 'passa', 'authenticated', v_ma, null,
      'select plano || ''/'' || status_conta || ''/'' || prolu30_ativo from conta_atual()', 'starter/ativa/true', null),
    ('conta_atual: master D vê prolu30_ativo = false', 'passa', 'authenticated', v_md, null,
      'select plano || ''/'' || prolu30_ativo from conta_atual()', 'mentoria/false', null)
  ) as c(nome, esperado, papel, ator, prep, sql, resultado, verifica) loop
    v_msg := null; v_val := null; v_cmd_ok := false; v_check := null;
    begin
      if r.prep is not null then execute r.prep; end if;
      begin
        if r.papel <> 'postgres' then
          perform set_config('request.jwt.claims',
            case when r.ator is null then jsonb_build_object('role', r.papel)
                 else jsonb_build_object('sub', r.ator, 'role', r.papel) end::text, true);
          execute format('set local role %I', r.papel);
        end if;
        execute r.sql into v_val;
        v_cmd_ok := true;
      exception when others then
        v_msg := sqlerrm;
      end;
      execute 'reset role';
      perform set_config('request.jwt.claims', '{}', true);
      if r.verifica is not null then
        execute r.verifica into v_check;
      end if;
      raise exception '__FIM__';
    exception when others then
      if sqlerrm <> '__FIM__' then
        v_check := false;
        v_msg := coalesce(v_msg || ' ', '') || '[verificação: ' || sqlerrm || ']';
      end if;
    end;

    v_res := case when v_cmd_ok then 'passa' else 'falha' end;
    v_ok := v_res = r.esperado
            and (r.resultado is null or not v_cmd_ok or v_val is not distinct from r.resultado)
            and (r.verifica is null or coalesce(v_check, false));
    v_total := v_total + 1;
    if v_ok then
      v_texto := v_texto || 'OK     ' || r.nome
                 || case when v_res = 'falha' then ' (' || coalesce(v_msg, '') || ')' else '' end || E'\n';
    else
      v_falhas := v_falhas + 1;
      v_texto := v_texto || 'FALHOU ' || r.nome || ' — esperado ' || r.esperado
                 || coalesce(' = ' || r.resultado, '') || ', veio: '
                 || case when v_cmd_ok then 'passou' || coalesce(' = ' || v_val, '') else coalesce(v_msg, '?') end
                 || case when r.verifica is not null and not coalesce(v_check, false) then ' (verificação falhou)' else '' end
                 || E'\n';
    end if;
  end loop;

  raise exception E'RESULTADO DA MIGRATION 075 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
