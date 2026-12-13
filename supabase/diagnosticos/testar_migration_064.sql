-- ════════════════════════════════════════════════════════════════
-- Testes da migration_064 (projeto a partir do CRM).
-- Rodar DEPOIS dela. UM BLOCO DE CADA VEZ.
--   Bloco 1 só lê.
--   Bloco 2 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, que precisa
--   estar mentoria/ativa; o teste NÃO muda plano nem status dele) e cria só
--   dentro da transação: gestor, comum e prolu_admin temporários nesse
--   escritório, negócios e precificações "TESTE 064", as colunas fixas do
--   CRM que faltarem e um escritório "TESTE 064 X" (plano starter, com
--   master próprio). Não toca em escritório de cliente.
-- ════════════════════════════════════════════════════════════════


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'função projeto_criar_da_precificacao existe' as item,
       to_regprocedure('public.projeto_criar_da_precificacao(uuid, uuid, boolean, text)') is not null as ok
union all select 'função é DEFINER com search_path fixo',
       (select prosecdef and array_to_string(proconfig, ',') like '%search_path=public%'
          from pg_proc where oid = 'public.projeto_criar_da_precificacao(uuid, uuid, boolean, text)'::regprocedure)
union all select 'authenticated executa; anon não',
       has_function_privilege('authenticated', 'public.projeto_criar_da_precificacao(uuid, uuid, boolean, text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.projeto_criar_da_precificacao(uuid, uuid, boolean, text)', 'EXECUTE')
union all select 'índice único de um projeto por negócio (063)',
       exists (select 1 from pg_indexes where indexname = 'projetos_crm_linha_unico');


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 064 — falhas: 0 de 25") ──
--      "passa" = recebeu ou alterou ao menos 1 linha (e a verificação, se
--      houver, deu certo). "falha" = 0 linhas (RLS filtrou) ou erro.
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid; v_m_auth uuid; v_m_id uuid;                      -- escritório de teste e master real
  v_g_auth uuid := gen_random_uuid();                        -- gestor (temp, T)
  v_c_auth uuid := gen_random_uuid();                        -- comum (temp, T)
  v_p_auth uuid := gen_random_uuid();                        -- prolu_admin (temp, T = escritório dele)
  v_x uuid := gen_random_uuid();                             -- outro escritório (temp, starter)
  v_mx_auth uuid := gen_random_uuid();
  v_cols jsonb := '{}'; v_col uuid; s record;
  v_l1 uuid; v_l2 uuid; v_l3 uuid; v_l4 uuid; v_l5 uuid; v_lx uuid;   -- negócios
  v_p1 uuid; v_p2 uuid; v_pbad uuid; v_px uuid;                       -- precificações
  v_ea uuid; v_eb uuid; v_ta1 uuid; v_ta2 uuid; v_tb1 uuid; v_sa1 uuid; v_sb1 uuid;
  v_e uuid; v_tt uuid;
  v_pc uuid;                                                 -- projeto criado antes dos cenários (l5)
  v_chama text := 'select count(projeto_criar_da_precificacao(%L, %L, %L, %L))';
  v_do_l1 text;                                              -- "o projeto do negócio l1"
  r record; v_n bigint; v_ok boolean; v_msg text; v_res text;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  -- Escritório de teste
  select u.empresa_id, u.auth_id, u.id into v_t, v_m_auth, v_m_id
    from usuarios u
   where lower(u.email) = 'andresouzavr@gmail.com' and u.role = 'master';
  if v_t is null then
    raise exception 'andresouzavr@gmail.com não é master de nenhum escritório — teste abortado.';
  end if;
  if not exists (select 1 from empresas where id = v_t and status_conta = 'ativa' and plano = 'mentoria') then
    raise exception 'Escritório de teste precisa estar mentoria/ativa — teste abortado.';
  end if;

  -- Logins e pessoas temporárias (o gatilho da 061 deixa o SQL Editor passar)
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select f.a, c_inst, 'authenticated', 'authenticated', f.e, '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()
    from (values
      (v_g_auth,  'teste064.gestor@exemplo.invalid'),
      (v_c_auth,  'teste064.comum@exemplo.invalid'),
      (v_p_auth,  'teste064.admin@exemplo.invalid'),
      (v_mx_auth, 'teste064.masterx@exemplo.invalid')
    ) as f(a, e);

  insert into empresas (id, nome) values (v_x, 'TESTE 064 escritório X');  -- nasce starter/ativa

  insert into usuarios (auth_id, empresa_id, nome, email, role) values
    (v_g_auth,  v_t, 'Teste 064 gestor', 'teste064.gestor@exemplo.invalid', 'gestor'),
    (v_c_auth,  v_t, 'Teste 064 comum',  'teste064.comum@exemplo.invalid',  'comum'),
    (v_p_auth,  v_t, 'Teste 064 admin',  'teste064.admin@exemplo.invalid',  'prolu_admin'),
    (v_mx_auth, v_x, 'Teste 064 master X', 'teste064.masterx@exemplo.invalid', 'master');

  -- Colunas fixas do CRM de T (usa as que existem; cria as que faltarem)
  for s in select * from (values
    ('cliente', 'client'), ('cidade', 'text'), ('segmento', 'select'), ('tipo_projeto', 'select'),
    ('valor', 'money'), ('status', 'select'), ('data_fechamento', 'date')
  ) as v(slug, tipo) loop
    v_col := null;
    select c.id into v_col from crm_colunas c where c.empresa_id = v_t and c.opcoes->>'slug' = s.slug;
    if v_col is null then
      insert into crm_colunas (empresa_id, nome, tipo, fixo, ordem, opcoes)
      values (v_t, 'TESTE 064 ' || s.slug, s.tipo, true, 99, jsonb_build_object('fixed', true, 'slug', s.slug))
      returning id into v_col;
    end if;
    v_cols := v_cols || jsonb_build_object(s.slug, v_col::text);
  end loop;

  -- Negócios
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(
    v_cols->>'cliente', 'TESTE 064 Cliente', v_cols->>'cidade', 'Londrina',
    v_cols->>'segmento', 'Residencial', v_cols->>'tipo_projeto', 'Interiores',
    v_cols->>'valor', 15000, v_cols->>'status', 'Fechado', v_cols->>'data_fechamento', '2026-10-15'))
    returning id into v_l1;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(
    v_cols->>'cliente', 'TESTE 064 Em proposta', v_cols->>'status', 'Proposta enviada', v_cols->>'valor', 9000))
    returning id into v_l2;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(
    v_cols->>'cliente', 'TESTE 064 Sem valor', v_cols->>'status', 'Fechado', v_cols->>'valor', ''))
    returning id into v_l3;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(
    v_cols->>'cliente', 'TESTE 064 Quebra', v_cols->>'status', 'Fechado'))
    returning id into v_l4;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(
    v_cols->>'cliente', 'TESTE 064 Já criado', v_cols->>'status', 'Fechado', v_cols->>'valor', 1000))
    returning id into v_l5;
  insert into crm_linhas (empresa_id, valores) values (v_x, '{}'::jsonb) returning id into v_lx;

  -- Precificação antiga do l1: 1 etapa, 1 tarefa
  insert into precificacoes (empresa_id, nome, crm_linha_id, valor_hora, margem_pct, created_at)
    values (v_t, 'TESTE 064 antiga', v_l1, 100, 20, now() - interval '1 day') returning id into v_p1;
  insert into precificacao_etapas (precificacao_id, nome, ordem) values (v_p1, 'Etapa antiga', 0) returning id into v_e;
  insert into precificacao_tarefas (etapa_id, nome, horas_estimadas_soltas, ordem) values (v_e, 'Tarefa antiga', 1, 0);

  -- Precificação recente do l1 (a padrão): 2 etapas, 3 tarefas, 2 subtarefas
  --   horas: 2 + 3 + 4 + 5 + 1,5 = 15,5. Etapas inseridas fora de ordem.
  insert into precificacoes (empresa_id, nome, crm_linha_id, valor_hora, margem_pct, nf_ativo, nf_pct)
    values (v_t, 'TESTE 064 recente', v_l1, 150, 30, true, 6) returning id into v_p2;
  insert into precificacao_etapas (precificacao_id, nome, ordem) values (v_p2, 'Executivo', 1) returning id into v_eb;
  insert into precificacao_etapas (precificacao_id, nome, ordem) values (v_p2, 'Estudo', 0) returning id into v_ea;
  insert into precificacao_tarefas (etapa_id, nome, horas_estimadas_soltas, ordem) values (v_ea, 'Planta', 5, 1) returning id into v_ta2;
  insert into precificacao_tarefas (etapa_id, nome, horas_estimadas_soltas, ordem) values (v_ea, 'Levantamento', 2, 0) returning id into v_ta1;
  insert into precificacao_tarefas (etapa_id, nome, horas_estimadas_soltas, ordem) values (v_eb, 'Detalhamento', 1.5, 0) returning id into v_tb1;
  insert into precificacao_subtarefas (tarefa_id, nome, horas_estimadas, ordem) values (v_ta1, 'Medição', 4, 1) returning id into v_sb1;
  insert into precificacao_subtarefas (tarefa_id, nome, horas_estimadas, ordem) values (v_ta1, 'Fotos', 3, 0) returning id into v_sa1;
  insert into precificacao_custos_extras (precificacao_id, nome, valor_estimado) values (v_p2, 'TESTE 064 Maquete', 500);
  insert into precificacao_etiquetas (precificacao_id, nome) values (v_p2, 'Interiores'), (v_p2, 'Alto padrão');

  -- Precificação do l4 que quebra no meio: subtarefa com horas acima do
  -- limite de projeto_itens (o projeto e a etapa já teriam sido gravados)
  insert into precificacoes (empresa_id, nome, crm_linha_id, valor_hora, margem_pct)
    values (v_t, 'TESTE 064 quebra', v_l4, 100, 20) returning id into v_pbad;
  insert into precificacao_etapas (precificacao_id, nome, ordem) values (v_pbad, 'Etapa ok', 0) returning id into v_e;
  insert into precificacao_tarefas (etapa_id, nome, horas_estimadas_soltas, ordem) values (v_e, 'Tarefa ok', 1, 0) returning id into v_tt;
  insert into precificacao_subtarefas (tarefa_id, nome, horas_estimadas, ordem) values (v_tt, 'Sub inválida', 200000, 0);

  -- Precificação do escritório X
  insert into precificacoes (empresa_id, nome, valor_hora, margem_pct)
    values (v_x, 'TESTE 064 X', 100, 20) returning id into v_px;

  -- Projeto já criado pelo master (l5, com a árvore da recente) para os
  -- cenários de leitura de gestor e comum
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  v_pc := projeto_criar_da_precificacao(v_l5, v_p2, false, null);
  perform set_config('request.jwt.claims', '', true);

  v_do_l1 := format('(select id from projetos where crm_linha_id = %L)', v_l1);

  for r in select * from (values
    -- ── master cria; o que é copiado ──
    ('master cria projeto do negócio Fechado',   'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select nome = %L and cliente_nome = %L and cidade = %L and origem = %L and precificacao_id = %L
                     and created_by = %L and situacao = %L and nome_oficial is null
                from projetos where crm_linha_id = %L',
             'TESTE 064 Cliente', 'TESTE 064 Cliente', 'Londrina', 'crm', v_p2, v_m_id, 'ativo', v_l1)),
    ('tags = segmento + tipo + etiquetas, sem repetir', 'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select tags = %L::text[] from projetos where crm_linha_id = %L', '{Residencial,Interiores,"Alto padrão"}', v_l1)),
    ('financeiro: valor e data do CRM, valor-hora, margem e NF da precificação', 'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select valor_fechado = 15000 and data_fechamento = %L and valor_hora_ref = 150 and margem_pct = 30
                     and nf_pct = 6 and nf_ativo
                from projeto_financeiro where projeto_id = %s', '2026-10-15', v_do_l1)),
    ('contagem de etapas, tarefas, subtarefas e horas batem com a origem', 'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select (select count(*) from projeto_itens where projeto_id = %1$s and nivel = 1)
                       = (select count(*) from precificacao_etapas where precificacao_id = %2$L)
                 and (select count(*) from projeto_itens where projeto_id = %1$s and nivel = 2)
                       = (select count(*) from precificacao_tarefas t join precificacao_etapas e on e.id = t.etapa_id where e.precificacao_id = %2$L)
                 and (select count(*) from projeto_itens where projeto_id = %1$s and nivel = 3)
                       = (select count(*) from precificacao_subtarefas s join precificacao_tarefas t on t.id = s.tarefa_id
                            join precificacao_etapas e on e.id = t.etapa_id where e.precificacao_id = %2$L)
                 and (select sum(horas_estimadas) from projeto_itens where projeto_id = %1$s)
                       = (select sum(t.horas_estimadas_soltas) from precificacao_tarefas t join precificacao_etapas e on e.id = t.etapa_id where e.precificacao_id = %2$L)
                         + (select sum(s.horas_estimadas) from precificacao_subtarefas s join precificacao_tarefas t on t.id = s.tarefa_id
                              join precificacao_etapas e on e.id = t.etapa_id where e.precificacao_id = %2$L)
                 and (select array[count(*) filter (where nivel = 1), count(*) filter (where nivel = 2), count(*) filter (where nivel = 3)]
                        from projeto_itens where projeto_id = %1$s) = array[2, 3, 2]::bigint[]
                 and (select sum(horas_estimadas) from projeto_itens where projeto_id = %1$s) = 15.5', v_do_l1, v_p2)),
    ('ordem, pai e origem_item_id preservados',  'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select (select ordem from projeto_itens where projeto_id = %1$s and origem_item_id = %2$L) = 0
                 and (select ordem from projeto_itens where projeto_id = %1$s and origem_item_id = %3$L) = 1
                 and (select ordem from projeto_itens where projeto_id = %1$s and origem_item_id = %4$L) = 0
                 and (select ordem from projeto_itens where projeto_id = %1$s and origem_item_id = %5$L) = 1
                 and (select ordem from projeto_itens where projeto_id = %1$s and origem_item_id = %6$L) = 0
                 and (select p.origem_item_id from projeto_itens i join projeto_itens p on p.id = i.parent_id
                       where i.projeto_id = %1$s and i.origem_item_id = %7$L) = %4$L
                 and (select p.origem_item_id from projeto_itens i join projeto_itens p on p.id = i.parent_id
                       where i.projeto_id = %1$s and i.origem_item_id = %4$L) = %2$L',
             v_do_l1, v_ea, v_eb, v_ta1, v_ta2, v_sa1, v_sb1)),
    ('itens sem datas e responsáveis, status a fazer', 'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select count(*) = 7 and bool_and(data_inicio is null and prazo is null and responsavel_id is null
                                               and status = %L and concluido_em is null)
                from projeto_itens where projeto_id = %s', 'a_fazer', v_do_l1)),
    ('custos extras não são copiados',           'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select not exists (select 1 from projeto_itens where projeto_id = %s and nome = %L)', v_do_l1, 'TESTE 064 Maquete')),
    ('segunda chamada devolve o mesmo projeto',  'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, false, null),
      format('select projeto_criar_da_precificacao(%L) = %s and (select count(*) from projetos where crm_linha_id = %L) = 1',
             v_l1, v_do_l1, v_l1)),
    ('precificação escolhida (a mais antiga)',   'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, v_p1, false, null),
      format('select p.precificacao_id = %L and (select count(*) from projeto_itens i where i.projeto_id = p.id) = 2
                from projetos p where p.crm_linha_id = %L', v_p1, v_l1)),
    ('"sem etapas": nome informado, sem itens, financeiro só do CRM', 'passa', 'authenticated', v_m_auth, format(v_chama, v_l1, null, true, 'Nome escolhido'),
      format('select p.nome = %L and p.precificacao_id is null
                     and not exists (select 1 from projeto_itens i where i.projeto_id = p.id)
                     and f.valor_fechado = 15000 and f.valor_hora_ref is null and not f.nf_ativo
                from projetos p join projeto_financeiro f on f.projeto_id = p.id where p.crm_linha_id = %L', 'Nome escolhido', v_l1)),
    ('valor vazio no CRM: cria com valor em branco', 'passa', 'authenticated', v_m_auth, format(v_chama, v_l3, null, false, null),
      format('select f.valor_fechado is null and p.nome = %L
                from projetos p join projeto_financeiro f on f.projeto_id = p.id where p.crm_linha_id = %L', 'TESTE 064 Sem valor', v_l3)),
    ('prolu_admin cria no escritório dele',      'passa', 'authenticated', v_p_auth, format(v_chama, v_l1, null, false, null), null),
    -- ── quem não executa / o que é recusado ──
    ('gestor não executa',                       'falha', 'authenticated', v_g_auth, format(v_chama, v_l1, null, false, null), null),
    ('comum não executa',                        'falha', 'authenticated', v_c_auth, format(v_chama, v_l1, null, false, null), null),
    ('anon não executa',                         'falha', 'anon',          null::uuid, format(v_chama, v_l1, null, false, null), null),
    ('negócio não Fechado é recusado',           'falha', 'authenticated', v_m_auth, format(v_chama, v_l2, null, false, null), null),
    ('precificação de outro escritório é recusada', 'falha', 'authenticated', v_m_auth, format(v_chama, v_l1, v_px, false, null), null),
    ('negócio de outro escritório é recusado',   'falha', 'authenticated', v_m_auth, format(v_chama, v_lx, null, false, null), null),
    ('plano starter é bloqueado',                'falha', 'authenticated', v_mx_auth, format(v_chama, v_lx, null, false, null), null),
    -- ── o projeto criado para a equipe ──
    ('gestor vê o projeto criado',               'passa', 'authenticated', v_g_auth, format('select count(*) from projetos where id = %L', v_pc), null),
    ('comum vê as etapas do projeto criado',     'passa', 'authenticated', v_c_auth, format('select count(*) from projeto_itens where projeto_id = %L', v_pc), null),
    ('gestor não vê o financeiro do projeto criado', 'falha', 'authenticated', v_g_auth, format('select count(*) from projeto_financeiro where projeto_id = %L', v_pc), null),
    ('comum continua sem ler o negócio do CRM',  'falha', 'authenticated', v_c_auth, format('select count(*) from crm_linhas where id = %L', v_l5), null),
    ('gestor continua sem ler a precificação',   'falha', 'authenticated', v_g_auth, format('select count(*) from precificacoes where id = %L', v_p2), null)
  ) as c(nome, esperado, papel, ator, sql1, verifica) loop
    v_msg := null;
    begin
      perform set_config('request.jwt.claims',
        case when r.ator is null then jsonb_build_object('role', r.papel)
             else jsonb_build_object('sub', r.ator, 'role', r.papel) end::text, true);
      if r.papel <> 'postgres' then
        execute format('set local role %I', r.papel);
      end if;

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
                 || case when v_res = 'falha' then ' (' || v_msg || ')' else '' end || E'\n';
    else
      v_falhas := v_falhas + 1;
      v_texto := v_texto || 'FALHOU ' || r.nome || ' — esperado ' || r.esperado || ', veio: '
                 || case when v_res = 'passa' then 'passou' else v_msg end || E'\n';
    end if;
  end loop;

  -- ── falha no meio não deixa projeto pela metade ──
  -- A subtarefa inválida só é gravada depois do projeto, do financeiro, da
  -- etapa e da tarefa; a chamada inteira precisa voltar atrás.
  v_msg := null;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform projeto_criar_da_precificacao(v_l4, v_pbad, false, null);
  exception when others then
    v_msg := sqlerrm;
  end;
  reset role;
  v_total := v_total + 1;
  if v_msg is not null
     and not exists (select 1 from projetos where crm_linha_id = v_l4)
     and not exists (select 1 from projeto_itens where origem_item_id in (v_e, v_tt)) then
    v_texto := v_texto || 'OK     falha no meio não deixa projeto pela metade (' || v_msg || ')' || E'\n';
  else
    v_falhas := v_falhas + 1;
    v_texto := v_texto || 'FALHOU falha no meio não deixa projeto pela metade — veio: '
               || coalesce(v_msg, 'a chamada passou') || E'\n';
  end if;

  raise exception E'RESULTADO DA MIGRATION 064 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
