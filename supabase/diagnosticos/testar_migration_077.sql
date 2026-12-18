-- ════════════════════════════════════════════════════════════════
-- Testes da migration_077 (ativação dos bônus). UM BLOCO DE CADA VEZ.
--   Bloco 0: rode ANTES da 077 e anote a linha (assinatura do Prolu 30 da
--            075 e da 076). Rode de novo DEPOIS: tem de dar igual.
--   Bloco 1: rode DEPOIS da 077. Só lê. Todas as linhas com ok = true.
--   Bloco 2: rode DEPOIS da 077. Termina SEMPRE com um erro "RESULTADO …" de
--            propósito: o relatório vem na mensagem e o erro desfaz tudo.
--            Cria, só dentro da transação, escritórios "TESTE 077 …" e
--            usuários de teste (e-mails teste077.…@exemplo.invalid). Não toca
--            em escritório de cliente e não deixa nada gravado.
-- ════════════════════════════════════════════════════════════════


-- ── 0. Assinatura do Prolu 30 da 075 e da 076 (rodar ANTES e DEPOIS; tem de ser igual) ──
-- conta_atual fica de fora de propósito: a 077 acrescenta uma coluna nela
-- (o bloco 1 confere o que ela devolve).
select 'prolu 30 (075 e 076)' as item, md5(string_agg(x, '|' order by x)) as assinatura from (
  select 'col:' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '')
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes',
                        'prolu30_modelo_meta', 'prolu30_vitrine')
  union all
  select 'pol:' || tablename || '.' || policyname || ':' || permissive || ':' || cmd || ':' || array_to_string(roles, ',')
         || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '')
    from pg_policies
   where schemaname = 'public'
     and tablename in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes',
                       'prolu30_modelo_meta', 'prolu30_vitrine')
  union all
  select 'idx:' || indexname || ':' || indexdef
    from pg_indexes
   where schemaname = 'public'
     and tablename in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes',
                       'prolu30_modelo_meta', 'prolu30_vitrine')
  union all
  select 'fn:' || p.proname || ':' || md5(pg_get_functiondef(p.oid)) || ':' || coalesce(array_to_string(p.proacl, ','), '')
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('empresa_tem_prolu30', 'copiar_prolu30_modelo', 'ativar_prolu30', 'desativar_prolu30',
                       'admin_prolu30_modelo', 'admin_salvar_prolu30_modelo', 'salvar_prolu30_vitrine')
  union all
  select 'acl:' || c.relname || ':' || coalesce(array_to_string(c.relacl, ','), '')
    from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and c.relname in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes',
                       'prolu30_modelo_meta', 'prolu30_vitrine')
) s(x);


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'tabela empresa_bonus existe com RLS ligada' as item,
       coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.empresa_bonus')), false) as ok
union all select 'colunas: empresa_id, bonus, ativado_em, ativado_por, origem',
       (select string_agg(column_name || ':' || data_type || ':' || is_nullable, ',' order by column_name)
          from information_schema.columns where table_schema = 'public' and table_name = 'empresa_bonus')
       = 'ativado_em:timestamp with time zone:NO,ativado_por:uuid:YES,bonus:text:NO,empresa_id:uuid:NO,origem:text:NO'
union all select 'chave primária (empresa_id, bonus)',
       coalesce((select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = to_regclass('public.empresa_bonus') and contype = 'p'), '') = 'PRIMARY KEY (empresa_id, bonus)'
union all select 'empresa_id → empresas com on delete cascade',
       exists (select 1 from pg_constraint where conrelid = to_regclass('public.empresa_bonus') and contype = 'f'
                 and confrelid = 'public.empresas'::regclass and confdeltype = 'c')
union all select 'check dos 3 bônus e das 3 origens',
       exists (select 1 from pg_constraint where conrelid = to_regclass('public.empresa_bonus') and contype = 'c'
                 and pg_get_constraintdef(oid) like '%pagina_formulario%crm_precificacao%treinamentos%')
       and exists (select 1 from pg_constraint where conrelid = to_regclass('public.empresa_bonus') and contype = 'c'
                     and pg_get_constraintdef(oid) like '%usuario%backfill%admin%')
union all select 'padrões: ativado_em now(), origem usuario',
       (select string_agg(column_name || '=' || coalesce(column_default, ''), ',' order by column_name)
          from information_schema.columns where table_schema = 'public' and table_name = 'empresa_bonus'
           and column_name in ('ativado_em', 'origem')) = 'ativado_em=now(),origem=''usuario''::text'
union all select 'uma única policy, só de leitura',
       (select count(*) = 1 and bool_and(cmd = 'SELECT') from pg_policies where tablename = 'empresa_bonus')
union all select 'authenticated lê e NÃO grava direto',
       has_table_privilege('authenticated', 'public.empresa_bonus', 'SELECT')
       and not has_table_privilege('authenticated', 'public.empresa_bonus', 'INSERT')
       and not has_table_privilege('authenticated', 'public.empresa_bonus', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.empresa_bonus', 'DELETE')
union all select 'anon sem nenhum acesso à tabela',
       not has_table_privilege('anon', 'public.empresa_bonus', 'SELECT')
       and not has_table_privilege('anon', 'public.empresa_bonus', 'INSERT')
       and not has_table_privilege('anon', 'public.empresa_bonus', 'UPDATE')
       and not has_table_privilege('anon', 'public.empresa_bonus', 'DELETE')
union all select 'ativar_bonus e ativar_todos_bonus são DEFINER com search_path',
       coalesce((select bool_and(prosecdef and proconfig::text like '%search_path=public%') and count(*) = 2 from pg_proc
                  where oid in (to_regprocedure('public.ativar_bonus(text)'), to_regprocedure('public.ativar_todos_bonus(uuid)'))), false)
union all select 'authenticated executa as 2 RPCs, anon NÃO',
       has_function_privilege('authenticated', 'public.ativar_bonus(text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.ativar_todos_bonus(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.ativar_bonus(text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.ativar_todos_bonus(uuid)', 'EXECUTE')
union all select 'empresa_bonus_ativos é interna (nem authenticated nem anon executam)',
       not has_function_privilege('authenticated', 'public.empresa_bonus_ativos(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.empresa_bonus_ativos(uuid)', 'EXECUTE')
union all select 'conta_atual devolve o que devolvia + bonus_ativos text[]',
       coalesce((select pg_get_function_result(oid) from pg_proc where oid = to_regprocedure('public.conta_atual()')), '')
       = 'TABLE(empresa_id uuid, nome text, plano text, status_conta text, prolu30_ativo boolean, bonus_ativos text[])'
union all select 'conta_atual DEFINER com search_path; authenticated executa, anon NÃO',
       coalesce((select prosecdef and proconfig::text like '%search_path=public%' from pg_proc
                  where oid = to_regprocedure('public.conta_atual()')), false)
       and has_function_privilege('authenticated', 'public.conta_atual()', 'EXECUTE')
       and not has_function_privilege('anon', 'public.conta_atual()', 'EXECUTE')
union all select 'conta_atual ainda calcula prolu30_ativo pela 075',
       coalesce((select pg_get_functiondef(oid) like '%empresa_tem_prolu30(e.id)%' from pg_proc
                  where oid = to_regprocedure('public.conta_atual()')), false)
union all select 'sem gatilho novo em empresas (cadastro nasce sem bônus)',
       not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                    where t.tgrelid = 'public.empresas'::regclass and not t.tgisinternal
                      and pg_get_functiondef(p.oid) like '%empresa_bonus%')
union all select 'Prolu 30 continua no lugar (7 tabelas da 075 e da 076)',
       (select count(*) = 7 from pg_tables where schemaname = 'public'
         and tablename in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes',
                           'prolu30_modelo_meta', 'prolu30_vitrine'));


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 077 — falhas: 0 de 51") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_a uuid; v_b uuid; v_h uuid;  -- A e B escritórios de teste, H casa do admin
  v_ma uuid := gen_random_uuid(); v_ga uuid := gen_random_uuid(); v_ca uuid := gen_random_uuid();
  v_mb uuid := gen_random_uuid(); v_sem uuid := gen_random_uuid(); v_p uuid := gen_random_uuid();
  v_novo uuid := gen_random_uuid(); v_conv uuid := gen_random_uuid();
  v_ma_id uuid; v_p_id uuid;
  r record; v_val text; v_cmd_ok boolean; v_check boolean; v_msg text; v_res text; v_ok boolean;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  -- escritórios e pessoas de teste (como postgres: sem RLS). Criados depois
  -- da 077, nascem sem bônus, como um cadastro novo.
  insert into empresas (nome, plano) values ('TESTE 077 A', 'starter') returning id into v_a;
  insert into empresas (nome, plano) values ('TESTE 077 B', 'pro') returning id into v_b;
  insert into empresas (nome, plano) values ('TESTE 077 H casa', 'consultoria') returning id into v_h;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select f.a, c_inst, 'authenticated', 'authenticated', f.e, '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
    from (values (v_ma, 'teste077.ma@exemplo.invalid'), (v_ga, 'teste077.ga@exemplo.invalid'),
                 (v_ca, 'teste077.ca@exemplo.invalid'), (v_mb, 'teste077.mb@exemplo.invalid'),
                 (v_sem, 'teste077.sem@exemplo.invalid'), (v_p, 'teste077.p@exemplo.invalid'),
                 (v_novo, 'teste077.novo@exemplo.invalid'), (v_conv, 'teste077.conv@exemplo.invalid')) as f(a, e);

  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_ma, v_a, 'Teste 077 master A', 'teste077.ma@exemplo.invalid', 'master') returning id into v_ma_id;
  insert into usuarios (auth_id, empresa_id, nome, email, role) values
    (v_ga, v_a, 'Teste 077 gestor A', 'teste077.ga@exemplo.invalid', 'gestor'),
    (v_ca, v_a, 'Teste 077 comum A',  'teste077.ca@exemplo.invalid', 'comum'),
    (v_mb, v_b, 'Teste 077 master B', 'teste077.mb@exemplo.invalid', 'master'),
    (v_sem, null, 'Teste 077 sem escritório', 'teste077.sem@exemplo.invalid', 'master');
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_p, v_h, 'Teste 077 admin', 'teste077.p@exemplo.invalid', 'prolu_admin') returning id into v_p_id;
  -- v_novo e v_conv só têm login: concluem o cadastro nos cenários

  -- cada cenário: prep (como postgres), sql (como o ator), verifica (como postgres);
  -- tudo numa subtransação desfeita no fim do cenário
  for r in select * from (values
    -- ── backfill ──
    ('backfill: todo escritório que já existia tem os 3 bônus com origem backfill', 'passa', 'postgres', null::uuid, null::text,
      $q$select count(*)::text from empresas e
          where coalesce(e.created_at, '-infinity') <= (select min(ativado_em) from empresa_bonus where origem = 'backfill')
            and (select count(*) from empresa_bonus b where b.empresa_id = e.id and b.origem = 'backfill') <> 3$q$, '0', null::text),
    ('backfill: numa transação só (uma data) e sem quem ativou', 'passa', 'postgres', null, null,
      $q$select (count(distinct ativado_em) <= 1 and count(ativado_por) = 0)::text from empresa_bonus where origem = 'backfill'$q$,
      'true', null),
    ('backfill: nenhum escritório criado depois dele ganhou bônus de backfill', 'passa', 'postgres', null, null,
      $q$select count(*)::text from empresa_bonus b join empresas e on e.id = b.empresa_id
          where b.origem = 'backfill' and e.created_at > b.ativado_em$q$, '0', null),
    ('escritório novo nasce sem bônus', 'passa', 'postgres', null, null,
      format('select count(*)::text from empresa_bonus where empresa_id in (%L, %L)', v_a, v_b), '0', null),
    -- ── conta_atual ──
    ('conta_atual: o que já devolvia continua igual (master A)', 'passa', 'authenticated', v_ma, null,
      format($q$select (empresa_id = %L and nome = 'TESTE 077 A' and plano = 'starter' and status_conta = 'ativa'
                        and prolu30_ativo = false)::text from conta_atual()$q$, v_a), 'true', null),
    ('conta_atual: prolu30_ativo continua vindo da 075', 'passa', 'authenticated', v_ma,
      format('insert into empresa_prolu30 (empresa_id) values (%L)', v_a),
      'select prolu30_ativo::text from conta_atual()', 'true', null),
    ('conta_atual: bonus_ativos vazio no escritório novo', 'passa', 'authenticated', v_ma, null,
      'select bonus_ativos::text from conta_atual()', '{}', null),
    ('conta_atual: a equipe herda (gestor vê o que o master ativou)', 'passa', 'authenticated', v_ga,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'crm_precificacao')$q$, v_a),
      'select bonus_ativos::text from conta_atual()', '{crm_precificacao}', null),
    ('conta_atual: a equipe herda (comum também)', 'passa', 'authenticated', v_ca,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos'), (%L, 'pagina_formulario')$q$, v_a, v_a),
      'select bonus_ativos::text from conta_atual()', '{pagina_formulario,treinamentos}', null),
    ('conta_atual: anon NÃO executa', 'falha', 'anon', null, null,
      'select count(*)::text from conta_atual()', null, null),
    -- ── ativar_bonus: master ──
    ('master ativa um bônus e recebe a lista', 'passa', 'authenticated', v_ma, null,
      $q$select ativar_bonus('treinamentos')::text$q$, '{treinamentos}',
      format($q$select count(*) = 1 and bool_and(origem = 'usuario' and ativado_por = %L and ativado_em is not null)
                  from empresa_bonus where empresa_id = %L$q$, v_ma_id, v_a)),
    ('lista sempre na ordem página, CRM, treinamentos', 'passa', 'authenticated', v_ma,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos'), (%L, 'crm_precificacao')$q$, v_a, v_a),
      $q$select ativar_bonus('pagina_formulario')::text$q$, '{pagina_formulario,crm_precificacao,treinamentos}', null),
    ('idempotente: a segunda chamada não muda a data nem quem ativou', 'passa', 'authenticated', v_ma,
      format($q$insert into empresa_bonus (empresa_id, bonus, ativado_em, origem) values (%L, 'treinamentos', '2020-01-01', 'usuario')$q$, v_a),
      $q$select ativar_bonus('treinamentos')::text$q$, '{treinamentos}',
      format($q$select count(*) = 1 and bool_and(ativado_em = '2020-01-01' and ativado_por is null)
                  from empresa_bonus where empresa_id = %L$q$, v_a)),
    ('idempotente: chamar duas vezes seguidas deixa uma linha', 'passa', 'authenticated', v_ma, null,
      $q$select (ativar_bonus('crm_precificacao') = ativar_bonus('crm_precificacao'))::text$q$, 'true',
      format('select count(*) = 1 from empresa_bonus where empresa_id = %L', v_a)),
    ('ativar não cria página nem formulário (só marca)', 'passa', 'authenticated', v_ma, null,
      $q$select ativar_bonus('pagina_formulario')::text$q$, '{pagina_formulario}',
      format('select count(*) = 1 from empresa_bonus where empresa_id = %L', v_a)),
    -- ── ativar_bonus: recusas ──
    ('gestor NÃO ativa', 'falha', 'authenticated', v_ga, null,
      $q$select ativar_bonus('treinamentos')::text$q$, null,
      format('select count(*) = 0 from empresa_bonus where empresa_id = %L', v_a)),
    ('comum NÃO ativa', 'falha', 'authenticated', v_ca, null,
      $q$select ativar_bonus('treinamentos')::text$q$, null,
      format('select count(*) = 0 from empresa_bonus where empresa_id = %L', v_a)),
    ('prolu_admin NÃO ativa por ativar_bonus (usa ativar_todos_bonus)', 'falha', 'authenticated', v_p, null,
      $q$select ativar_bonus('treinamentos')::text$q$, null,
      format('select count(*) = 0 from empresa_bonus where empresa_id = %L', v_h)),
    ('master de OUTRO escritório só ativa no dele (A fica intacto)', 'passa', 'authenticated', v_mb, null,
      $q$select ativar_bonus('treinamentos')::text$q$, '{treinamentos}',
      format('select (select count(*) from empresa_bonus where empresa_id = %L) = 0 and (select count(*) from empresa_bonus where empresa_id = %L) = 1', v_a, v_b)),
    ('master de OUTRO escritório NÃO grava direto no escritório A', 'falha', 'authenticated', v_mb, null,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos') returning 'ok'$q$, v_a), null, null),
    ('usuário sem escritório NÃO ativa', 'falha', 'authenticated', v_sem, null,
      $q$select ativar_bonus('treinamentos')::text$q$, null, null),
    ('master de conta suspensa NÃO ativa', 'falha', 'authenticated', v_ma,
      format($q$update empresas set status_conta = 'suspensa' where id = %L$q$, v_a),
      $q$select ativar_bonus('treinamentos')::text$q$, null, null),
    ('bônus inválido é recusado', 'falha', 'authenticated', v_ma, null,
      $q$select ativar_bonus('cursos')::text$q$, null, null),
    ('bônus com maiúscula é recusado', 'falha', 'authenticated', v_ma, null,
      $q$select ativar_bonus('Treinamentos')::text$q$, null, null),
    ('bônus nulo é recusado', 'falha', 'authenticated', v_ma, null,
      'select ativar_bonus(null)::text', null, null),
    ('anon NÃO ativa', 'falha', 'anon', null, null,
      $q$select ativar_bonus('treinamentos')::text$q$, null, null),
    -- ── ativar_todos_bonus ──
    ('prolu_admin ativa tudo com origem admin', 'passa', 'authenticated', v_p, null,
      format('select ativar_todos_bonus(%L)::text', v_a), '{pagina_formulario,crm_precificacao,treinamentos}',
      format($q$select count(*) = 3 and bool_and(origem = 'admin' and ativado_por = %L) from empresa_bonus where empresa_id = %L$q$, v_p_id, v_a)),
    ('ativar tudo só completa o que falta (o já ativo fica como estava)', 'passa', 'authenticated', v_p,
      format($q$insert into empresa_bonus (empresa_id, bonus, ativado_em, ativado_por, origem)
                values (%L, 'treinamentos', '2020-01-01', %L, 'usuario')$q$, v_a, v_ma_id),
      format('select ativar_todos_bonus(%L)::text', v_a), '{pagina_formulario,crm_precificacao,treinamentos}',
      format($q$select (select origem || '|' || ativado_em::date || '|' || ativado_por from empresa_bonus where empresa_id = %L and bonus = 'treinamentos')
                     = 'usuario|2020-01-01|' || %L
                 and (select count(*) from empresa_bonus where empresa_id = %L and origem = 'admin') = 2$q$, v_a, v_ma_id, v_a)),
    ('ativar tudo duas vezes: idempotente', 'passa', 'authenticated', v_p, null,
      format('select (ativar_todos_bonus(%L) = ativar_todos_bonus(%L))::text', v_a, v_a), 'true',
      format('select count(*) = 3 from empresa_bonus where empresa_id = %L', v_a)),
    ('ativar tudo num escritório não mexe nos outros', 'passa', 'authenticated', v_p, null,
      format('select ativar_todos_bonus(%L)::text', v_a), '{pagina_formulario,crm_precificacao,treinamentos}',
      format('select count(*) = 0 from empresa_bonus where empresa_id = %L', v_b)),
    ('ativar tudo: escritório inexistente é recusado', 'falha', 'authenticated', v_p, null,
      format('select ativar_todos_bonus(%L)::text', gen_random_uuid()), null, null),
    ('ativar tudo: escritório nulo é recusado', 'falha', 'authenticated', v_p, null,
      'select ativar_todos_bonus(null)::text', null, null),
    ('master NÃO ativa tudo (nem no próprio escritório)', 'falha', 'authenticated', v_ma, null,
      format('select ativar_todos_bonus(%L)::text', v_a), null,
      format('select count(*) = 0 from empresa_bonus where empresa_id = %L', v_a)),
    ('gestor NÃO ativa tudo', 'falha', 'authenticated', v_ga, null,
      format('select ativar_todos_bonus(%L)::text', v_a), null, null),
    ('anon NÃO ativa tudo', 'falha', 'anon', null, null,
      format('select ativar_todos_bonus(%L)::text', v_a), null, null),
    -- ── leitura (RLS) ──
    ('master A lê só os bônus do escritório A', 'passa', 'authenticated', v_ma,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos'), (%L, 'treinamentos'), (%L, 'crm_precificacao')$q$, v_a, v_b, v_b),
      format('select count(*)::text || (bool_and(empresa_id = %L))::text from empresa_bonus where empresa_id in (%L, %L)', v_a, v_a, v_b), '1true', null),
    ('comum A lê os bônus do escritório', 'passa', 'authenticated', v_ca,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos')$q$, v_a),
      format('select count(*)::text from empresa_bonus where empresa_id = %L', v_a), '1', null),
    ('prolu_admin lê os bônus de qualquer escritório', 'passa', 'authenticated', v_p,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos'), (%L, 'treinamentos')$q$, v_a, v_b),
      format('select count(*)::text from empresa_bonus where empresa_id in (%L, %L)', v_a, v_b), '2', null),
    ('usuário sem escritório NÃO lê', 'passa', 'authenticated', v_sem,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos')$q$, v_a),
      format('select count(*)::text from empresa_bonus where empresa_id = %L', v_a), '0', null),
    ('conta suspensa NÃO lê', 'passa', 'authenticated', v_ma,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos');
                update empresas set status_conta = 'suspensa' where id = %L$q$, v_a, v_a),
      'select count(*)::text from empresa_bonus', '0', null),
    ('anon NÃO lê', 'falha', 'anon', null, null,
      'select count(*)::text from empresa_bonus', null, null),
    -- ── escrita direta recusada ──
    ('INSERT direto recusado (master)', 'falha', 'authenticated', v_ma, null,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos') returning 'ok'$q$, v_a), null, null),
    ('INSERT direto recusado (prolu_admin)', 'falha', 'authenticated', v_p, null,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos') returning 'ok'$q$, v_a), null, null),
    ('UPDATE direto recusado (master)', 'falha', 'authenticated', v_ma,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos')$q$, v_a),
      $q$update empresa_bonus set origem = 'admin' returning 'ok'$q$, null, null),
    ('DELETE direto recusado (master)', 'falha', 'authenticated', v_ma,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos')$q$, v_a),
      $q$delete from empresa_bonus returning 'ok'$q$, null, null),
    ('DELETE direto recusado (prolu_admin)', 'falha', 'authenticated', v_p,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos')$q$, v_a),
      $q$delete from empresa_bonus returning 'ok'$q$, null, null),
    -- ── cadastro e convite (completar_cadastro, sem mudança) ──
    ('cadastro novo: escritório nasce sem bônus', 'passa', 'authenticated', v_novo, null,
      $q$select (completar_cadastro('Teste 077 Novo', 'TESTE 077 NOVO', null, true)->>'convite')$q$, 'false',
      format($q$select exists (select 1 from usuarios where auth_id = %L and role = 'master' and empresa_id is not null)
                 and not exists (select 1 from empresa_bonus b join usuarios u on u.empresa_id = b.empresa_id where u.auth_id = %L)$q$, v_novo, v_novo)),
    ('cadastro novo: master ativa o primeiro bônus logo depois', 'passa', 'authenticated', v_novo,
      format($q$select set_config('request.jwt.claims', jsonb_build_object('sub', %L, 'role', 'authenticated')::text, true);
                select completar_cadastro('Teste 077 Novo', 'TESTE 077 NOVO', null, true)$q$, v_novo),
      $q$select ativar_bonus('treinamentos')::text$q$, '{treinamentos}',
      format($q$select count(*) = 1 and bool_and(b.origem = 'usuario' and b.ativado_por = u.id)
                  from empresa_bonus b join usuarios u on u.empresa_id = b.empresa_id where u.auth_id = %L$q$, v_novo)),
    ('convite: entra no escritório e vale o estado dele (nada muda nos bônus)', 'passa', 'authenticated', v_conv,
      format($q$insert into convites (empresa_id, email, role) values (%L, 'teste077.conv@exemplo.invalid', 'comum');
                insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos')$q$, v_a, v_a),
      $q$select completar_cadastro('Teste 077 Convidado', null, null, true)->>'convite'$q$, 'true',
      format($q$select (select empresa_id from usuarios where auth_id = %L) = %L
                 and (select count(*) from empresa_bonus where empresa_id = %L) = 1$q$, v_conv, v_a, v_a)),
    ('convite: o convidado já vê os bônus do escritório em conta_atual', 'passa', 'authenticated', v_conv,
      format($q$insert into convites (empresa_id, email, role) values (%L, 'teste077.conv@exemplo.invalid', 'comum');
                insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos');
                select set_config('request.jwt.claims', jsonb_build_object('sub', %L, 'role', 'authenticated')::text, true);
                select completar_cadastro('Teste 077 Convidado', null, null, true)$q$, v_a, v_a, v_conv),
      'select bonus_ativos::text from conta_atual()', '{treinamentos}', null),
    -- ── apagar o escritório apaga os bônus ──
    ('escritório apagado leva os bônus junto (cascade)', 'passa', 'postgres', null,
      format($q$insert into empresa_bonus (empresa_id, bonus) values (%L, 'treinamentos'); delete from usuarios where empresa_id = %L; delete from empresas where id = %L$q$, v_b, v_b, v_b),
      format('select count(*)::text from empresa_bonus where empresa_id = %L', v_b), '0', null)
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

  raise exception E'RESULTADO DA MIGRATION 077 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
