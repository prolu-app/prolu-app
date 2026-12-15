-- ⚠ OBSOLETO DEPOIS DA MIGRATION 071 (fechamentos sem reserva na proposta).
-- Com a 071 rodada, os casos "C" deste arquivo (fechamento vazio usando a
-- proposta 700, na soma 1950 e na criação de projeto) FALHAM DE PROPÓSITO:
-- a regra mudou. Use diagnosticos/testar_migration_071.sql. Mantido só como
-- histórico da 069; não apagar.

-- ════════════════════════════════════════════════════════════════
-- Testes da migration_069 (Valor da proposta × Valor de fechamento).
-- UM BLOCO DE CADA VEZ. Os blocos 0, 1 e 2 só leem.
--   Bloco 0: rode ANTES e DEPOIS da 069 — os números da Melina não podem mudar.
--   Bloco 3 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, mentoria/ativa)
--   e cria só dentro da transação: um gestor e um comum temporários e
--   negócios "TESTE 069". Não toca em escritório de cliente.
-- ════════════════════════════════════════════════════════════════

-- ── 0. Melina: fechados da importação (esperado: 23 e 319580.00) ──
--    Todas as datas de fechamento (não só o ano corrente). Roda antes e
--    depois da 069 (a coluna "valor" existe nas duas versões).
select count(*) as fechados, sum(f.valor) as soma
  from _fechamentos_base((select id from empresas where slug = 'melinapinheiro'), '1900-01-01', '2999-12-31') f;


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'todo escritório com "Valor da proposta" tem "Valor de fechamento"' as item,
       not exists (
         select 1 from crm_colunas v
          where jsonb_typeof(v.opcoes) = 'object' and v.opcoes->>'slug' = 'valor'
            and not exists (select 1 from crm_colunas f where f.empresa_id = v.empresa_id
                             and jsonb_typeof(f.opcoes) = 'object' and f.opcoes->>'slug' = 'valor_fechamento')) as ok
union all select '"Valor de fechamento" logo depois de "Valor da proposta" (criadas pela 069)',
       not exists (
         select 1 from crm_colunas v
           join crm_colunas f on f.empresa_id = v.empresa_id and f.opcoes->>'slug' = 'valor_fechamento'
          where jsonb_typeof(v.opcoes) = 'object' and v.opcoes->>'slug' = 'valor'
            and f.ordem <> v.ordem + 1)
union all select 'nenhuma coluna fixa duplicada',
       not exists (select 1 from crm_colunas where jsonb_typeof(opcoes) = 'object' and opcoes->>'slug' is not null
                    group by empresa_id, opcoes->>'slug' having count(*) > 1)
union all select 'backfill: todo "Fechado" com proposta tem valor de fechamento',
       not exists (
         select 1 from crm_linhas l
           join lateral (
             select max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as s,
                    max(case when c.opcoes->>'slug' = 'valor'            then c.id::text end) as v,
                    max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as f
               from crm_colunas c where c.empresa_id = l.empresa_id and jsonb_typeof(c.opcoes) = 'object') k on true
          where l.valores->>k.s = 'Fechado'
            and crm_numeric_ou_nulo(l.valores -> k.v) is not null
            and crm_numeric_ou_nulo(l.valores -> k.f) is null)
union all select 'backfill: nenhum negócio aberto ganhou valor de fechamento',
       not exists (
         select 1 from crm_linhas l
           join lateral (
             select max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as s,
                    max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as f
               from crm_colunas c where c.empresa_id = l.empresa_id and jsonb_typeof(c.opcoes) = 'object') k on true
          where l.valores->>k.s is distinct from 'Fechado'
            and crm_numeric_ou_nulo(l.valores -> k.f) is not null)
union all select 'gatilho de limpeza existe',
       exists (select 1 from pg_trigger where tgrelid = 'public.crm_linhas'::regclass and tgname = 'crm_linhas_limpa_fechamento' and not tgisinternal)
union all select 'fn_fechamentos devolve valor_proposta e valor_fechamento',
       (select count(*) from information_schema.parameters
         where specific_name = (select specific_name from information_schema.routines where routine_name = 'fn_fechamentos' and routine_schema = 'public' limit 1)
           and parameter_name in ('valor_proposta', 'valor_fechamento')) = 2
union all select 'fn_fechamentos e _periodo: DEFINER com search_path fixo',
       (select bool_and(prosecdef and array_to_string(proconfig, ',') like '%search_path=public%')
          from pg_proc where oid in ('public.fn_fechamentos(uuid, date, date)'::regprocedure,
                                     'public.fn_fechamentos_periodo(uuid, date, date)'::regprocedure))
union all select 'authenticated executa fn_fechamentos(_periodo); anon não',
       has_function_privilege('authenticated', 'public.fn_fechamentos(uuid, date, date)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.fn_fechamentos_periodo(uuid, date, date)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.fn_fechamentos(uuid, date, date)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.fn_fechamentos_periodo(uuid, date, date)', 'EXECUTE')
union all select '_fechamentos_base: nem authenticated nem anon executam',
       not has_function_privilege('authenticated', 'public._fechamentos_base(uuid, date, date)', 'EXECUTE')
       and not has_function_privilege('anon', 'public._fechamentos_base(uuid, date, date)', 'EXECUTE')
union all select 'ação em massa continua INVOKER (RLS do usuário vale)',
       (select not prosecdef from pg_proc where oid = 'public.crm_linhas_atualizar_em_massa(uuid[], jsonb, date)'::regprocedure)
union all select 'criar projeto: só a versão de 6 parâmetros, DEFINER',
       to_regprocedure('public.projeto_criar_da_precificacao(uuid, uuid, boolean, text)') is null
       and (select prosecdef from pg_proc where oid = 'public.projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb)'::regprocedure)
union all select 'RLS de crm_linhas continua ligada',
       (select relrowsecurity from pg_class where oid = 'public.crm_linhas'::regclass);


-- ── 2. Melina depois da 069: fechamento × proposta (esperado: 23, 319580, e as 3 somas iguais) ──
select count(*) as fechados,
       sum(f.valor) as soma_usada,
       sum(f.valor_fechamento) as soma_fechamento,
       sum(f.valor_proposta) as soma_proposta,
       count(*) filter (where f.valor_fechamento is null) as sem_valor_fechamento
  from _fechamentos_base((select id from empresas where slug = 'melinapinheiro'), '1900-01-01', '2999-12-31') f;


-- ── 3. Cenários (esperado: erro "RESULTADO DA MIGRATION 069 — falhas: 0 de 22") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid; v_m_auth uuid;
  v_g_auth uuid := gen_random_uuid();
  v_c_auth uuid := gen_random_uuid();
  v_cols jsonb := '{}'; v_col uuid; s record;
  c_st text; c_val text; c_vf text; c_df text; c_cli text;
  v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_e uuid; v_f uuid;
  v_n bigint; v_x numeric; v_r record; v_proj uuid;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  select u.empresa_id, u.auth_id into v_t, v_m_auth
    from usuarios u where lower(u.email) = 'andresouzavr@gmail.com' and u.role = 'master';
  if v_t is null then
    raise exception 'andresouzavr@gmail.com não é master de nenhum escritório — teste abortado.';
  end if;
  if not exists (select 1 from empresas where id = v_t and status_conta = 'ativa' and plano = 'mentoria') then
    raise exception 'Escritório de teste precisa estar mentoria/ativa — teste abortado.';
  end if;

  -- gestor e comum temporários
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_g_auth, c_inst, 'authenticated', 'authenticated', 'teste069.gestor@exemplo.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
         (v_c_auth, c_inst, 'authenticated', 'authenticated', 'teste069.comum@exemplo.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
  insert into usuarios (auth_id, empresa_id, nome, email, role) values
    (v_g_auth, v_t, 'Teste 069 gestor', 'teste069.gestor@exemplo.invalid', 'gestor'),
    (v_c_auth, v_t, 'Teste 069 comum',  'teste069.comum@exemplo.invalid',  'comum');

  -- colunas fixas do CRM do escritório de teste (cria as que faltarem)
  for s in select * from (values
    ('cliente', 'client'), ('cidade', 'text'), ('segmento', 'select'), ('tipo_projeto', 'select'),
    ('valor', 'money'), ('valor_fechamento', 'money'), ('status', 'select'), ('data_fechamento', 'date')
  ) as v(slug, tipo) loop
    v_col := null;
    select c.id into v_col from crm_colunas c where c.empresa_id = v_t and c.opcoes->>'slug' = s.slug;
    if v_col is null then
      insert into crm_colunas (empresa_id, nome, tipo, fixo, ordem, opcoes)
      values (v_t, 'TESTE 069 ' || s.slug, s.tipo, true, 99, jsonb_build_object('fixed', true, 'slug', s.slug))
      returning id into v_col;
    end if;
    v_cols := v_cols || jsonb_build_object(s.slug, v_col::text);
  end loop;
  c_st := v_cols->>'status'; c_val := v_cols->>'valor'; c_vf := v_cols->>'valor_fechamento';
  c_df := v_cols->>'data_fechamento'; c_cli := v_cols->>'cliente';

  -- A: fechado, proposta 1000, fechamento 900 · B: fechado, fechamento 0
  -- C: fechado, fechamento vazio (reserva) · D: aberto com proposta · E: aberto sem proposta
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 069 A', c_st, 'Fechado', c_val, 1000, c_vf, 900, c_df, '2001-02-03')) returning id into v_a;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 069 B', c_st, 'Fechado', c_val, 500, c_vf, 0, c_df, '2001-02-03')) returning id into v_b;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 069 C', c_st, 'Fechado', c_val, '700', c_df, '2001-02-03')) returning id into v_c;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 069 D', c_st, 'Aguardando', c_val, 300)) returning id into v_d;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 069 E', c_st, 'Aguardando')) returning id into v_e;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 069 F', c_st, 'Fechado', c_val, 400, c_vf, 350, c_df, '2001-02-03')) returning id into v_f;

  -- ── fechamentos: fechamento, 0 ≠ vazio, reserva na proposta ──
  select * into v_r from _fechamentos_base(v_t, '2001-01-01', '2001-12-31') f where f.linha_id = v_a;
  v_total := v_total + 1;
  if v_r.valor is distinct from 900 or v_r.valor_proposta is distinct from 1000 or v_r.valor_fechamento is distinct from 900 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ A: deveria somar 900 (proposta 1000)';
  end if;
  select * into v_r from _fechamentos_base(v_t, '2001-01-01', '2001-12-31') f where f.linha_id = v_b;
  v_total := v_total + 1;
  if v_r.valor is distinct from 0 or v_r.valor_fechamento is distinct from 0 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ B: fechamento 0 deveria somar 0 (não a proposta)';
  end if;
  select * into v_r from _fechamentos_base(v_t, '2001-01-01', '2001-12-31') f where f.linha_id = v_c;
  v_total := v_total + 1;
  if v_r.valor is distinct from 700 or v_r.valor_fechamento is not null then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ C: fechamento vazio deveria usar a proposta (700) e devolver fechamento nulo';
  end if;
  select sum(valor) into v_x from _fechamentos_base(v_t, '2001-01-01', '2001-12-31');
  v_total := v_total + 1;
  if v_x is distinct from 1950::numeric then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ soma do período deveria ser 1950 (900+0+700+350), veio ' || coalesce(v_x::text, 'null');
  end if;
  -- desconto médio: só A, B e F têm os dois valores → (100 + 500 + 50) / 3
  select avg(valor_proposta - valor_fechamento) into v_x
    from _fechamentos_base(v_t, '2001-01-01', '2001-12-31') where valor_proposta is not null and valor_fechamento is not null;
  v_total := v_total + 1;
  if round(v_x, 2) is distinct from 216.67 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ desconto médio deveria ser 216,67, veio ' || coalesce(v_x::text, 'null');
  end if;

  -- ── três papéis ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from fn_fechamentos(v_t, '2001-01-01', '2001-12-31');
  v_total := v_total + 1;
  if v_n <> 4 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ master deveria ver 4 fechamentos, viu ' || v_n; end if;
  select count(*) into v_n from fn_fechamentos(v_t, '2001-01-01', '2001-12-31') where valor_proposta is not null;
  v_total := v_total + 1;
  if v_n <> 4 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ master deveria receber a proposta'; end if;
  select coalesce(sum(valor_fechado), 0) into v_x from fn_fechamentos_periodo(v_t, '2001-01-01', '2001-12-31');
  v_total := v_total + 1;
  if v_x is distinct from 1950::numeric then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ master: fn_fechamentos_periodo deveria dar 1950'; end if;
  reset role;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_g_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from fn_fechamentos(v_t, '1900-01-01', '2999-12-31');
  v_total := v_total + 1;
  if v_n <> 0 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ gestor recebeu fechamentos (R$)'; end if;
  select count(*) into v_n from fn_fechamentos_periodo(v_t, '1900-01-01', '2999-12-31');
  v_total := v_total + 1;
  if v_n <> 0 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ gestor recebeu total fechado (R$)'; end if;
  select count(*) into v_n from crm_linhas where empresa_id = v_t;
  v_total := v_total + 1;
  if v_n <> 0 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ gestor leu negócios do CRM'; end if;
  v_total := v_total + 1;
  begin
    perform 1 from _fechamentos_base(v_t, null, null);
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ gestor executou _fechamentos_base';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_c_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from fn_fechamentos(v_t, '1900-01-01', '2999-12-31');
  v_total := v_total + 1;
  if v_n <> 0 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ comum recebeu fechamentos (R$)'; end if;
  select count(*) into v_n from fn_fechamentos_periodo(v_t, '1900-01-01', '2999-12-31');
  v_total := v_total + 1;
  if v_n <> 0 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ comum recebeu total fechado (R$)'; end if;
  select count(*) into v_n from crm_linhas where empresa_id = v_t;
  v_total := v_total + 1;
  if v_n <> 0 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ comum leu negócios do CRM'; end if;
  reset role;

  -- ── ação em massa (como master): D tem proposta, E não ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_n := crm_linhas_atualizar_em_massa(array[v_d, v_e], jsonb_build_object(c_st, 'Fechado'), '2001-05-06');
  reset role;
  v_total := v_total + 1;
  if v_n <> 1 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ em massa deveria fechar só 1 (o sem proposta fica de fora), fechou ' || v_n; end if;
  v_total := v_total + 1;
  if not exists (select 1 from crm_linhas where id = v_d and valores->>c_st = 'Fechado'
                  and crm_numeric_ou_nulo(valores->c_vf) = 300 and valores->>c_df = '2001-05-06') then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ em massa: D deveria fechar com fechamento 300 e data 06/05';
  end if;
  v_total := v_total + 1;
  if not exists (select 1 from crm_linhas where id = v_e and valores->>c_st = 'Aguardando') then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ em massa: E (sem proposta) mudou de status';
  end if;

  -- ── saiu de "Fechado": limpa valor e data (edição individual e em massa) ──
  update crm_linhas set valores = valores || jsonb_build_object(c_st, 'Perdido') where id = v_a;
  v_total := v_total + 1;
  if exists (select 1 from crm_linhas where id = v_a and (crm_numeric_ou_nulo(valores->c_vf) is not null or coalesce(valores->>c_df, '') <> '')) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ edição: sair de Fechado não limpou valor/data de fechamento';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform crm_linhas_atualizar_em_massa(array[v_d], jsonb_build_object(c_st, 'Aguardando'), '2001-05-06');
  reset role;
  v_total := v_total + 1;
  if exists (select 1 from crm_linhas where id = v_d and (crm_numeric_ou_nulo(valores->c_vf) is not null or coalesce(valores->>c_df, '') <> '')) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ em massa: sair de Fechado não limpou valor/data de fechamento';
  end if;

  -- ── criar projeto copia o valor de FECHAMENTO (reserva: proposta) ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  v_proj := projeto_criar_da_precificacao(v_f, null, true, null);
  v_total := v_total + 1;
  if not exists (select 1 from projeto_financeiro where projeto_id = v_proj and valor_fechado = 350 and data_fechamento = '2001-02-03') then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ criar projeto: deveria copiar fechamento 350 e a data';
  end if;
  v_proj := projeto_criar_da_precificacao(v_c, null, true, null);
  v_total := v_total + 1;
  if not exists (select 1 from projeto_financeiro where projeto_id = v_proj and valor_fechado = 700) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ criar projeto: fechamento vazio deveria usar a proposta (700)';
  end if;
  perform set_config('request.jwt.claims', '', true);

  raise exception E'RESULTADO DA MIGRATION 069 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
