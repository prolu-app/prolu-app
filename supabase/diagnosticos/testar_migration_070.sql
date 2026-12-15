-- ════════════════════════════════════════════════════════════════
-- Testes da migration_070 (indicadores padrão sem duplicatas).
-- UM BLOCO DE CADA VEZ. O bloco 1 só lê.
--   Bloco 2 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, mentoria/ativa)
--   e, só dentro da transação, um gestor temporário. Num escritório de
--   cliente só CONTA os indicadores antes e depois (nada é apagado nem criado).
--   Para o teste do master, apaga os padrão do escritório de TESTE dentro da
--   transação (desfeito pelo erro final).
-- ════════════════════════════════════════════════════════════════

-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'índice único parcial indicadores_padrao_unico existe' as item,
       exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'indicadores'
                and indexname = 'indicadores_padrao_unico'
                and indexdef ilike '%unique%' and indexdef ilike '%(empresa_id, fonte_coluna)%'
                and indexdef ilike '%where (fonte_coluna is not null)%') as ok
union all select 'nenhum indicador padrão duplicado',
       not exists (select 1 from indicadores where fonte_coluna is not null
                    group by empresa_id, fonte_coluna having count(*) > 1)
union all select 'função existe, SECURITY INVOKER e search_path fixo',
       exists (select 1 from pg_proc p
                where p.oid = to_regprocedure('public.indicadores_garantir_padrao(uuid)')
                  and not p.prosecdef
                  and array_to_string(p.proconfig, ',') ilike '%search_path=public%')
union all select 'anon não executa a função',
       not has_function_privilege('anon', 'public.indicadores_garantir_padrao(uuid)', 'execute')
union all select 'authenticated executa a função',
       has_function_privilege('authenticated', 'public.indicadores_garantir_padrao(uuid)', 'execute');


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 070 — falhas: 0 de 10") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid; v_m_auth uuid; v_pa_auth uuid;
  v_g_auth uuid := gen_random_uuid();
  v_outro uuid; v_outro_antes bigint;
  v_n int; v_c bigint;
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
  select u.auth_id into v_pa_auth from usuarios u where u.role = 'prolu_admin' and u.auth_id is not null limit 1;
  -- um escritório de cliente (não o de teste, não o do prolu_admin)
  select e.id into v_outro from empresas e
   where e.id <> v_t
     and e.id is distinct from (select empresa_id from usuarios where auth_id = v_pa_auth)
   order by e.created_at limit 1;

  -- gestor temporário no escritório de teste
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_g_auth, c_inst, 'authenticated', 'authenticated', 'teste070.gestor@exemplo.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
  insert into usuarios (auth_id, empresa_id, nome, email, role)
  values (v_g_auth, v_t, 'Teste 070 gestor', 'teste070.gestor@exemplo.invalid', 'gestor');

  -- parte do zero no escritório de TESTE (desfeito no fim); o cliente só é
  -- contado antes e depois, nunca alterado
  delete from indicadores where empresa_id = v_t and fonte_coluna is not null;
  select count(*) into v_outro_antes from indicadores where empresa_id = v_outro;

  -- ── gestor não cria ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_g_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_n := indicadores_garantir_padrao(v_t);
  reset role;
  select count(*) into v_c from indicadores where empresa_id = v_t and fonte_coluna is not null;
  v_total := v_total + 1;
  if v_n <> 0 or v_c <> 0 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ gestor criou indicadores (' || v_n || ')';
  end if;

  -- ── master: 1ª chamada cria os 6, 2ª não cria nada ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_n := indicadores_garantir_padrao(v_t);
  reset role;
  v_total := v_total + 1;
  if v_n <> 6 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ 1ª chamada do master deveria criar 6, criou ' || v_n;
  end if;
  select count(*) into v_c from indicador_metas m join indicadores i on i.id = m.indicador_id
   where i.empresa_id = v_t and i.fonte_coluna is not null
     and m.ano = extract(year from (now() at time zone 'America/Sao_Paulo'))::int and m.meta = 0;
  v_total := v_total + 1;
  if v_c <> 6 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ deveria haver 6 metas 0 do ano, há ' || v_c;
  end if;

  set local role authenticated;
  v_n := indicadores_garantir_padrao(v_t);
  reset role;
  select count(*) into v_c from indicadores where empresa_id = v_t and fonte_coluna is not null;
  v_total := v_total + 1;
  if v_n <> 0 or v_c <> 6 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ 2ª chamada deveria ser 0 (veio ' || v_n || ') e manter 6 (há ' || v_c || ')';
  end if;

  -- ── índice barra cópia direta de um padrão ──
  v_total := v_total + 1;
  begin
    insert into indicadores (empresa_id, nome, unidade, grupo, tipo, fonte_coluna)
    values (v_t, 'Faturamento', 'R$', 'Financeiro', 'automatico', 'faturamento');
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ índice deixou duplicar "faturamento"';
  exception when unique_violation then null;
  end;

  -- ── manuais com o mesmo nome continuam permitidos ──
  v_total := v_total + 1;
  begin
    insert into indicadores (empresa_id, nome, unidade, grupo, tipo) values
      (v_t, 'TESTE 070 manual', '#', 'Outros', 'manual'),
      (v_t, 'TESTE 070 manual', '#', 'Outros', 'manual');
  exception when others then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ dois manuais com o mesmo nome foram barrados: ' || sqlerrm;
  end;

  -- ── master não cria em outro escritório ──
  v_total := v_total + 1;
  if v_outro is null then
    v_texto := v_texto || E'\n(sem outro escritório para testar — contado como ok)';
  else
    set local role authenticated;
    v_n := indicadores_garantir_padrao(v_outro);
    reset role;
    select count(*) into v_c from indicadores where empresa_id = v_outro;
    if v_n <> 0 or v_c <> v_outro_antes then
      v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ master do teste criou indicadores em outro escritório';
    end if;
  end if;

  -- ── empresa nula → 0 ──
  set local role authenticated;
  v_n := indicadores_garantir_padrao(null);
  reset role;
  v_total := v_total + 1;
  if v_n <> 0 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ empresa nula deveria devolver 0';
  end if;

  -- ── prolu_admin "entrando como" escritório de cliente: não cria nada ──
  v_total := v_total + 1;
  if v_pa_auth is null or v_outro is null then
    v_texto := v_texto || E'\n(sem prolu_admin/cliente para testar — contado como ok)';
  else
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_pa_auth, 'role', 'authenticated')::text, true);
    set local role authenticated;
    v_n := indicadores_garantir_padrao(v_outro);
    reset role;
    select count(*) into v_c from indicadores where empresa_id = v_outro;
    if v_n <> 0 or v_c <> v_outro_antes then
      v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ prolu_admin criou indicadores no escritório de cliente';
    end if;
  end if;

  -- ── anon não chega na função ──
  v_total := v_total + 1;
  perform set_config('request.jwt.claims', '', true);
  begin
    set local role anon;
    v_n := indicadores_garantir_padrao(v_t);
    reset role;
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ anon executou a função';
  exception when insufficient_privilege then reset role;
  end;

  raise exception E'RESULTADO DA MIGRATION 070 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
