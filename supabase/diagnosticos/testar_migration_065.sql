-- ════════════════════════════════════════════════════════════════
-- Testes da migration_065 (horas trabalhadas e anotações dos itens).
-- Rodar DEPOIS dela. UM BLOCO DE CADA VEZ.
--   Bloco 1 só lê.
--   Bloco 2 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, que precisa
--   estar mentoria/ativa; o teste NÃO muda plano nem status dele) e cria só
--   dentro da transação: gestor e comum temporários nesse escritório, os
--   projetos "TESTE 065" (um ativo e um arquivado) e um escritório
--   "TESTE 065 X" (plano starter, com master e projeto próprios). Não toca em
--   escritório de cliente.
-- A 065 não mexe em políticas; mesmo assim os três papéis são testados nas
-- colunas novas, e as regras da 063 (arquivado, integridade, financeiro) são
-- conferidas de novo.
-- ════════════════════════════════════════════════════════════════


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'horas_realizadas: numeric(8,2), not null, padrão 0' as item,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'projeto_itens' and column_name = 'horas_realizadas'
                  and data_type = 'numeric' and numeric_precision = 8 and numeric_scale = 2
                  and is_nullable = 'NO' and column_default like '0%') as ok
union all select 'anotacoes: jsonb, aceita null',
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'projeto_itens' and column_name = 'anotacoes'
                  and data_type = 'jsonb' and is_nullable = 'YES')
union all select 'restrição de horas trabalhadas',
       exists (select 1 from pg_constraint where conname = 'projeto_itens_horas_realizadas_validas')
union all select 'restrição de anotações',
       exists (select 1 from pg_constraint where conname = 'projeto_itens_anotacoes_valida')
union all select 'itens antigos ficaram com 0 h trabalhadas',
       not exists (select 1 from projeto_itens where horas_realizadas is null)
union all select 'gatilho de integridade da 063 continua',
       exists (select 1 from pg_trigger where tgname = 'projeto_itens_1_integridade' and tgrelid = 'public.projeto_itens'::regclass)
union all select 'políticas de projeto_itens são as 5 da 063',
       (select array_agg(policyname::text order by policyname) from pg_policies where tablename = 'projeto_itens')
         = array['plano libera delete', 'plano libera insert', 'plano libera update', 'projeto_itens: equipe grava', 'projeto_itens: le']
union all select 'anon sem acesso a projeto_itens',
       not has_table_privilege('anon', 'public.projeto_itens', 'SELECT')
       and not has_table_privilege('anon', 'public.projeto_itens', 'UPDATE');


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 065 — falhas: 0 de 36") ──
--      "passa" = recebeu ou alterou ao menos 1 linha (e a verificação, se
--      houver, deu certo). "falha" = 0 linhas (RLS filtrou) ou erro.
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid; v_m_auth uuid;                                   -- escritório de teste e master real
  v_g_auth uuid := gen_random_uuid();                        -- gestor (temp, T)
  v_c_auth uuid := gen_random_uuid();                        -- comum (temp, T)
  v_x uuid := gen_random_uuid();                             -- outro escritório (temp, starter)
  v_mx_auth uuid := gen_random_uuid(); v_mx_id uuid;
  v_p uuid; v_pa uuid; v_px uuid;                            -- projetos: ativo, arquivado, do X
  v_e uuid; v_t1 uuid; v_s1 uuid; v_ea uuid; v_ex uuid;      -- itens
  v_up text := 'update projeto_itens set %s where id = %L';
  v_doc text := '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Reunião com o cliente"}]}]}';
  v_doc_link text := '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "site", "marks": [{"type": "link", "attrs": {"href": "%s"}}]}]}]}';
  v_doc_lista text := '{"type": "doc", "content": [{"type": "bulletList", "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "x", "marks": [{"type": "bold"}, {"type": "link", "attrs": {"href": "javascript:alert(1)"}}]}]}]}]}]}';
  v_doc_grande text;
  r record; v_n bigint; v_ok boolean; v_msg text; v_res text;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  -- Escritório de teste
  select u.empresa_id, u.auth_id into v_t, v_m_auth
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
      (v_g_auth,  'teste065.gestor@exemplo.invalid'),
      (v_c_auth,  'teste065.comum@exemplo.invalid'),
      (v_mx_auth, 'teste065.masterx@exemplo.invalid')
    ) as f(a, e);

  insert into empresas (id, nome) values (v_x, 'TESTE 065 escritório X');  -- nasce starter/ativa

  insert into usuarios (auth_id, empresa_id, nome, email, role) values
    (v_g_auth,  v_t, 'Teste 065 gestor', 'teste065.gestor@exemplo.invalid', 'gestor'),
    (v_c_auth,  v_t, 'Teste 065 comum',  'teste065.comum@exemplo.invalid',  'comum');
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_mx_auth, v_x, 'Teste 065 master X', 'teste065.masterx@exemplo.invalid', 'master')
    returning id into v_mx_id;

  -- Projetos e itens (gravados como postgres: a RLS não se aplica aqui)
  insert into projetos (empresa_id, nome) values (v_t, 'TESTE 065 ativo') returning id into v_p;
  insert into projetos (empresa_id, nome, situacao) values (v_t, 'TESTE 065 arquivado', 'arquivado') returning id into v_pa;
  insert into projetos (empresa_id, nome) values (v_x, 'TESTE 065 X') returning id into v_px;
  -- financeiro existe (senão "não lê o financeiro" passaria por não haver linha)
  insert into projeto_financeiro (projeto_id, valor_fechado) values (v_p, 1000);
  insert into projeto_itens (projeto_id, nome) values (v_p, 'Etapa') returning id into v_e;
  insert into projeto_itens (projeto_id, parent_id, nome, horas_estimadas) values (v_p, v_e, 'Tarefa', 4) returning id into v_t1;
  insert into projeto_itens (projeto_id, parent_id, nome) values (v_p, v_t1, 'Subtarefa') returning id into v_s1;
  insert into projeto_itens (projeto_id, nome) values (v_pa, 'Etapa arquivada') returning id into v_ea;
  insert into projeto_itens (projeto_id, nome) values (v_px, 'Etapa X') returning id into v_ex;

  v_doc_grande := jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object(
    'type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', repeat('x', 120001))))))::text;

  for r in select * from (values
    -- ── padrão e leitura ──
    ('item novo nasce com 0 h trabalhadas e sem anotação', 'passa', 'authenticated', v_m_auth,
      format('select count(*) from projeto_itens where id = %L and horas_realizadas = 0 and anotacoes is null', v_s1), null),
    ('gestor lê horas e anotações',              'passa', 'authenticated', v_g_auth,
      format('select count(*) from projeto_itens where id = %L and horas_realizadas is not null', v_t1), null),
    ('comum lê horas e anotações',               'passa', 'authenticated', v_c_auth,
      format('select count(*) from (select horas_realizadas, anotacoes from projeto_itens where projeto_id = %L) s', v_p), null),
    -- ── os três papéis gravam as colunas novas (projeto ativo) ──
    ('master grava horas trabalhadas (1,5)',     'passa', 'authenticated', v_m_auth, format(v_up, 'horas_realizadas = 1.5', v_t1),
      format('select horas_realizadas = 1.5 from projeto_itens where id = %L', v_t1)),
    ('gestor grava horas trabalhadas',           'passa', 'authenticated', v_g_auth, format(v_up, 'horas_realizadas = 2', v_s1), null),
    ('comum grava horas trabalhadas',            'passa', 'authenticated', v_c_auth, format(v_up, 'horas_realizadas = 3.25', v_s1),
      format('select horas_realizadas = 3.25 from projeto_itens where id = %L', v_s1)),
    ('master grava anotação',                    'passa', 'authenticated', v_m_auth, format(v_up, format('anotacoes = %L::jsonb', v_doc), v_e), null),
    ('gestor grava anotação na etapa',           'passa', 'authenticated', v_g_auth, format(v_up, format('anotacoes = %L::jsonb', v_doc), v_e), null),
    ('comum grava anotação',                     'passa', 'authenticated', v_c_auth, format(v_up, format('anotacoes = %L::jsonb', v_doc), v_s1),
      format('select anotacoes->''content''->0->''content''->0->>''text'' = %L from projeto_itens where id = %L', 'Reunião com o cliente', v_s1)),
    ('comum apaga a anotação (null)',            'passa', 'authenticated', v_c_auth, format(v_up, 'anotacoes = null', v_s1), null),
    ('link https aceito',                        'passa', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', format(v_doc_link, 'https://exemplo.com/a')), v_t1), null),
    ('link http aceito (maiúsculas)',            'passa', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', format(v_doc_link, 'HTTP://exemplo.com')), v_t1), null),
    -- ── o banco recusa ──
    ('horas trabalhadas negativas',              'falha', 'authenticated', v_m_auth, format(v_up, 'horas_realizadas = -1', v_t1), null),
    ('horas trabalhadas acima de 100 000',       'falha', 'authenticated', v_m_auth, format(v_up, 'horas_realizadas = 100001', v_t1), null),
    ('horas trabalhadas null',                   'falha', 'authenticated', v_m_auth, format(v_up, 'horas_realizadas = null', v_t1), null),
    ('link javascript:',                         'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', format(v_doc_link, 'javascript:alert(1)')), v_t1), null),
    ('link JaVaScRiPt: (maiúsculas)',            'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', format(v_doc_link, 'JaVaScRiPt:alert(1)')), v_t1), null),
    ('link data:',                               'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', format(v_doc_link, 'data:text/html,<script>alert(1)</script>')), v_t1), null),
    ('link com espaço antes do protocolo',       'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', format(v_doc_link, ' javascript:alert(1)')), v_t1), null),
    ('link relativo (//site)',                   'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', format(v_doc_link, '//evil.com')), v_t1), null),
    ('link javascript: escondido dentro de lista', 'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', v_doc_lista), v_t1), null),
    ('link com href que não é texto',            'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', replace(format(v_doc_link, 'x'), '"x"', '{"a": 1}')), v_t1), null),
    ('anotação que é texto (HTML solto)',        'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', '"<script>alert(1)</script>"'), v_t1), null),
    ('anotação que não é doc',                   'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', '{"type": "paragraph"}'), v_t1), null),
    ('anotação acima de 120 000 caracteres',     'falha', 'authenticated', v_c_auth,
      format(v_up, format('anotacoes = %L::jsonb', v_doc_grande), v_t1), null),
    -- ── projeto arquivado: só o master (regra da 063) ──
    ('gestor não grava em projeto arquivado',    'falha', 'authenticated', v_g_auth, format(v_up, 'horas_realizadas = 1', v_ea), null),
    ('comum não grava em projeto arquivado',     'falha', 'authenticated', v_c_auth, format(v_up, format('anotacoes = %L::jsonb', v_doc), v_ea), null),
    ('master grava em projeto arquivado',        'passa', 'authenticated', v_m_auth, format(v_up, 'horas_realizadas = 1', v_ea), null),
    -- ── fora do escritório / sem login / plano ──
    ('master de outro escritório não grava aqui', 'falha', 'authenticated', v_mx_auth, format(v_up, 'horas_realizadas = 1', v_t1), null),
    ('anon não grava',                           'falha', 'anon',          null::uuid, format(v_up, 'horas_realizadas = 1', v_t1), null),
    ('plano starter não grava no próprio escritório', 'falha', 'authenticated', v_mx_auth, format(v_up, 'horas_realizadas = 1', v_ex), null),
    -- ── integridade da 063 continua valendo ──
    ('comum não troca o item de pai',            'falha', 'authenticated', v_c_auth, format(v_up, format('parent_id = %L', v_e), v_s1), null),
    ('responsável de outro escritório é recusado', 'falha', 'authenticated', v_c_auth, format(v_up, format('responsavel_id = %L', v_mx_id), v_s1), null),
    ('concluir pelo comum grava concluido_em',   'passa', 'authenticated', v_c_auth, format(v_up, 'status = ''concluido'', horas_realizadas = 2', v_s1),
      format('select concluido_em is not null and horas_realizadas = 2 from projeto_itens where id = %L', v_s1)),
    -- ── nada de R$ para a equipe ──
    ('gestor segue sem ler o financeiro',        'falha', 'authenticated', v_g_auth, format('select count(*) from projeto_financeiro where projeto_id = %L', v_p), null),
    ('comum segue sem ler o financeiro',         'falha', 'authenticated', v_c_auth, format('select count(*) from projeto_financeiro where projeto_id = %L', v_p), null)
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
                 || case when v_res = 'falha' then ' (' || left(v_msg, 120) || ')' else '' end || E'\n';
    else
      v_falhas := v_falhas + 1;
      v_texto := v_texto || 'FALHOU ' || r.nome || ' — esperado ' || r.esperado || ', veio: '
                 || case when v_res = 'passa' then 'passou' else left(v_msg, 200) end || E'\n';
    end if;
  end loop;

  raise exception E'RESULTADO DA MIGRATION 065 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
