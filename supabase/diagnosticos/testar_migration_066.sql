-- ════════════════════════════════════════════════════════════════
-- Testes da migration_066 (horas estimadas só do master).
-- Rodar DEPOIS dela. UM BLOCO DE CADA VEZ.
--   Blocos 1 e 2 só leem.
--   Bloco 3 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, que precisa
--   estar mentoria/ativa; o teste NÃO muda plano nem status dele) e cria só
--   dentro da transação: gestor, comum e prolu_admin temporários nesse
--   escritório, projeto/negócio/precificação "TESTE 066", as colunas fixas
--   do CRM que faltarem e um escritório "TESTE 066 X". Não toca em
--   escritório de cliente.
-- ════════════════════════════════════════════════════════════════


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'gatilho projeto_itens_2_estimadas existe' as item,
       exists (select 1 from pg_trigger where tgname = 'projeto_itens_2_estimadas'
                 and tgrelid = 'public.projeto_itens'::regclass and not tgisinternal) as ok
union all select 'função é INVOKER (decide por current_user)',
       (select not prosecdef from pg_proc where oid = 'public.projeto_itens_estimadas_permissao()'::regprocedure)
union all select 'gatilho de integridade da 063 continua',
       exists (select 1 from pg_trigger where tgname = 'projeto_itens_1_integridade' and tgrelid = 'public.projeto_itens'::regclass)
union all select 'políticas de projeto_itens são as 5 da 063',
       (select array_agg(policyname::text order by policyname) from pg_policies where tablename = 'projeto_itens')
         = array['plano libera delete', 'plano libera insert', 'plano libera update', 'projeto_itens: equipe grava', 'projeto_itens: le'];


-- ── 2. Diagnóstico: horas TRABALHADAS próprias em item que tem itens dentro ──
-- (a tela soma e mostra "inclui X h lançadas antes nesta tarefa").
-- Esperado hoje: 0 linhas (a 065 é nova). Se vier alguma, nada se perde:
-- o valor continua entrando no total.
select e.nome as escritorio, p.nome as projeto, i.nivel, i.nome as item, i.horas_realizadas
  from projeto_itens i
  join projetos p on p.id = i.projeto_id
  join empresas e on e.id = i.empresa_id
 where i.horas_realizadas <> 0
   and exists (select 1 from projeto_itens f where f.parent_id = i.id)
 order by e.nome, p.nome, i.nivel, i.nome;


-- ── 3. Cenários (esperado: erro "RESULTADO DA MIGRATION 066 — falhas: 0 de 21") ──
--      "passa" = recebeu ou alterou ao menos 1 linha (e a verificação, se
--      houver, deu certo). "falha" = 0 linhas (RLS filtrou) ou erro.
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid; v_m_auth uuid;
  v_g_auth uuid := gen_random_uuid();
  v_c_auth uuid := gen_random_uuid();
  v_a_auth uuid := gen_random_uuid();                         -- prolu_admin (T = escritório dele)
  v_x uuid := gen_random_uuid();
  v_mx_auth uuid := gen_random_uuid();
  v_cols jsonb := '{}'; v_col uuid; s record;
  v_l uuid; v_pr uuid; v_pe uuid; v_pt uuid;                  -- negócio e precificação
  v_p uuid; v_e uuid; v_t1 uuid; v_s1 uuid; v_d1 uuid; v_d2 uuid;
  v_up text := 'update projeto_itens set %s where id = %L';
  v_ins text := 'insert into projeto_itens (projeto_id, parent_id, nome%s) values (%L, %L, %L%s)';
  r record; v_n bigint; v_ok boolean; v_msg text; v_res text;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  select u.empresa_id, u.auth_id into v_t, v_m_auth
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
      (v_g_auth,  'teste066.gestor@exemplo.invalid'),
      (v_c_auth,  'teste066.comum@exemplo.invalid'),
      (v_a_auth,  'teste066.admin@exemplo.invalid'),
      (v_mx_auth, 'teste066.masterx@exemplo.invalid')
    ) as f(a, e);
  insert into empresas (id, nome) values (v_x, 'TESTE 066 escritório X');
  insert into usuarios (auth_id, empresa_id, nome, email, role) values
    (v_g_auth,  v_t, 'Teste 066 gestor', 'teste066.gestor@exemplo.invalid', 'gestor'),
    (v_c_auth,  v_t, 'Teste 066 comum',  'teste066.comum@exemplo.invalid',  'comum'),
    (v_a_auth,  v_t, 'Teste 066 admin',  'teste066.admin@exemplo.invalid',  'prolu_admin'),
    (v_mx_auth, v_x, 'Teste 066 master X', 'teste066.masterx@exemplo.invalid', 'master');

  -- Projeto e itens (como postgres: o gatilho deixa passar)
  insert into projetos (empresa_id, nome) values (v_t, 'TESTE 066') returning id into v_p;
  insert into projeto_itens (projeto_id, nome) values (v_p, 'Etapa') returning id into v_e;
  insert into projeto_itens (projeto_id, parent_id, nome, horas_estimadas) values (v_p, v_e, 'Tarefa', 4) returning id into v_t1;
  insert into projeto_itens (projeto_id, parent_id, nome, horas_estimadas) values (v_p, v_t1, 'Subtarefa', 2) returning id into v_s1;
  insert into projeto_itens (projeto_id, parent_id, nome) values (v_p, v_e, 'Apagar 1') returning id into v_d1;
  insert into projeto_itens (projeto_id, parent_id, nome, horas_estimadas) values (v_p, v_e, 'Apagar 2', 3) returning id into v_d2;

  -- Negócio Fechado + precificação (2 h soltas na tarefa + 3 h na subtarefa)
  for s in select * from (values
    ('cliente', 'client'), ('cidade', 'text'), ('segmento', 'select'), ('tipo_projeto', 'select'),
    ('valor', 'money'), ('status', 'select'), ('data_fechamento', 'date')
  ) as v(slug, tipo) loop
    v_col := null;
    select c.id into v_col from crm_colunas c where c.empresa_id = v_t and c.opcoes->>'slug' = s.slug;
    if v_col is null then
      insert into crm_colunas (empresa_id, nome, tipo, fixo, ordem, opcoes)
      values (v_t, 'TESTE 066 ' || s.slug, s.tipo, true, 99, jsonb_build_object('fixed', true, 'slug', s.slug))
      returning id into v_col;
    end if;
    v_cols := v_cols || jsonb_build_object(s.slug, v_col::text);
  end loop;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(
    v_cols->>'cliente', 'TESTE 066 Cliente', v_cols->>'status', 'Fechado', v_cols->>'valor', 1000))
    returning id into v_l;
  insert into precificacoes (empresa_id, nome, crm_linha_id, valor_hora, margem_pct)
    values (v_t, 'TESTE 066', v_l, 100, 20) returning id into v_pr;
  insert into precificacao_etapas (precificacao_id, nome, ordem) values (v_pr, 'Estudo', 0) returning id into v_pe;
  insert into precificacao_tarefas (etapa_id, nome, horas_estimadas_soltas, ordem) values (v_pe, 'Planta', 2, 0) returning id into v_pt;
  insert into precificacao_subtarefas (tarefa_id, nome, horas_estimadas, ordem) values (v_pt, 'Medição', 3, 0);

  for r in select * from (values
    -- ── master (e prolu_admin no próprio escritório) mexem nas estimadas ──
    ('master altera estimadas',                  'passa', 'authenticated', v_m_auth, format(v_up, 'horas_estimadas = 6.5', v_t1),
      format('select horas_estimadas = 6.5 from projeto_itens where id = %L', v_t1)),
    ('master limpa estimadas (null)',            'passa', 'authenticated', v_m_auth, format(v_up, 'horas_estimadas = null', v_s1), null),
    ('master cria item com estimadas',           'passa', 'authenticated', v_m_auth,
      format(v_ins, ', horas_estimadas', v_p, v_e, 'Nova do master', ', 5'), null),
    ('prolu_admin no próprio escritório altera estimadas', 'passa', 'authenticated', v_a_auth, format(v_up, 'horas_estimadas = 7', v_t1), null),
    -- ── gestor e comum: recusados nas estimadas ──
    ('gestor altera estimadas',                  'falha', 'authenticated', v_g_auth, format(v_up, 'horas_estimadas = 1', v_t1), null),
    ('comum altera estimadas',                   'falha', 'authenticated', v_c_auth, format(v_up, 'horas_estimadas = 1', v_t1), null),
    ('gestor limpa estimadas (null)',            'falha', 'authenticated', v_g_auth, format(v_up, 'horas_estimadas = null', v_t1), null),
    ('comum muda nome e estimadas juntos',       'falha', 'authenticated', v_c_auth, format(v_up, 'nome = ''x'', horas_estimadas = 9', v_t1), null),
    ('gestor cria item com estimadas',           'falha', 'authenticated', v_g_auth,
      format(v_ins, ', horas_estimadas', v_p, v_e, 'Nova do gestor', ', 2'), null),
    ('comum cria item com estimadas',            'falha', 'authenticated', v_c_auth,
      format(v_ins, ', horas_estimadas', v_p, v_e, 'Nova do comum', ', 2'), null),
    -- ── o resto continua liberado para gestor e comum ──
    ('gestor cria item sem estimadas',           'passa', 'authenticated', v_g_auth, format(v_ins, '', v_p, v_e, 'Nova do gestor', ''), null),
    ('comum cria subtarefa sem estimadas',       'passa', 'authenticated', v_c_auth, format(v_ins, '', v_p, v_t1, 'Nova do comum', ''), null),
    ('comum renomeia (estimadas iguais passam)', 'passa', 'authenticated', v_c_auth, format(v_up, 'nome = ''Tarefa renomeada'', horas_estimadas = horas_estimadas', v_t1),
      format('select nome = %L and horas_estimadas = 7 from projeto_itens where id = %L', 'Tarefa renomeada', v_t1)),
    ('gestor move (ordem)',                      'passa', 'authenticated', v_g_auth, format(v_up, 'ordem = 9', v_t1), null),
    ('comum conclui e lança horas trabalhadas',  'passa', 'authenticated', v_c_auth, format(v_up, 'status = ''concluido'', horas_realizadas = 1.5', v_s1), null),
    ('comum exclui item sem estimadas',          'passa', 'authenticated', v_c_auth, format('delete from projeto_itens where id = %L', v_d1), null),
    ('gestor exclui item com estimadas',         'passa', 'authenticated', v_g_auth, format('delete from projeto_itens where id = %L', v_d2), null),
    -- ── fora do escritório / sem login ──
    ('master de outro escritório não altera',    'falha', 'authenticated', v_mx_auth, format(v_up, 'horas_estimadas = 1', v_t1), null),
    ('anon não altera',                          'falha', 'anon',          null::uuid, format(v_up, 'horas_estimadas = 1', v_t1), null),
    -- ── criação pela precificação (064) segue copiando as estimadas ──
    ('master cria projeto da precificação com as estimadas', 'passa', 'authenticated', v_m_auth,
      format('select count(projeto_criar_da_precificacao(%L, %L, false, null))', v_l, v_pr),
      format('select (select sum(i.horas_estimadas) from projeto_itens i join projetos p on p.id = i.projeto_id
                       where p.crm_linha_id = %1$L) = 5
                 and (select i.horas_estimadas from projeto_itens i join projetos p on p.id = i.projeto_id
                       where p.crm_linha_id = %1$L and i.nivel = 2) = 2', v_l)),
    ('gestor segue sem executar a precificação', 'falha', 'authenticated', v_g_auth,
      format('select count(projeto_criar_da_precificacao(%L, %L, false, null))', v_l, v_pr), null)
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

  raise exception E'RESULTADO DA MIGRATION 066 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
