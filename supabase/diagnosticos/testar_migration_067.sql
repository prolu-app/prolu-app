-- ════════════════════════════════════════════════════════════════
-- Testes da migration_067 (Atividade: comentários + histórico).
-- Rodar DEPOIS dela. UM BLOCO DE CADA VEZ.
--   Blocos 1 e 2 só leem.
--   Bloco 3 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, que precisa
--   estar mentoria/ativa; o teste NÃO muda plano nem status dele) e cria só
--   dentro da transação: gestor, comum e prolu_admin temporários nesse
--   escritório, projetos "TESTE 067" (um ativo e um arquivado) e um
--   escritório "TESTE 067 X" com o master dele. Não toca em escritório de
--   cliente.
-- ════════════════════════════════════════════════════════════════


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'tabela projeto_atividades com RLS' as item,
       coalesce((select relrowsecurity from pg_class where oid = 'public.projeto_atividades'::regclass), false) as ok
union all select 'gatilho de histórico em projeto_itens',
       exists (select 1 from pg_trigger where tgname = 'projeto_itens_9_atividade' and tgrelid = 'public.projeto_itens'::regclass)
union all select 'gatilhos de integridade e proteção em projeto_atividades',
       (select count(*) from pg_trigger where tgrelid = 'public.projeto_atividades'::regclass
          and tgname in ('projeto_atividades_1_integridade', 'projeto_atividades_2_protege')) = 2
union all select 'proteção é INVOKER (decide por current_user)',
       (select not prosecdef from pg_proc where oid = 'public.projeto_atividades_protege()'::regprocedure)
union all select 'funções de histórico são DEFINER com search_path fixo',
       (select bool_and(prosecdef and proconfig is not null) from pg_proc
         where proname in ('projeto_itens_atividade', 'proj_atividade_log', 'proj_nome_pessoa', 'proj_migrar_anotacoes')
           and pronamespace = 'public'::regnamespace)
union all select 'authenticated não executa as funções de histórico',
       not exists (select 1 from pg_proc p where p.proname in ('projeto_itens_atividade', 'proj_atividade_log', 'proj_migrar_anotacoes')
                     and p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute'))
union all select 'anon sem acesso à tabela',
       not has_table_privilege('anon', 'public.projeto_atividades', 'select')
union all select 'funções de histórico não citam dinheiro',
       not exists (select 1 from pg_proc p where p.proname in ('projeto_itens_atividade', 'proj_atividade_log', 'proj_nome_pessoa')
                     and p.pronamespace = 'public'::regnamespace
                     and p.prosrc ~* '(projeto_financeiro|nome_oficial|valor|margem|nf_|preco|projetos\s)')
union all select 'nenhum registro com chave fora de campo/de/para/nome',
       not exists (select 1 from projeto_atividades
                    where (dados - array['campo', 'de', 'para', 'nome', 'anotacao_anterior']) <> '{}'::jsonb);


-- ── 2. Anotações migradas (esperado: sem_comentario = 0) ──
select (select count(*) from projeto_atividades where tipo = 'comentario' and dados ? 'anotacao_anterior')
         as anotacoes_migradas,
       (select count(*) from projeto_itens i
         where i.anotacoes is not null
           and jsonb_path_exists(i.anotacoes, '$.** ? (@.type == "text" && @.text like_regex "\\S")')
           and not exists (select 1 from projeto_atividades a where a.item_id = i.id and a.dados ? 'anotacao_anterior'))
         as sem_comentario;


-- ── 3. Cenários (esperado: erro "RESULTADO DA MIGRATION 067 — falhas: 0 de 44") ──
--      "passa" = recebeu ou alterou ao menos 1 linha (e a verificação, se
--      houver, deu certo). "falha" = 0 linhas (RLS filtrou) ou erro.
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  c_doc constant text := '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"%s"}]}]}';
  v_t uuid; v_m_auth uuid; v_u_m uuid;
  v_g_auth uuid := gen_random_uuid(); v_u_g uuid;
  v_c_auth uuid := gen_random_uuid(); v_u_c uuid;
  v_a_auth uuid := gen_random_uuid(); v_u_a uuid;
  v_x uuid := gen_random_uuid();
  v_mx_auth uuid := gen_random_uuid();
  v_p uuid; v_parq uuid; v_e uuid; v_t1 uuid; v_s1 uuid; v_d1 uuid; v_iarq uuid; v_n1 uuid; v_n2 uuid;
  v_cg uuid; v_cc uuid; v_cc2 uuid; v_cm uuid; v_cmig uuid; v_log uuid;
  v_ins text := 'insert into projeto_atividades (item_id, tipo, corpo%s) values (%L, %L, %L::jsonb%s)';
  r record; v_n bigint; v_ok boolean; v_msg text; v_res text;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  select u.empresa_id, u.auth_id, u.id into v_t, v_m_auth, v_u_m
    from usuarios u
   where lower(u.email) = 'andresouzavr@gmail.com' and u.role = 'master';
  if v_t is null then
    raise exception 'andresouzavr@gmail.com não é master de nenhum escritório — teste abortado.';
  end if;
  if not exists (select 1 from empresas where id = v_t and status_conta = 'ativa' and plano = 'mentoria') then
    raise exception 'Escritório de teste precisa estar mentoria/ativa — teste abortado.';
  end if;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select f.a, c_inst, 'authenticated', 'authenticated', f.e, '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
    from (values
      (v_g_auth,  'teste067.gestor@exemplo.invalid'),
      (v_c_auth,  'teste067.comum@exemplo.invalid'),
      (v_a_auth,  'teste067.admin@exemplo.invalid'),
      (v_mx_auth, 'teste067.masterx@exemplo.invalid')
    ) as f(a, e);
  insert into empresas (id, nome) values (v_x, 'TESTE 067 escritório X');
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_g_auth, v_t, 'Teste 067 gestor', 'teste067.gestor@exemplo.invalid', 'gestor') returning id into v_u_g;
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_c_auth, v_t, 'Teste 067 comum', 'teste067.comum@exemplo.invalid', 'comum') returning id into v_u_c;
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_a_auth, v_t, 'Teste 067 admin', 'teste067.admin@exemplo.invalid', 'prolu_admin') returning id into v_u_a;
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_mx_auth, v_x, 'Teste 067 master X', 'teste067.masterx@exemplo.invalid', 'master');

  -- projeto ativo e arquivado (como postgres: os gatilhos registram como "Sistema")
  insert into projetos (empresa_id, nome) values (v_t, 'TESTE 067') returning id into v_p;
  insert into projetos (empresa_id, nome, situacao) values (v_t, 'TESTE 067 arquivado', 'arquivado') returning id into v_parq;
  insert into projeto_itens (projeto_id, nome) values (v_p, 'Etapa') returning id into v_e;
  insert into projeto_itens (projeto_id, parent_id, nome) values (v_p, v_e, 'Tarefa') returning id into v_t1;
  insert into projeto_itens (projeto_id, parent_id, nome) values (v_p, v_t1, 'Subtarefa') returning id into v_s1;
  insert into projeto_itens (projeto_id, parent_id, nome) values (v_p, v_e, 'Apagar') returning id into v_d1;
  insert into projeto_itens (projeto_id, nome) values (v_parq, 'Etapa arquivada') returning id into v_iarq;
  -- anotações antigas: uma com texto, uma vazia
  insert into projeto_itens (projeto_id, parent_id, nome, anotacoes)
    values (v_p, v_e, 'Com anotação', format(c_doc, 'anotação antiga')::jsonb) returning id into v_n1;
  insert into projeto_itens (projeto_id, parent_id, nome, anotacoes)
    values (v_p, v_e, 'Anotação vazia', '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb) returning id into v_n2;

  -- comentários prontos (como postgres, com autor definido)
  insert into projeto_atividades (item_id, tipo, autor_id, corpo) values (v_t1, 'comentario', v_u_g, format(c_doc, 'do gestor')::jsonb) returning id into v_cg;
  insert into projeto_atividades (item_id, tipo, autor_id, corpo) values (v_t1, 'comentario', v_u_c, format(c_doc, 'do comum')::jsonb) returning id into v_cc;
  insert into projeto_atividades (item_id, tipo, autor_id, corpo) values (v_t1, 'comentario', v_u_c, format(c_doc, 'do comum 2')::jsonb) returning id into v_cc2;
  insert into projeto_atividades (item_id, tipo, autor_id, corpo) values (v_t1, 'comentario', v_u_m, format(c_doc, 'do master')::jsonb) returning id into v_cm;
  insert into projeto_atividades (item_id, tipo, autor_id, corpo, dados)
    values (v_t1, 'comentario', null, format(c_doc, 'migrada')::jsonb, '{"anotacao_anterior": true}') returning id into v_cmig;
  select a.id into v_log from projeto_atividades a where a.item_id = v_t1 and a.tipo = 'log' limit 1;
  if v_log is null then raise exception 'O gatilho não registrou "item criado" — teste abortado.'; end if;

  for r in select * from (values
    -- ── comentar: os três papéis + prolu_admin no próprio escritório ──
    ('comum comenta (autor = comum)', 'passa', 'authenticated', v_c_auth,
      format(v_ins, '', v_t1, 'comentario', format(c_doc, 'novo do comum'), ''),
      format('select count(*) = 1 from projeto_atividades where item_id = %L and autor_id = %L and corpo::text like %L', v_t1, v_u_c, '%novo do comum%')),
    ('gestor comenta',                       'passa', 'authenticated', v_g_auth, format(v_ins, '', v_t1, 'comentario', format(c_doc, 'g'), ''), null),
    ('master comenta',                       'passa', 'authenticated', v_m_auth, format(v_ins, '', v_t1, 'comentario', format(c_doc, 'm'), ''), null),
    ('prolu_admin no próprio escritório comenta', 'passa', 'authenticated', v_a_auth, format(v_ins, '', v_t1, 'comentario', format(c_doc, 'a'), ''), null),
    ('comum não forja autor nem "anotação anterior"', 'passa', 'authenticated', v_c_auth,
      format(v_ins, ', autor_id, dados', v_t1, 'comentario', format(c_doc, 'forjado'), format(', %L, %L::jsonb', v_u_m, '{"anotacao_anterior": true}')),
      format('select autor_id = %L and dados = %L::jsonb from projeto_atividades where corpo::text like %L', v_u_c, '{}', '%forjado%')),
    ('comentário com link javascript: é recusado', 'falha', 'authenticated', v_c_auth,
      format(v_ins, '', v_t1, 'comentario',
        '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x","marks":[{"type":"link","attrs":{"href":"javascript:alert(1)"}}]}]}]}', ''), null),
    ('comentário que não é doc é recusado',  'falha', 'authenticated', v_c_auth, format(v_ins, '', v_t1, 'comentario', '{"type":"paragraph"}', ''), null),
    -- ── editar ──
    ('comum edita o próprio (marca editado)', 'passa', 'authenticated', v_c_auth,
      format('update projeto_atividades set corpo = %L::jsonb where id = %L', format(c_doc, 'editado'), v_cc),
      format('select editado_em is not null from projeto_atividades where id = %L', v_cc)),
    ('gestor não troca o autor do próprio',  'passa', 'authenticated', v_g_auth,
      format('update projeto_atividades set autor_id = %L, corpo = %L::jsonb where id = %L', v_u_m, format(c_doc, 'g2'), v_cg),
      format('select autor_id = %L from projeto_atividades where id = %L', v_u_g, v_cg)),
    ('comum edita o do gestor',              'falha', 'authenticated', v_c_auth, format('update projeto_atividades set corpo = %L::jsonb where id = %L', format(c_doc, 'x'), v_cg), null),
    ('gestor edita o do comum',              'falha', 'authenticated', v_g_auth, format('update projeto_atividades set corpo = %L::jsonb where id = %L', format(c_doc, 'x'), v_cc), null),
    ('master edita o do gestor',             'falha', 'authenticated', v_m_auth, format('update projeto_atividades set corpo = %L::jsonb where id = %L', format(c_doc, 'x'), v_cg), null),
    ('master edita a anotação anterior',     'passa', 'authenticated', v_m_auth, format('update projeto_atividades set corpo = %L::jsonb where id = %L', format(c_doc, 'x'), v_cmig), null),
    ('comum edita a anotação anterior',      'falha', 'authenticated', v_c_auth, format('update projeto_atividades set corpo = %L::jsonb where id = %L', format(c_doc, 'x'), v_cmig), null),
    ('gestor edita a anotação anterior',     'falha', 'authenticated', v_g_auth, format('update projeto_atividades set corpo = %L::jsonb where id = %L', format(c_doc, 'x'), v_cmig), null),
    -- ── histórico: ninguém mexe pela API ──
    ('comum insere registro de histórico',   'falha', 'authenticated', v_c_auth,
      format('insert into projeto_atividades (item_id, tipo, acao) values (%L, %L, %L)', v_t1, 'log', 'status_alterado'), null),
    ('master insere registro de histórico',  'falha', 'authenticated', v_m_auth,
      format('insert into projeto_atividades (item_id, tipo, acao) values (%L, %L, %L)', v_t1, 'log', 'status_alterado'), null),
    ('master altera registro de histórico',  'falha', 'authenticated', v_m_auth, format('update projeto_atividades set dados = %L::jsonb where id = %L', '{"nome":"x"}', v_log), null),
    ('master exclui registro de histórico',  'falha', 'authenticated', v_m_auth, format('delete from projeto_atividades where id = %L', v_log), null),
    ('gestor exclui registro de histórico',  'falha', 'authenticated', v_g_auth, format('delete from projeto_atividades where id = %L', v_log), null),
    ('comum transforma comentário em log',   'falha', 'authenticated', v_c_auth, format('update projeto_atividades set tipo = %L where id = %L', 'log', v_cc), null),
    -- ── excluir ──
    ('comum exclui o próprio',               'passa', 'authenticated', v_c_auth, format('delete from projeto_atividades where id = %L', v_cc2), null),
    ('gestor exclui o do comum',             'falha', 'authenticated', v_g_auth, format('delete from projeto_atividades where id = %L', v_cc), null),
    ('comum exclui o do master',             'falha', 'authenticated', v_c_auth, format('delete from projeto_atividades where id = %L', v_cm), null),
    ('master exclui o do gestor',            'passa', 'authenticated', v_m_auth, format('delete from projeto_atividades where id = %L', v_cg), null),
    ('master exclui a anotação anterior',    'passa', 'authenticated', v_m_auth, format('delete from projeto_atividades where id = %L', v_cmig), null),
    ('comum exclui a anotação anterior',     'falha', 'authenticated', v_c_auth, format('delete from projeto_atividades where id = %L', v_cmig), null),
    -- ── ler ──
    ('gestor lê a atividade do item',        'passa', 'authenticated', v_g_auth, format('select count(*) from projeto_atividades where item_id = %L', v_t1), null),
    ('comum não lê atividade de projeto arquivado', 'falha', 'authenticated', v_c_auth, format('select count(*) from projeto_atividades where projeto_id = %L', v_parq), null),
    ('master lê atividade de projeto arquivado', 'passa', 'authenticated', v_m_auth, format('select count(*) from projeto_atividades where projeto_id = %L', v_parq), null),
    ('comum não comenta em projeto arquivado', 'falha', 'authenticated', v_c_auth, format(v_ins, '', v_iarq, 'comentario', format(c_doc, 'x'), ''), null),
    ('master de outro escritório: zero linhas', 'falha', 'authenticated', v_mx_auth, format('select count(*) from projeto_atividades where projeto_id = %L', v_p), null),
    ('master de outro escritório não comenta', 'falha', 'authenticated', v_mx_auth, format(v_ins, '', v_t1, 'comentario', format(c_doc, 'x'), ''), null),
    ('anon não lê',                          'falha', 'anon', null::uuid, format('select count(*) from projeto_atividades where projeto_id = %L', v_p), null),
    -- ── histórico automático pela tela ──
    ('comum renomeia: registra "nome alterado" com autor', 'passa', 'authenticated', v_c_auth,
      format('update projeto_itens set nome = %L where id = %L', 'Tarefa nova', v_t1),
      format('select count(*) = 1 from projeto_atividades where item_id = %L and acao = %L and autor_id = %L and dados->>%L = %L and dados->>%L = %L',
             v_t1, 'nome_alterado', v_u_c, 'de', 'Tarefa', 'para', 'Tarefa nova')),
    ('mudar só a ordem não registra nada',   'passa', 'authenticated', v_c_auth,
      format('update projeto_itens set ordem = 7 where id = %L', v_t1),
      format('select count(*) = 0 from projeto_atividades where item_id = %L and autor_id = %L', v_t1, v_u_c)),
    ('comum exclui subtarefa: pai registra "subitem excluído"', 'passa', 'authenticated', v_c_auth,
      format('delete from projeto_itens where id = %L', v_s1),
      format('select count(*) = 1 from projeto_atividades where item_id = %L and acao = %L and dados->>%L = %L', v_t1, 'subitem_excluido', 'nome', 'Subtarefa')),
    ('master exclui a etapa inteira (cascade) sem erro', 'passa', 'authenticated', v_m_auth,
      format('delete from projeto_itens where id = %L', v_e),
      format('select count(*) = 0 from projeto_atividades where projeto_id = %L', v_p))
  ) as c(nome, esperado, papel, ator, sql1, verifica) loop
    v_msg := null;
    begin
      perform set_config('request.jwt.claims',
        case when r.ator is null then jsonb_build_object('role', r.papel)
             else jsonb_build_object('sub', r.ator, 'role', r.papel) end::text, true);
      execute format('set local role %I', r.papel);

      if lower(left(btrim(r.sql1), 6)) = 'select' then
        execute r.sql1 into v_n;
      else
        execute r.sql1;
        get diagnostics v_n = row_count;
      end if;
      if coalesce(v_n, 0) = 0 then raise exception '0 linhas'; end if;

      execute 'reset role';
      if r.verifica is not null then
        execute r.verifica into v_ok;
        if not coalesce(v_ok, false) then raise exception 'verificação depois do comando falhou'; end if;
      end if;

      raise exception '__PASSOU__';
    exception when others then
      v_msg := sqlerrm;
    end;

    v_res := case when v_msg = '__PASSOU__' then 'passa' else 'falha' end;
    v_total := v_total + 1;
    if v_res = r.esperado then
      v_texto := v_texto || 'OK     ' || r.nome
                 || case when v_res = 'falha' then ' (' || left(v_msg, 120) || ')' else '' end || E'\n';
    else
      v_falhas := v_falhas + 1;
      v_texto := v_texto || 'FALHOU ' || r.nome || ' — esperado ' || r.esperado || ', veio: '
                 || case when v_res = 'passa' then 'passou' else left(v_msg, 200) end || E'\n';
    end if;
  end loop;

  -- ── cenários com mais de um comando (cada um desfeito ao final) ──
  -- F1. fusão: comum muda as horas duas vezes → 1 linha (de 0 para 2.5)
  v_msg := null;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_c_auth, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update projeto_itens set horas_realizadas = 1 where id = v_s1;
    update projeto_itens set horas_realizadas = 2.5 where id = v_s1;
    execute 'reset role';
    select count(*) = 1 and bool_and(dados->>'de' = '0' and dados->>'para' = '2.5') into v_ok
      from projeto_atividades where item_id = v_s1 and acao = 'horas_trabalhadas_alteradas';
    raise exception '__FIM__%', case when v_ok then 'ok' else 'nao' end;
  exception when others then v_msg := sqlerrm;
  end;
  v_total := v_total + 1;
  if v_msg = '__FIM__ok' then v_texto := v_texto || E'OK     fusão: duas mudanças de horas viram uma linha (0 → 2,5)\n';
  else v_falhas := v_falhas + 1; v_texto := v_texto || 'FALHOU fusão de horas — ' || left(coalesce(v_msg, ''), 200) || E'\n'; end if;

  -- F2. fusão que volta ao valor inicial: a linha some
  v_msg := null;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_c_auth, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update projeto_itens set horas_realizadas = 3 where id = v_s1;
    update projeto_itens set horas_realizadas = 0 where id = v_s1;
    execute 'reset role';
    select count(*) = 0 into v_ok from projeto_atividades where item_id = v_s1 and acao = 'horas_trabalhadas_alteradas';
    raise exception '__FIM__%', case when v_ok then 'ok' else 'nao' end;
  exception when others then v_msg := sqlerrm;
  end;
  v_total := v_total + 1;
  if v_msg = '__FIM__ok' then v_texto := v_texto || E'OK     fusão: voltar ao valor inicial apaga a linha\n';
  else v_falhas := v_falhas + 1; v_texto := v_texto || 'FALHOU fusão de volta — ' || left(coalesce(v_msg, ''), 200) || E'\n'; end if;

  -- F3. outro campo no meio não funde: status entre duas mudanças de horas
  v_msg := null;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_c_auth, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update projeto_itens set horas_realizadas = 1 where id = v_s1;
    update projeto_itens set status = 'fazendo' where id = v_s1;
    update projeto_itens set horas_realizadas = 2 where id = v_s1;
    execute 'reset role';
    select count(*) = 2 into v_ok from projeto_atividades where item_id = v_s1 and acao = 'horas_trabalhadas_alteradas';
    raise exception '__FIM__%', case when v_ok then 'ok' else 'nao' end;
  exception when others then v_msg := sqlerrm;
  end;
  v_total := v_total + 1;
  if v_msg = '__FIM__ok' then v_texto := v_texto || E'OK     fusão: com outro registro no meio, ficam duas linhas\n';
  else v_falhas := v_falhas + 1; v_texto := v_texto || 'FALHOU fusão com registro no meio — ' || left(coalesce(v_msg, ''), 200) || E'\n'; end if;

  -- F4. mudança pelo SQL Editor (postgres) fica sem autor ("Sistema")
  v_msg := null;
  begin
    update projeto_itens set status = 'concluido' where id = v_t1;
    select count(*) = 1 into v_ok from projeto_atividades
     where item_id = v_t1 and acao = 'status_alterado' and autor_id is null and dados->>'para' = 'concluido';
    raise exception '__FIM__%', case when v_ok then 'ok' else 'nao' end;
  exception when others then v_msg := sqlerrm;
  end;
  v_total := v_total + 1;
  if v_msg = '__FIM__ok' then v_texto := v_texto || E'OK     SQL Editor registra como Sistema (autor vazio)\n';
  else v_falhas := v_falhas + 1; v_texto := v_texto || 'FALHOU registro do Sistema — ' || left(coalesce(v_msg, ''), 200) || E'\n'; end if;

  -- F5. migração das anotações: 1 comentário para a com texto, nenhum para a
  --     vazia, e rodar de novo não duplica
  v_msg := null;
  begin
    perform proj_migrar_anotacoes();
    v_n := proj_migrar_anotacoes();
    select v_n = 0
       and (select count(*) from projeto_atividades where item_id = v_n1 and dados ? 'anotacao_anterior' and autor_id is null) = 1
       and (select count(*) from projeto_atividades where item_id = v_n2 and tipo = 'comentario') = 0
      into v_ok;
    raise exception '__FIM__%', case when v_ok then 'ok' else 'nao' end;
  exception when others then v_msg := sqlerrm;
  end;
  v_total := v_total + 1;
  if v_msg = '__FIM__ok' then v_texto := v_texto || E'OK     migração das anotações: 1 por item com texto, idempotente, vazia ignorada\n';
  else v_falhas := v_falhas + 1; v_texto := v_texto || 'FALHOU migração das anotações — ' || left(coalesce(v_msg, ''), 200) || E'\n'; end if;

  -- F6. nenhum registro do teste traz chave fora de campo/de/para/nome
  v_total := v_total + 1;
  if not exists (select 1 from projeto_atividades where projeto_id in (v_p, v_parq) and tipo = 'log'
                   and (dados - array['campo', 'de', 'para', 'nome']) <> '{}'::jsonb) then
    v_texto := v_texto || E'OK     histórico sem dados fora de campo/de/para/nome (sem R$)\n';
  else
    v_falhas := v_falhas + 1; v_texto := v_texto || E'FALHOU histórico com chave inesperada\n';
  end if;

  raise exception E'RESULTADO DA MIGRATION 067 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
