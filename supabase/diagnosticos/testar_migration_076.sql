-- ════════════════════════════════════════════════════════════════
-- Testes da migration_076 (vitrine do Prolu 30). UM BLOCO DE CADA VEZ.
--   Bloco 0: rode ANTES da 076 e anote a linha (assinatura do Prolu 30 da
--            075). Se a 076 já rodou, pule.
--   Bloco 1: rode DEPOIS da 076. Só lê. Todas as linhas com ok = true, e a
--            assinatura do bloco 0 IGUAL à de antes.
--   Bloco 2: rode DEPOIS da 076, antes de editar a vitrine no Admin (um
--            cenário confere os valores iniciais). Termina SEMPRE com um erro
--            "RESULTADO …" de propósito: o relatório vem na mensagem e o erro
--            desfaz tudo. Cria, só dentro da transação, 2 escritórios
--            "TESTE 076 …" com usuários de teste. Não toca em escritório de
--            cliente e não deixa nada gravado (a vitrine volta como estava).
-- ════════════════════════════════════════════════════════════════


-- ── 0. Assinatura do Prolu 30 da 075 (rodar ANTES e DEPOIS; tem de ser igual) ──
select 'prolu 30 (075)' as item, md5(string_agg(x, '|' order by x)) as assinatura from (
  select 'col:' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '')
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes', 'prolu30_modelo_meta')
  union all
  select 'pol:' || tablename || '.' || policyname || ':' || permissive || ':' || cmd || ':' || array_to_string(roles, ',')
         || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '')
    from pg_policies
   where schemaname = 'public'
     and tablename in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes', 'prolu30_modelo_meta')
  union all
  select 'idx:' || indexname || ':' || indexdef
    from pg_indexes
   where schemaname = 'public'
     and tablename in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes', 'prolu30_modelo_meta')
  union all
  select 'fn:' || p.proname || ':' || md5(pg_get_functiondef(p.oid)) || ':' || coalesce(array_to_string(p.proacl, ','), '')
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('empresa_tem_prolu30', 'copiar_prolu30_modelo', 'ativar_prolu30', 'desativar_prolu30',
                       'admin_prolu30_modelo', 'admin_salvar_prolu30_modelo', 'conta_atual')
  union all
  select 'acl:' || c.relname || ':' || coalesce(array_to_string(c.relacl, ','), '')
    from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and c.relname in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes', 'prolu30_modelo_meta')
) s(x);


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'tabela prolu30_vitrine existe com RLS ligada' as item,
       coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.prolu30_vitrine')), false) as ok
union all select 'id boolean, chave primária, padrão true e check (id)',
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'prolu30_vitrine'
                 and column_name = 'id' and data_type = 'boolean' and column_default = 'true')
       and exists (select 1 from pg_constraint where conrelid = 'public.prolu30_vitrine'::regclass and contype = 'p')
       and exists (select 1 from pg_constraint where conrelid = 'public.prolu30_vitrine'::regclass and contype = 'c'
                     and pg_get_constraintdef(oid) = 'CHECK (id)')
union all select 'colunas: id, proxima_turma, preco_texto, whatsapp, atualizado_em, atualizado_por',
       (select string_agg(column_name || ':' || data_type, ',' order by column_name) from information_schema.columns
         where table_schema = 'public' and table_name = 'prolu30_vitrine')
       = 'atualizado_em:timestamp with time zone,atualizado_por:uuid,id:boolean,preco_texto:text,proxima_turma:text,whatsapp:text'
union all select 'uma única policy, só de leitura',
       (select count(*) = 1 and bool_and(cmd = 'SELECT') from pg_policies where tablename = 'prolu30_vitrine')
union all select 'authenticated lê e NÃO grava direto',
       has_table_privilege('authenticated', 'public.prolu30_vitrine', 'SELECT')
       and not has_table_privilege('authenticated', 'public.prolu30_vitrine', 'INSERT')
       and not has_table_privilege('authenticated', 'public.prolu30_vitrine', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.prolu30_vitrine', 'DELETE')
union all select 'anon sem nenhum acesso à tabela',
       not has_table_privilege('anon', 'public.prolu30_vitrine', 'SELECT')
       and not has_table_privilege('anon', 'public.prolu30_vitrine', 'INSERT')
       and not has_table_privilege('anon', 'public.prolu30_vitrine', 'UPDATE')
       and not has_table_privilege('anon', 'public.prolu30_vitrine', 'DELETE')
union all select 'salvar_prolu30_vitrine é DEFINER com search_path',
       coalesce((select prosecdef and proconfig::text like '%search_path=public%' from pg_proc
                  where oid = to_regprocedure('public.salvar_prolu30_vitrine(text, text, text)')), false)
union all select 'authenticated executa salvar_prolu30_vitrine, anon NÃO',
       has_function_privilege('authenticated', 'public.salvar_prolu30_vitrine(text, text, text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.salvar_prolu30_vitrine(text, text, text)', 'EXECUTE')
union all select 'Prolu 30 da 075 continua no lugar (6 tabelas)',
       (select count(*) = 6 from pg_tables where schemaname = 'public'
         and tablename in ('empresa_prolu30', 'prolu30_tags', 'prolu30_acoes', 'prolu30_modelo_tags', 'prolu30_modelo_acoes', 'prolu30_modelo_meta'));


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 076 — falhas: 0 de 31") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_a uuid; v_h uuid;  -- A escritório de teste, H casa do admin
  v_ma uuid := gen_random_uuid(); v_ga uuid := gen_random_uuid(); v_ca uuid := gen_random_uuid();
  v_sem uuid := gen_random_uuid(); v_p uuid := gen_random_uuid(); v_p_id uuid;
  r record; v_val text; v_cmd_ok boolean; v_check boolean; v_msg text; v_res text; v_ok boolean;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  -- escritórios e pessoas de teste (como postgres: sem RLS)
  insert into empresas (nome, plano) values ('TESTE 076 A', 'starter') returning id into v_a;
  insert into empresas (nome, plano) values ('TESTE 076 H casa', 'consultoria') returning id into v_h;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select f.a, c_inst, 'authenticated', 'authenticated', f.e, '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
    from (values (v_ma, 'teste076.ma@exemplo.invalid'), (v_ga, 'teste076.ga@exemplo.invalid'),
                 (v_ca, 'teste076.ca@exemplo.invalid'), (v_sem, 'teste076.sem@exemplo.invalid'),
                 (v_p,  'teste076.p@exemplo.invalid')) as f(a, e);

  insert into usuarios (auth_id, empresa_id, nome, email, role) values
    (v_ma, v_a, 'Teste 076 master A', 'teste076.ma@exemplo.invalid', 'master'),
    (v_ga, v_a, 'Teste 076 gestor A', 'teste076.ga@exemplo.invalid', 'gestor'),
    (v_ca, v_a, 'Teste 076 comum A',  'teste076.ca@exemplo.invalid', 'comum'),
    (v_sem, null, 'Teste 076 sem escritório', 'teste076.sem@exemplo.invalid', 'master');
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_p, v_h, 'Teste 076 admin', 'teste076.p@exemplo.invalid', 'prolu_admin') returning id into v_p_id;

  -- cada cenário: prep (como postgres), sql (como o ator), verifica (como postgres);
  -- tudo numa subtransação desfeita no fim do cenário
  for r in select * from (values
    -- ── uma linha só e valores iniciais ──
    ('existe uma única linha', 'passa', 'postgres', null::uuid, null::text,
      'select count(*)::text from prolu30_vitrine', '1', null::text),
    ('não cria outra linha (id false)', 'falha', 'postgres', null, null,
      $q$insert into prolu30_vitrine (id) values (false) returning 'ok'$q$, null, null),
    ('não cria outra linha (id true de novo)', 'falha', 'postgres', null, null,
      $q$insert into prolu30_vitrine (id) values (true) returning 'ok'$q$, null, null),
    ('valores iniciais: 15/01, R$ 997,00 e o WhatsApp', 'passa', 'postgres', null, null,
      $q$select proxima_turma || '|' || preco_texto || '|' || whatsapp from prolu30_vitrine$q$, '15/01|R$ 997,00|5543991115017', null),
    -- ── leitura ──
    ('master A lê a vitrine', 'passa', 'authenticated', v_ma, null,
      'select preco_texto from prolu30_vitrine', 'R$ 997,00', null),
    ('gestor A lê a vitrine', 'passa', 'authenticated', v_ga, null,
      'select proxima_turma from prolu30_vitrine', '15/01', null),
    ('comum A lê a vitrine', 'passa', 'authenticated', v_ca, null,
      'select whatsapp from prolu30_vitrine', '5543991115017', null),
    ('prolu_admin lê a vitrine', 'passa', 'authenticated', v_p, null,
      'select count(*)::text from prolu30_vitrine', '1', null),
    ('usuário sem escritório NÃO lê', 'passa', 'authenticated', v_sem, null,
      'select count(*)::text from prolu30_vitrine', '0', null),
    ('conta suspensa NÃO lê', 'passa', 'authenticated', v_ma,
      format($q$update empresas set status_conta = 'suspensa' where id = %L$q$, v_a),
      'select count(*)::text from prolu30_vitrine', '0', null),
    ('anon NÃO lê', 'falha', 'anon', null, null,
      'select count(*)::text from prolu30_vitrine', null, null),
    -- ── salvar: só prolu_admin ──
    ('master NÃO salva', 'falha', 'authenticated', v_ma, null,
      $q$select salvar_prolu30_vitrine('01/03', 'R$ 1,00', null)::text$q$, null, null),
    ('gestor NÃO salva', 'falha', 'authenticated', v_ga, null,
      $q$select salvar_prolu30_vitrine('01/03', 'R$ 1,00', null)::text$q$, null, null),
    ('comum NÃO salva', 'falha', 'authenticated', v_ca, null,
      $q$select salvar_prolu30_vitrine('01/03', 'R$ 1,00', null)::text$q$, null, null),
    ('anon NÃO salva', 'falha', 'anon', null, null,
      $q$select salvar_prolu30_vitrine('01/03', 'R$ 1,00', null)::text$q$, null, null),
    ('prolu_admin salva (com espaços em volta) e a linha é devolvida', 'passa', 'authenticated', v_p, null,
      $q$select salvar_prolu30_vitrine('  01/03  ', 'R$ 1.200,00', '5543999990000')->>'proxima_turma'$q$, '01/03',
      format($q$select proxima_turma = '01/03' and preco_texto = 'R$ 1.200,00' and whatsapp = '5543999990000'
                   and atualizado_por = %L and atualizado_em is not null and (select count(*) from prolu30_vitrine) = 1
                  from prolu30_vitrine$q$, v_p_id)),
    -- ── WhatsApp ──
    ('WhatsApp com +, espaços, parênteses e traço vira só dígitos', 'passa', 'authenticated', v_p, null,
      $q$select salvar_prolu30_vitrine('15/01', 'R$ 997,00', '+55 (43) 99111-5017')->>'whatsapp'$q$, '5543991115017',
      $q$select whatsapp = '5543991115017' from prolu30_vitrine$q$),
    ('WhatsApp com letra é recusado', 'falha', 'authenticated', v_p, null,
      $q$select salvar_prolu30_vitrine('15/01', 'R$ 997,00', '55 43 9911A-5017')::text$q$, null, null),
    ('WhatsApp curto (9 dígitos) é recusado', 'falha', 'authenticated', v_p, null,
      $q$select salvar_prolu30_vitrine('15/01', 'R$ 997,00', '991115017')::text$q$, null, null),
    ('WhatsApp longo (16 dígitos) é recusado', 'falha', 'authenticated', v_p, null,
      $q$select salvar_prolu30_vitrine('15/01', 'R$ 997,00', '5543991115017123')::text$q$, null, null),
    ('recusa não muda a vitrine', 'passa', 'postgres', null,
      $q$do $x$ begin
           perform set_config('request.jwt.claims', jsonb_build_object('sub', '$q$ || v_p || $q$', 'role', 'authenticated')::text, true);
           begin perform salvar_prolu30_vitrine('99/99', 'R$ 0,00', '123'); exception when others then null; end;
         end $x$$q$,
      $q$select proxima_turma || '|' || whatsapp from prolu30_vitrine$q$, '15/01|5543991115017', null),
    -- ── tamanhos ──
    ('próxima turma com 60 caracteres é aceita', 'passa', 'authenticated', v_p, null,
      $q$select char_length(salvar_prolu30_vitrine(repeat('x', 60), 'R$ 997,00', null)->>'proxima_turma')::text$q$, '60', null),
    ('próxima turma com 61 caracteres é recusada', 'falha', 'authenticated', v_p, null,
      $q$select salvar_prolu30_vitrine(repeat('x', 61), 'R$ 997,00', null)::text$q$, null, null),
    ('preço com 41 caracteres é recusado', 'falha', 'authenticated', v_p, null,
      $q$select salvar_prolu30_vitrine('15/01', repeat('9', 41), null)::text$q$, null, null),
    -- ── vazios ──
    ('campos vazios viram nulo', 'passa', 'authenticated', v_p, null,
      $q$select coalesce(salvar_prolu30_vitrine('   ', '', null)->>'proxima_turma', 'nulo')$q$, 'nulo',
      $q$select proxima_turma is null and preco_texto is null and whatsapp is null from prolu30_vitrine$q$),
    ('WhatsApp só com espaços e traços vira nulo', 'passa', 'authenticated', v_p, null,
      $q$select coalesce(salvar_prolu30_vitrine('15/01', 'R$ 997,00', ' - ( ) ')->>'whatsapp', 'nulo')$q$, 'nulo', null),
    -- ── escrita direta recusada ──
    ('INSERT direto recusado (prolu_admin)', 'falha', 'authenticated', v_p,
      'delete from prolu30_vitrine',
      $q$insert into prolu30_vitrine (id, preco_texto) values (true, 'x') returning 'ok'$q$, null, null),
    ('UPDATE direto recusado (prolu_admin)', 'falha', 'authenticated', v_p, null,
      $q$update prolu30_vitrine set preco_texto = 'x' returning 'ok'$q$, null, null),
    ('UPDATE direto recusado (master)', 'falha', 'authenticated', v_ma, null,
      $q$update prolu30_vitrine set preco_texto = 'x' returning 'ok'$q$, null, null),
    ('DELETE direto recusado (prolu_admin)', 'falha', 'authenticated', v_p, null,
      $q$delete from prolu30_vitrine returning 'ok'$q$, null, null),
    ('DELETE direto recusado (master)', 'falha', 'authenticated', v_ma, null,
      $q$delete from prolu30_vitrine returning 'ok'$q$, null, null)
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

  raise exception E'RESULTADO DA MIGRATION 076 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
