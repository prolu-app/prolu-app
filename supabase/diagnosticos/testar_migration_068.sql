-- ════════════════════════════════════════════════════════════════
-- Testes da migration_068 (prazos das etapas → datas das etapas do projeto).
-- Rodar DEPOIS dela. UM BLOCO DE CADA VEZ.
--   Bloco 1 só lê.
--   Bloco 2 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, que precisa
--   estar mentoria/ativa; o teste NÃO muda plano nem status dele) e cria só
--   dentro da transação: um gestor temporário, negócios e precificações
--   "TESTE 068" e as colunas fixas do CRM que faltarem. Não toca em
--   escritório de cliente.
-- O cálculo das datas (dias úteis, feriados, Páscoa) é testado no app:
--   node scripts/testar_projetos.mjs. Aqui as datas entram prontas.
-- ════════════════════════════════════════════════════════════════

-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'colunas prazo_dias, prazo_tipo e prazo_apos_etapa_id' as item,
       (select count(*) from information_schema.columns
         where table_name = 'precificacao_etapas'
           and column_name in ('prazo_dias', 'prazo_tipo', 'prazo_apos_etapa_id')) = 3 as ok
union all select 'prazo_tipo com padrão uteis',
       (select column_default like '%uteis%' from information_schema.columns
         where table_name = 'precificacao_etapas' and column_name = 'prazo_tipo')
union all select 'restrições de dias, tipo e referência',
       (select count(*) from pg_constraint
         where conrelid = 'public.precificacao_etapas'::regclass
           and conname in ('precificacao_etapas_prazo_dias_valido', 'precificacao_etapas_prazo_tipo_valido', 'precificacao_etapas_prazo_apos_outra')) = 3
union all select 'função nova (6 parâmetros) existe',
       to_regprocedure('public.projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb)') is not null
union all select 'função antiga (4 parâmetros) não existe mais',
       to_regprocedure('public.projeto_criar_da_precificacao(uuid, uuid, boolean, text)') is null
union all select 'função é DEFINER com search_path fixo',
       (select prosecdef and array_to_string(proconfig, ',') like '%search_path=public%'
          from pg_proc where oid = 'public.projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb)'::regprocedure)
union all select 'authenticated executa; anon não',
       has_function_privilege('authenticated', 'public.projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb)', 'EXECUTE')
union all select 'RLS de precificacao_etapas continua ligada',
       (select relrowsecurity from pg_class where oid = 'public.precificacao_etapas'::regclass)
union all select 'gatilho de estimadas só do master (066) continua',
       exists (select 1 from pg_trigger where tgrelid = 'public.projeto_itens'::regclass and tgname = 'projeto_itens_2_estimadas' and not tgisinternal);


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 068 — falhas: 0 de 16") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid; v_m_auth uuid;
  v_g_auth uuid := gen_random_uuid();
  v_cols jsonb := '{}'; v_col uuid; s record;
  v_l1 uuid; v_l2 uuid; v_l3 uuid; v_l4 uuid;
  v_p uuid; v_e1 uuid; v_e2 uuid; v_e3 uuid; v_t1 uuid;
  v_outra uuid := gen_random_uuid();
  v_proj uuid; v_n bigint; v_ok boolean;
  v_datas jsonb;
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

  -- gestor temporário (para conferir que a RLS das etapas não mudou)
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_g_auth, c_inst, 'authenticated', 'authenticated', 'teste068.gestor@exemplo.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
  insert into usuarios (auth_id, empresa_id, nome, email, role)
  values (v_g_auth, v_t, 'Teste 068 gestor', 'teste068.gestor@exemplo.invalid', 'gestor');

  -- colunas fixas do CRM (usa as que existem; cria as que faltarem)
  for s in select * from (values
    ('cliente', 'client'), ('cidade', 'text'), ('segmento', 'select'), ('tipo_projeto', 'select'),
    ('valor', 'money'), ('status', 'select'), ('data_fechamento', 'date')
  ) as v(slug, tipo) loop
    v_col := null;
    select c.id into v_col from crm_colunas c where c.empresa_id = v_t and c.opcoes->>'slug' = s.slug;
    if v_col is null then
      insert into crm_colunas (empresa_id, nome, tipo, fixo, ordem, opcoes)
      values (v_t, 'TESTE 068 ' || s.slug, s.tipo, true, 99, jsonb_build_object('fixed', true, 'slug', s.slug))
      returning id into v_col;
    end if;
    v_cols := v_cols || jsonb_build_object(s.slug, v_col::text);
  end loop;

  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(v_cols->>'cliente', 'TESTE 068 A', v_cols->>'status', 'Fechado')) returning id into v_l1;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(v_cols->>'cliente', 'TESTE 068 B', v_cols->>'status', 'Fechado')) returning id into v_l2;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(v_cols->>'cliente', 'TESTE 068 C', v_cols->>'status', 'Fechado')) returning id into v_l3;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(v_cols->>'cliente', 'TESTE 068 D', v_cols->>'status', 'Fechado')) returning id into v_l4;

  -- precificação: E1 = 7 úteis desde o início; E2 = 30 úteis após E1; E3 sem prazo
  insert into precificacoes (empresa_id, nome, valor_hora, margem_pct) values (v_t, 'TESTE 068', 100, 20) returning id into v_p;
  insert into precificacao_etapas (precificacao_id, nome, ordem, prazo_dias, prazo_tipo) values (v_p, 'Estudo', 0, 7, 'uteis') returning id into v_e1;
  insert into precificacao_etapas (precificacao_id, nome, ordem, prazo_dias, prazo_tipo, prazo_apos_etapa_id) values (v_p, 'Executivo', 1, 30, 'uteis', v_e1) returning id into v_e2;
  insert into precificacao_etapas (precificacao_id, nome, ordem) values (v_p, 'Obra', 2) returning id into v_e3;
  insert into precificacao_tarefas (etapa_id, nome, horas_estimadas_soltas, ordem) values (v_e1, 'Levantamento', 2, 0) returning id into v_t1;

  -- ── restrições das colunas novas ──
  v_total := v_total + 1;
  begin
    update precificacao_etapas set prazo_dias = 0 where id = v_e3;
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ prazo_dias = 0 foi aceito';
  exception when check_violation then null; end;
  v_total := v_total + 1;
  begin
    update precificacao_etapas set prazo_dias = 1001 where id = v_e3;
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ prazo_dias = 1001 foi aceito';
  exception when check_violation then null; end;
  v_total := v_total + 1;
  begin
    update precificacao_etapas set prazo_tipo = 'semanas' where id = v_e3;
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ prazo_tipo inválido foi aceito';
  exception when check_violation then null; end;
  v_total := v_total + 1;
  begin
    update precificacao_etapas set prazo_apos_etapa_id = v_e3 where id = v_e3;
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ etapa referenciando a si mesma foi aceita';
  exception when check_violation then null; end;
  v_total := v_total + 1;
  update precificacao_etapas set prazo_dias = 1000, prazo_tipo = 'corridos' where id = v_e3;
  update precificacao_etapas set prazo_dias = null, prazo_tipo = 'uteis' where id = v_e3;
  if (select prazo_dias from precificacao_etapas where id = v_e3) is not null then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ não aceitou 1000 dias corridos / voltar a vazio';
  end if;

  -- ── RLS das etapas não mudou: gestor não lê a precificação ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_g_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from precificacao_etapas where precificacao_id = v_p;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  v_total := v_total + 1;
  if v_n <> 0 then v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ gestor leu etapas da precificação'; end if;

  -- ── criar projeto COM data de início e datas das etapas ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  v_datas := jsonb_build_array(
    jsonb_build_object('etapa_id', v_e1, 'inicio', '2026-03-02', 'prazo', '2026-03-10'),
    jsonb_build_object('etapa_id', v_e2, 'inicio', '2026-03-11', 'prazo', '2026-04-23'),
    jsonb_build_object('etapa_id', v_outra, 'inicio', '2026-01-01', 'prazo', '2026-01-02'));
  v_proj := projeto_criar_da_precificacao(v_l1, v_p, false, null, '2026-03-02', v_datas);

  v_total := v_total + 1;
  if (select data_inicio from projetos where id = v_proj) is distinct from '2026-03-02'::date then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ data de início do projeto não gravada';
  end if;
  v_total := v_total + 1;
  if not exists (select 1 from projeto_itens where projeto_id = v_proj and origem_item_id = v_e1
                  and data_inicio = '2026-03-02' and prazo = '2026-03-10') then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ etapa 1 sem as datas enviadas';
  end if;
  v_total := v_total + 1;
  if not exists (select 1 from projeto_itens where projeto_id = v_proj and origem_item_id = v_e2
                  and data_inicio = '2026-03-11' and prazo = '2026-04-23') then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ etapa 2 sem as datas enviadas';
  end if;
  v_total := v_total + 1;
  if exists (select 1 from projeto_itens where projeto_id = v_proj and origem_item_id = v_e3
              and (data_inicio is not null or prazo is not null)) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ etapa sem prazo recebeu datas';
  end if;
  v_total := v_total + 1;
  if exists (select 1 from projeto_itens where projeto_id = v_proj and nivel > 1 and (data_inicio is not null or prazo is not null))
     or not exists (select 1 from projeto_itens where projeto_id = v_proj and origem_item_id = v_t1 and horas_estimadas = 2) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ tarefa recebeu datas ou perdeu as horas estimadas';
  end if;
  v_total := v_total + 1;
  if exists (select 1 from projeto_itens where projeto_id = v_proj and data_inicio = '2026-01-01') then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ id de etapa de fora da precificação foi usado';
  end if;

  -- ── sem data de início: datas enviadas são ignoradas ──
  v_proj := projeto_criar_da_precificacao(v_l2, v_p, false, null, null, v_datas);
  v_total := v_total + 1;
  if exists (select 1 from projeto_itens where projeto_id = v_proj and (data_inicio is not null or prazo is not null))
     or (select data_inicio from projetos where id = v_proj) is not null then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ sem data de início, alguma data foi gravada';
  end if;

  -- ── chamada antiga (4 parâmetros, sem datas): igual à 064 ──
  v_proj := projeto_criar_da_precificacao(v_l3, v_p, false, null);
  v_total := v_total + 1;
  if (select count(*) from projeto_itens where projeto_id = v_proj) <> 4
     or exists (select 1 from projeto_itens where projeto_id = v_proj and (data_inicio is not null or prazo is not null)) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ chamada sem datas não ficou igual à 064';
  end if;

  -- ── prazo antes do início é recusado (e nada é criado) ──
  v_total := v_total + 1;
  begin
    perform projeto_criar_da_precificacao(v_l4, v_p, false, null, '2026-03-02',
      jsonb_build_array(jsonb_build_object('etapa_id', v_e1, 'inicio', '2026-03-10', 'prazo', '2026-03-02')));
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ prazo antes do início foi aceito';
  exception when others then
    if exists (select 1 from projetos where crm_linha_id = v_l4) then
      v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ projeto criado mesmo com datas inválidas';
    end if;
  end;

  -- ── formato inválido é recusado ──
  v_total := v_total + 1;
  begin
    perform projeto_criar_da_precificacao(v_l4, v_p, false, null, '2026-03-02', '{"x": 1}'::jsonb);
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ datas fora de lista foram aceitas';
  exception when others then null; end;

  perform set_config('request.jwt.claims', '', true);

  raise exception E'RESULTADO DA MIGRATION 068 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
