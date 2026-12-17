-- ════════════════════════════════════════════════════════════════
-- Testes da migration_073 (INSERT direto fechado, aceite no perfil,
-- endereços reservados). Rodar DEPOIS dela. UM BLOCO DE CADA VEZ.
--   Blocos 1 e 2 só leem.
--   Bloco 3 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Ele usa o escritório de TESTE (master andresouzavr@gmail.com) e cria,
--   só dentro da transação, logins, pessoas e convites temporários
--   (*@exemplo.invalid, "TESTE 073 …"). Não toca em escritório de cliente.
-- ════════════════════════════════════════════════════════════════


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'nenhuma policy PERMISSIVA de INSERT em empresas/usuarios' as item,
       not exists (select 1 from pg_policies
                    where schemaname = 'public' and tablename in ('empresas', 'usuarios')
                      and cmd = 'INSERT' and permissive = 'PERMISSIVE') as ok
union all select 'trava restritiva de INSERT nas duas tabelas',
       (select count(*) = 2 from pg_policies
         where schemaname = 'public' and tablename in ('empresas', 'usuarios')
           and policyname = 'cadastro: INSERT só pela RPC' and cmd = 'INSERT'
           and permissive = 'RESTRICTIVE' and with_check = 'false')
union all select 'authenticated e anon SEM grant de INSERT (empresas e usuarios)',
       not has_table_privilege('authenticated', 'public.empresas', 'INSERT')
       and not has_table_privilege('authenticated', 'public.usuarios', 'INSERT')
       and not has_table_privilege('anon', 'public.empresas', 'INSERT')
       and not has_table_privilege('anon', 'public.usuarios', 'INSERT')
union all select 'SELECT/UPDATE continuam com grant para authenticated',
       has_table_privilege('authenticated', 'public.empresas', 'SELECT')
       and has_table_privilege('authenticated', 'public.empresas', 'UPDATE')
       and has_table_privilege('authenticated', 'public.usuarios', 'SELECT')
       and has_table_privilege('authenticated', 'public.usuarios', 'UPDATE')
union all select 'policies de SELECT/UPDATE/FOR ALL mantidas',
       exists (select 1 from pg_policies where tablename = 'usuarios' and policyname = 'usuario vê o próprio registro')
       and exists (select 1 from pg_policies where tablename = 'usuarios' and policyname = 'usuario edita o próprio registro')
       and exists (select 1 from pg_policies where tablename = 'usuarios' and policyname = 'master gerencia usuarios da empresa' and cmd = 'ALL')
       and exists (select 1 from pg_policies where tablename = 'empresas' and policyname = 'master atualiza a própria empresa')
union all select 'gatilho usuarios_protege mantido',
       exists (select 1 from pg_trigger where tgname = 'usuarios_protege' and tgrelid = 'public.usuarios'::regclass and not tgisinternal)
union all select 'completar_cadastro: uma versão só, com 4 parâmetros',
       (select count(*) = 1 from pg_proc where proname = 'completar_cadastro' and pronamespace = 'public'::regnamespace)
       and to_regprocedure('public.completar_cadastro(text, text, text, boolean)') is not null
       and to_regprocedure('public.completar_cadastro(text, text, text)') is null
union all select 'completar_cadastro é DEFINER com search_path',
       (select prosecdef and proconfig::text like '%search_path=public%'
          from pg_proc where oid = to_regprocedure('public.completar_cadastro(text, text, text, boolean)'))
union all select 'authenticated executa, anon NÃO',
       has_function_privilege('authenticated', 'public.completar_cadastro(text, text, text, boolean)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.completar_cadastro(text, text, text, boolean)', 'EXECUTE')
union all select 'endereços novos reservados',
       slug_reservado('brand') and slug_reservado('recuperar-senha') and slug_reservado('redefinir-senha')
       and slug_reservado('Brand') and slug_reservado('REDEFINIR-SENHA')
union all select 'endereços antigos continuam reservados (todos os 34)',
       (select bool_and(slug_reservado(s)) from unnest(array[
         'admin', 'aceitar-convite', 'agente-prolu', 'api', 'app', 'assets', 'avisos',
         'base-conhecimento', 'cadastro', 'cliente-ideal', 'clientes', 'configuracoes',
         'contato', 'crm', 'dashboard', 'embed', 'entrar', 'equipe', 'formularios',
         'indicadores', 'login', 'logout', 'minha-pagina', 'onboarding', 'plano-pratico',
         'precificacao', 'privacidade', 'prolu', 'shadows', 'static', 'suporte',
         'termos', 'textures', 'www']) s)
union all select 'endereço comum não é reservado',
       not slug_reservado('estudio-exemplo') and not slug_reservado('brand-studio')
       and not slug_reservado('') and not slug_reservado(null);


-- ── 2. Escritórios que já usavam um endereço agora reservado (só lista; não altera) ──
select id, nome, slug
  from empresas
 where lower(slug) in ('brand', 'recuperar-senha', 'redefinir-senha');


-- ── 3. Cenários (esperado: erro "RESULTADO DA MIGRATION 073 — falhas: 0 de 31") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid;                     -- escritório de teste
  v_m_auth uuid; v_m_id uuid;   -- master real do escritório de teste
  v_n_auth  uuid := gen_random_uuid();  -- pessoa nova, sem convite, sem aceite
  v_iv_auth uuid := gen_random_uuid();  -- convidada como gestor
  v_nt_auth uuid := gen_random_uuid();  -- cadastro novo que aceitou no /cadastro
  v_ap_auth uuid := gen_random_uuid();  -- conta antiga que aceitou no perfil
  v_criado timestamptz := date_trunc('second', now() - interval '3 days');
  v_c1_auth uuid := gen_random_uuid(); v_c1_id uuid;  -- comum do escritório de teste
  v_p1_auth uuid := gen_random_uuid(); v_p1_id uuid;  -- prolu_admin (temp)
  r record; v_val text; v_cmd_ok boolean; v_check boolean; v_msg text; v_res text; v_ok boolean;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  select u.empresa_id, u.auth_id, u.id into v_t, v_m_auth, v_m_id
    from usuarios u
   where lower(u.email) = 'andresouzavr@gmail.com' and u.role = 'master';
  if v_t is null then
    raise exception 'andresouzavr@gmail.com não é master de nenhum escritório — teste abortado.';
  end if;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select f.a, c_inst, 'authenticated', 'authenticated', f.e, '', now(), '{}'::jsonb, f.meta, f.criado, now()
    from (values
      (v_n_auth,  'teste073.nova@exemplo.invalid',      '{}'::jsonb, v_criado),
      (v_iv_auth, 'teste073.convidada@exemplo.invalid', '{"aceitou_termos":true,"termos_versao":"2026-12"}'::jsonb, v_criado),
      (v_nt_auth, 'teste073.novotermos@exemplo.invalid', '{"aceitou_termos":true,"termos_versao":"2026-12"}'::jsonb, v_criado),
      (v_ap_auth, 'teste073.perfil@exemplo.invalid',    '{"aceitou_termos":"true","termos_versao":"2026-12"}'::jsonb, v_criado),
      (v_c1_auth, 'teste073.c1@exemplo.invalid',        '{}'::jsonb, now()),
      (v_p1_auth, 'teste073.p1@exemplo.invalid',        '{}'::jsonb, now())
    ) as f(a, e, meta, criado);

  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_c1_auth, v_t, 'Teste 073 comum', 'teste073.c1@exemplo.invalid', 'comum') returning id into v_c1_id;
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_p1_auth, v_t, 'Teste 073 admin', 'teste073.p1@exemplo.invalid', 'prolu_admin') returning id into v_p1_id;

  insert into convites (empresa_id, email, nome, role, status, convidado_por) values
    (v_t, 'teste073.convidada@exemplo.invalid', 'Convidada', 'gestor', 'pendente', v_m_id);

  -- Mesmo esquema da 072: cada cenário roda isolado (subtransação desfeita).
  for r in select * from (values
    -- ── INSERT direto fechado ──
    ('comum NÃO insere em empresas', 'falha', 'authenticated', v_c1_auth, null::text,
      $q$insert into empresas (nome) values ('TESTE 073 direto comum') returning 1$q$, null::text,
      $q$select not exists (select 1 from empresas where nome = 'TESTE 073 direto comum')$q$),
    ('pessoa nova NÃO insere em empresas', 'falha', 'authenticated', v_n_auth, null,
      $q$insert into empresas (nome) values ('TESTE 073 direto nova') returning 1$q$, null,
      $q$select not exists (select 1 from empresas where nome = 'TESTE 073 direto nova')$q$),
    ('pessoa nova NÃO cria o próprio registro em usuarios', 'falha', 'authenticated', v_n_auth, null,
      format($q$insert into usuarios (auth_id, empresa_id, nome, email, role) values (%L, %L, 'x', 'teste073.nova@exemplo.invalid', 'comum') returning 1$q$, v_n_auth, v_t), null,
      format('select not exists (select 1 from usuarios where auth_id = %L)', v_n_auth)),
    ('convidada NÃO entra por INSERT direto (caminho b da 061)', 'falha', 'authenticated', v_iv_auth, null,
      format($q$insert into usuarios (auth_id, empresa_id, nome, email, role) values (%L, %L, 'x', 'teste073.convidada@exemplo.invalid', 'gestor') returning 1$q$, v_iv_auth, v_t), null,
      format('select not exists (select 1 from usuarios where auth_id = %L)', v_iv_auth)),
    ('master NÃO insere em usuarios (policy FOR ALL)', 'falha', 'authenticated', v_m_auth, null,
      format($q$insert into usuarios (auth_id, empresa_id, nome, email, role) values (%L, %L, 'x', 'teste073.nova@exemplo.invalid', 'comum') returning 1$q$, v_n_auth, v_t), null,
      format('select not exists (select 1 from usuarios where auth_id = %L)', v_n_auth)),
    ('prolu_admin NÃO insere em empresas', 'falha', 'authenticated', v_p1_auth, null,
      $q$insert into empresas (nome) values ('TESTE 073 direto admin') returning 1$q$, null, null),
    ('prolu_admin NÃO insere em usuarios', 'falha', 'authenticated', v_p1_auth, null,
      format($q$insert into usuarios (auth_id, empresa_id, nome, email, role) values (%L, %L, 'x', 'teste073.nova@exemplo.invalid', 'comum') returning 1$q$, v_n_auth, v_t), null, null),
    ('anon NÃO insere em empresas', 'falha', 'anon', null::uuid, null,
      $q$insert into empresas (nome) values ('TESTE 073 direto anon') returning 1$q$, null, null),
    ('anon NÃO insere em usuarios', 'falha', 'anon', null::uuid, null,
      format($q$insert into usuarios (auth_id, empresa_id, nome, email, role) values (%L, %L, 'x', 'x@exemplo.invalid', 'comum') returning 1$q$, v_n_auth, v_t), null, null),
    -- ── completar_cadastro continua criando ──
    ('RPC 3 argumentos: empresa starter/ativa + master', 'passa', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('Nova 073', 'TESTE 073 três args')->>'role'$q$, 'master',
      format($v$select exists (select 1 from usuarios u join empresas e on e.id = u.empresa_id
                               where u.auth_id = %1$L and u.role = 'master' and e.nome = 'TESTE 073 três args'
                                 and e.plano = 'starter' and e.status_conta = 'ativa' and e.criado_por = %1$L)$v$, v_n_auth)),
    ('RPC por nome, como o app no ar (PostgREST)', 'passa', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro(p_nome => 'Nova 073', p_escritorio => 'TESTE 073 por nome', p_whatsapp => null)->>'role'$q$, 'master',
      format('select (select count(*) from empresas where criado_por = %L) = 1', v_n_auth)),
    ('RPC 4 argumentos (false): empresa + master', 'passa', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('Nova 073', 'TESTE 073 quatro args', null, false)->>'role'$q$, 'master',
      $q$select exists (select 1 from empresas where nome = 'TESTE 073 quatro args' and plano = 'starter')$q$),
    ('duas chamadas: um escritório só', 'passa', 'authenticated', v_n_auth,
      $q$select completar_cadastro('Nova 073', 'TESTE 073 primeira')$q$,
      $q$select completar_cadastro('Nova 073', 'TESTE 073 segunda', null, true)->>'ja_existia'$q$, 'true',
      format($v$select (select count(*) from empresas where criado_por = %1$L) = 1
                   and (select count(*) from usuarios where auth_id = %1$L) = 1
                   and not exists (select 1 from empresas where nome = 'TESTE 073 segunda')$v$, v_n_auth)),
    ('convite com 3 argumentos: escritório e papel do convite', 'passa', 'authenticated', v_iv_auth, null,
      $q$select completar_cadastro('Convidada 073')->>'convite'$q$, 'true',
      format($v$select exists (select 1 from usuarios where auth_id = %1$L and empresa_id = %2$L and role = 'gestor')
                   and exists (select 1 from convites where empresa_id = %2$L
                                 and email = 'teste073.convidada@exemplo.invalid' and status = 'aceito')$v$, v_iv_auth, v_t)),
    ('convite com o parâmetro novo', 'passa', 'authenticated', v_iv_auth, null,
      $q$select completar_cadastro(p_nome => 'Convidada 073', p_aceite_no_perfil => true)->>'role'$q$, 'gestor',
      format('select exists (select 1 from usuarios where auth_id = %L and empresa_id = %L)', v_iv_auth, v_t)),
    -- ── data do aceite dos termos ──
    ('cadastro novo (sem o parâmetro): aceite = data da conta', 'passa', 'authenticated', v_nt_auth, null,
      $q$select completar_cadastro('Termos 073', 'TESTE 073 termos novo')::text$q$, null,
      format($v$select exists (select 1 from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                               where u.auth_id = %L and uc.aceitou_termos_em = %L::timestamptz and uc.termos_versao = '2026-12')$v$,
             v_nt_auth, v_criado)),
    ('cadastro novo (false explícito): aceite = data da conta', 'passa', 'authenticated', v_nt_auth, null,
      $q$select completar_cadastro('Termos 073', 'TESTE 073 termos false', null, false)::text$q$, null,
      format($v$select (select uc.aceitou_termos_em from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                         where u.auth_id = %L) = %L::timestamptz$v$, v_nt_auth, v_criado)),
    ('aceite no perfil: grava agora (não a data da conta)', 'passa', 'authenticated', v_ap_auth, null,
      $q$select completar_cadastro('Perfil 073', 'TESTE 073 perfil', null, true)::text$q$, null,
      format($v$select exists (select 1 from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                               where u.auth_id = %L and uc.aceitou_termos_em = now()
                                 and uc.aceitou_termos_em <> %L::timestamptz and uc.termos_versao = '2026-12')$v$,
             v_ap_auth, v_criado)),
    ('aceite no perfil sem aceite nos metadados: nada gravado', 'passa', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('Nova 073', 'TESTE 073 sem aceite', null, true)::text$q$, null,
      format('select not exists (select 1 from usuario_contato uc join usuarios u on u.id = uc.usuario_id where u.auth_id = %L)', v_n_auth)),
    ('p_aceite_no_perfil nulo vale como false', 'passa', 'authenticated', v_nt_auth, null,
      $q$select completar_cadastro('Termos 073', 'TESTE 073 nulo', null, null)::text$q$, null,
      format($v$select (select uc.aceitou_termos_em from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                         where u.auth_id = %L) = %L::timestamptz$v$, v_nt_auth, v_criado)),
    ('anon NÃO executa a RPC', 'falha', 'anon', null::uuid, null,
      $q$select completar_cadastro('Anon', 'TESTE 073 anon', null, true)::text$q$, null, null),
    -- ── endereços ──
    ('master NÃO usa o endereço brand', 'falha', 'authenticated', v_m_auth, null,
      $q$select empresa_atualizar_slug('brand')$q$, null, null),
    ('master NÃO usa o endereço recuperar-senha', 'falha', 'authenticated', v_m_auth, null,
      $q$select empresa_atualizar_slug('recuperar-senha')$q$, null, null),
    ('master NÃO usa o endereço redefinir-senha', 'falha', 'authenticated', v_m_auth, null,
      $q$select empresa_atualizar_slug('redefinir-senha')$q$, null, null),
    ('master NÃO usa um endereço antigo (cadastro)', 'falha', 'authenticated', v_m_auth, null,
      $q$select empresa_atualizar_slug('cadastro')$q$, null, null),
    ('escritório chamado "Brand" ganha brand-escritorio', 'passa', 'authenticated', v_n_auth,
      $q$select completar_cadastro('Nova 073', 'Brand')$q$,
      format('select e.slug from empresas e join usuarios u on u.empresa_id = e.id where u.auth_id = %L', v_n_auth), 'brand-escritorio', null),
    -- ── SELECT/UPDATE continuam ──
    ('comum vê a própria empresa', 'passa', 'authenticated', v_c1_auth, null,
      format('select count(*)::text from empresas where id = %L', v_t), '1', null),
    ('comum vê colegas do escritório', 'passa', 'authenticated', v_c1_auth, null,
      format('select (count(*) >= 2)::text from usuarios where empresa_id = %L', v_t), 'true', null),
    ('comum edita o próprio nome', 'passa', 'authenticated', v_c1_auth, null,
      format($v$with x as (update usuarios set nome = 'Teste 073 comum editado' where id = %L returning 1) select count(*)::text from x$v$, v_c1_id), '1',
      format($v$select nome = 'Teste 073 comum editado' from usuarios where id = %L$v$, v_c1_id)),
    ('master atualiza a própria empresa', 'passa', 'authenticated', v_m_auth, null,
      format('with x as (update empresas set nome = nome where id = %L returning 1) select count(*)::text from x', v_t), '1', null),
    ('master altera o papel de um comum (FOR ALL segue no UPDATE)', 'passa', 'authenticated', v_m_auth, null,
      format($v$with x as (update usuarios set role = 'gestor' where id = %L returning 1) select count(*)::text from x$v$, v_c1_id), '1',
      format($v$select role = 'gestor' from usuarios where id = %L$v$, v_c1_id))
  ) as c(nome, esperado, papel, ator, prep, sql, resultado, verifica) loop
    v_msg := null; v_val := null; v_cmd_ok := false; v_check := null;
    begin
      begin
        perform set_config('request.jwt.claims',
          case when r.ator is null then jsonb_build_object('role', r.papel)
               else jsonb_build_object('sub', r.ator, 'role', r.papel) end::text, true);
        execute format('set local role %I', r.papel);
        if r.prep is not null then execute r.prep; end if;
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

  raise exception E'RESULTADO DA MIGRATION 073 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
