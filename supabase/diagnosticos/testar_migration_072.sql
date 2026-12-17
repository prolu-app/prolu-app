-- ════════════════════════════════════════════════════════════════
-- Testes da migration_072 (completar_cadastro e usuario_contato).
-- Rodar DEPOIS dela. UM BLOCO DE CADA VEZ.
--   Bloco 1 só lê.
--   Bloco 2 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Ele usa o escritório de TESTE (master andresouzavr@gmail.com) e cria,
--   só dentro da transação, logins, pessoas, convites e escritórios
--   temporários (*@exemplo.invalid, "TESTE 072 …"). Também cria, só dentro
--   da transação, um gatilho que simula falha no meio do cadastro e tira a
--   trava de papel de `convites` para forjar um convite prolu_admin.
--   Não toca em escritório de cliente.
--
-- DEPOIS DA MIGRATION 073 este arquivo descreve o estado antigo: o bloco 1
-- dá erro (completar_cadastro passou a ter 4 parâmetros) e os cenários
-- "policy antiga …" falham de propósito (o INSERT direto foi fechado).
-- Use diagnosticos/testar_migration_073.sql.
-- ════════════════════════════════════════════════════════════════


-- ── 1. Estrutura (esperado: todas as linhas com ok = true) ──
select 'tabela usuario_contato' as item,
       to_regclass('public.usuario_contato') is not null as ok
union all select 'RLS ligada em usuario_contato',
       (select relrowsecurity from pg_class where oid = 'public.usuario_contato'::regclass)
union all select 'check E.164 do whatsapp',
       exists (select 1 from pg_constraint where conname = 'usuario_contato_whatsapp_formato')
union all select 'usuario_contato.usuario_id → usuarios (cascade)',
       exists (select 1 from pg_constraint
                where conrelid = 'public.usuario_contato'::regclass and contype = 'f'
                  and confrelid = 'public.usuarios'::regclass and confdeltype = 'c')
union all select 'policies: própria lê, prolu_admin lê, própria atualiza (3)',
       (select count(*) = 3 from pg_policies where tablename = 'usuario_contato')
union all select 'nenhuma policy de INSERT/DELETE em usuario_contato',
       not exists (select 1 from pg_policies where tablename = 'usuario_contato' and cmd in ('INSERT', 'DELETE', 'ALL'))
union all select 'authenticated NÃO insere nem apaga em usuario_contato',
       not has_table_privilege('authenticated', 'public.usuario_contato', 'INSERT')
       and not has_table_privilege('authenticated', 'public.usuario_contato', 'DELETE')
union all select 'authenticated só atualiza a coluna whatsapp',
       has_column_privilege('authenticated', 'public.usuario_contato', 'whatsapp', 'UPDATE')
       and not has_column_privilege('authenticated', 'public.usuario_contato', 'aceitou_termos_em', 'UPDATE')
       and not has_column_privilege('authenticated', 'public.usuario_contato', 'usuario_id', 'UPDATE')
union all select 'anon sem acesso a usuario_contato',
       not has_table_privilege('anon', 'public.usuario_contato', 'SELECT')
       and not has_table_privilege('anon', 'public.usuario_contato', 'UPDATE')
union all select 'completar_cadastro é DEFINER com search_path',
       (select prosecdef and proconfig::text like '%search_path=public%'
          from pg_proc where oid = 'public.completar_cadastro(text, text, text)'::regprocedure)
union all select 'authenticated executa completar_cadastro',
       has_function_privilege('authenticated', 'public.completar_cadastro(text, text, text)', 'EXECUTE')
union all select 'anon NÃO executa completar_cadastro',
       not has_function_privilege('anon', 'public.completar_cadastro(text, text, text)', 'EXECUTE')
union all select 'API não chama cadastro_whatsapp_e164',
       not has_function_privilege('anon', 'public.cadastro_whatsapp_e164(text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.cadastro_whatsapp_e164(text)', 'EXECUTE')
union all select 'policies de INSERT antigas continuam (empresas e usuarios)',
       exists (select 1 from pg_policies where tablename = 'empresas' and policyname = 'usuario autenticado cria empresa')
       and exists (select 1 from pg_policies where tablename = 'usuarios' and policyname = 'usuario cria o próprio registro')
union all select 'normalização: (43) 99999-8888 → +5543999998888',
       cadastro_whatsapp_e164('(43) 99999-8888') = '+5543999998888'
union all select 'normalização: inválidos viram null',
       cadastro_whatsapp_e164('abc123') is null and cadastro_whatsapp_e164('') is null
       and cadastro_whatsapp_e164(null) is null and cadastro_whatsapp_e164('+55 43 9999') is null
union all select 'normalização: internacional mantido',
       cadastro_whatsapp_e164('+1 415 555 0100') = '+14155550100';


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 072 — falhas: 0 de 36") ──
do $cenarios$
declare
  c_inst constant uuid := '00000000-0000-0000-0000-000000000000';
  v_t uuid;                     -- escritório de teste
  v_m_auth uuid; v_m_id uuid;   -- master real do escritório de teste
  v_n_auth  uuid := gen_random_uuid();  -- pessoa nova, sem convite
  v_nc_auth uuid := gen_random_uuid();  -- e-mail NÃO confirmado (com convite)
  v_iv_auth uuid := gen_random_uuid();  -- convidada como gestor
  v_io_auth uuid := gen_random_uuid();  -- outra pessoa (convite não é dela)
  v_ia_auth uuid := gen_random_uuid();  -- convite forjado como prolu_admin
  v_wi_auth uuid := gen_random_uuid();  -- WhatsApp inválido no cadastro
  v_wv_auth uuid := gen_random_uuid();  -- WhatsApp válido no cadastro
  v_wp_auth uuid := gen_random_uuid();  -- WhatsApp no cadastro e no parâmetro
  v_tt_auth uuid := gen_random_uuid();  -- aceitou os termos
  v_tt_criado timestamptz := date_trunc('second', now() - interval '3 days');
  v_c1_auth uuid := gen_random_uuid(); v_c1_id uuid;  -- comum com contato
  v_c2_auth uuid := gen_random_uuid(); v_c2_id uuid;  -- colega comum
  v_g1_auth uuid := gen_random_uuid(); v_g1_id uuid;  -- gestor
  v_p1_auth uuid := gen_random_uuid(); v_p1_id uuid;  -- prolu_admin (temp)
  v_nova uuid := gen_random_uuid();     -- empresa do cadastro direto (policy antiga)
  r record; v_val text; v_cmd_ok boolean; v_check boolean; v_msg text; v_res text; v_ok boolean;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  -- Escritório de teste
  select u.empresa_id, u.auth_id, u.id into v_t, v_m_auth, v_m_id
    from usuarios u
   where lower(u.email) = 'andresouzavr@gmail.com' and u.role = 'master';
  if v_t is null then
    raise exception 'andresouzavr@gmail.com não é master de nenhum escritório — teste abortado.';
  end if;

  -- Logins temporários
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select f.a, c_inst, 'authenticated', 'authenticated', f.e, '',
         case when f.conf then now() end, '{}'::jsonb, f.meta, f.criado, now()
    from (values
      (v_n_auth,  'teste072.nova@exemplo.invalid',          true,  '{}'::jsonb, now()),
      (v_nc_auth, 'teste072.naoconfirmada@exemplo.invalid', false, '{}'::jsonb, now()),
      (v_iv_auth, 'teste072.convidada@exemplo.invalid',     true,  '{}'::jsonb, now()),
      (v_io_auth, 'teste072.outra@exemplo.invalid',         true,  '{}'::jsonb, now()),
      (v_ia_auth, 'teste072.convadmin@exemplo.invalid',     true,  '{}'::jsonb, now()),
      (v_wi_auth, 'teste072.wi@exemplo.invalid',            true,  '{"whatsapp":"abc123"}'::jsonb, now()),
      (v_wv_auth, 'teste072.wv@exemplo.invalid',            true,  '{"whatsapp":"(43) 99999-8888"}'::jsonb, now()),
      (v_wp_auth, 'teste072.wp@exemplo.invalid',            true,  '{"whatsapp":"+5511988887777"}'::jsonb, now()),
      (v_tt_auth, 'teste072.termos@exemplo.invalid',        true,  '{"aceitou_termos":true,"termos_versao":"2026-12"}'::jsonb, v_tt_criado),
      (v_c1_auth, 'teste072.c1@exemplo.invalid',            true,  '{}'::jsonb, now()),
      (v_c2_auth, 'teste072.c2@exemplo.invalid',            true,  '{}'::jsonb, now()),
      (v_g1_auth, 'teste072.g1@exemplo.invalid',            true,  '{}'::jsonb, now()),
      (v_p1_auth, 'teste072.p1@exemplo.invalid',            true,  '{}'::jsonb, now())
    ) as f(a, e, conf, meta, criado);

  -- Pessoas temporárias no escritório de teste (pelo SQL Editor)
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_c1_auth, v_t, 'Teste 072 comum 1', 'teste072.c1@exemplo.invalid', 'comum') returning id into v_c1_id;
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_c2_auth, v_t, 'Teste 072 comum 2', 'teste072.c2@exemplo.invalid', 'comum') returning id into v_c2_id;
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_g1_auth, v_t, 'Teste 072 gestor', 'teste072.g1@exemplo.invalid', 'gestor') returning id into v_g1_id;
  insert into usuarios (auth_id, empresa_id, nome, email, role)
    values (v_p1_auth, v_t, 'Teste 072 admin', 'teste072.p1@exemplo.invalid', 'prolu_admin') returning id into v_p1_id;
  insert into usuario_contato (usuario_id, whatsapp) values (v_c1_id, '+5543911112222');

  -- Convites (e-mail em maiúsculas de propósito). O prolu_admin só entra
  -- tirando a trava da tabela — desfeito no fim, junto com o resto.
  alter table convites drop constraint if exists convites_role_check;
  insert into convites (empresa_id, email, nome, role, status, convidado_por) values
    (v_t, 'Teste072.Convidada@exemplo.invalid', 'Convidada', 'gestor', 'pendente', v_m_id),
    (v_t, 'teste072.naoconfirmada@exemplo.invalid', 'Não confirmada', 'comum', 'pendente', v_m_id),
    (v_t, 'teste072.convadmin@exemplo.invalid', 'Forjado', 'prolu_admin', 'pendente', v_m_id);

  -- Falha simulada no meio: o INSERT em usuarios com este nome dá erro
  create or replace function public.teste072_falha() returns trigger language plpgsql as $f$
  begin
    if new.nome = 'FALHA 072' then raise exception 'falha simulada no meio do cadastro'; end if;
    return new;
  end $f$;
  create trigger zz_teste072_falha before insert on usuarios
    for each row execute function public.teste072_falha();

  -- Cada cenário roda isolado (subtransação desfeita no fim) e parte do mesmo
  -- estado. prep e sql rodam com o papel/login do cenário; resultado compara
  -- o texto devolvido por sql; verifica roda depois, como SQL Editor.
  for r in select * from (values
    -- ── recusas ──
    ('sem login recusado', 'falha', 'authenticated', null::uuid, null::text,
      $q$select completar_cadastro('Sem login', 'TESTE 072 x')::text$q$, null::text, null::text),
    ('anon sem permissão', 'falha', 'anon', null::uuid, null,
      $q$select completar_cadastro('Anon', 'TESTE 072 x')::text$q$, null, null),
    ('e-mail não confirmado recusado (mesmo com convite)', 'falha', 'authenticated', v_nc_auth, null,
      $q$select completar_cadastro('Não confirmada', 'TESTE 072 nc')::text$q$, null,
      format('select not exists (select 1 from usuarios where auth_id = %L)', v_nc_auth)),
    ('nome vazio recusado', 'falha', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('   ', 'TESTE 072 nome vazio')::text$q$, null,
      format('select not exists (select 1 from empresas where criado_por = %L)', v_n_auth)),
    ('nome com 121 caracteres recusado', 'falha', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro(repeat('a', 121), 'TESTE 072 nome longo')::text$q$, null, null),
    ('escritório vazio recusado', 'falha', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('Nova', '   ')::text$q$, null,
      format('select not exists (select 1 from empresas where criado_por = %L)', v_n_auth)),
    ('falha no meio não deixa empresa órfã', 'falha', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('FALHA 072', 'TESTE 072 órfã')::text$q$, null,
      format('select not exists (select 1 from empresas where nome = %L) and not exists (select 1 from usuarios where auth_id = %L)',
             'TESTE 072 órfã', v_n_auth)),
    -- ── cadastro novo ──
    ('cadastro novo: empresa starter/ativa + master + criado_por', 'passa', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('  Nova 072  ', 'TESTE 072 escritório novo')->>'role'$q$, 'master',
      format($v$select exists (select 1 from usuarios u join empresas e on e.id = u.empresa_id
                               where u.auth_id = %1$L and u.role = 'master' and u.nome = 'Nova 072'
                                 and u.email = 'teste072.nova@exemplo.invalid'
                                 and e.nome = 'TESTE 072 escritório novo' and e.plano = 'starter'
                                 and e.status_conta = 'ativa' and e.criado_por = %1$L and e.slug is not null)
                and (select count(*) from empresas where criado_por = %1$L) = 1$v$, v_n_auth)),
    ('cadastro novo copia o Plano Prático padrão', 'passa', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('Nova 072', 'TESTE 072 plano prático')::text$q$, null,
      format('select (select count(*) from plano_acoes a join usuarios u on u.empresa_id = a.empresa_id where u.auth_id = %L)
                   = (select count(*) from plano_modelo_acoes)', v_n_auth)),
    ('cadastro sem WhatsApp nem aceite não cria contato', 'passa', 'authenticated', v_n_auth, null,
      $q$select completar_cadastro('Nova 072', 'TESTE 072 sem contato')::text$q$, null,
      format('select not exists (select 1 from usuario_contato uc join usuarios u on u.id = uc.usuario_id where u.auth_id = %L)', v_n_auth)),
    ('segunda chamada não cria nada', 'passa', 'authenticated', v_n_auth,
      $q$select completar_cadastro('Nova 072', 'TESTE 072 primeira')$q$,
      $q$select completar_cadastro('Nova 072', 'TESTE 072 segunda')->>'ja_existia'$q$, 'true',
      format($v$select (select count(*) from empresas where criado_por = %1$L) = 1
                   and (select count(*) from usuarios where auth_id = %1$L) = 1
                   and not exists (select 1 from empresas where nome = 'TESTE 072 segunda')$v$, v_n_auth)),
    ('quem já tem cadastro recebe o próprio escritório', 'passa', 'authenticated', v_m_auth, null,
      $q$select completar_cadastro('Outro nome', 'TESTE 072 não cria')->>'empresa_id'$q$, v_t::text,
      $q$select not exists (select 1 from empresas where nome = 'TESTE 072 não cria')$q$),
    -- ── convite ──
    ('convite: escritório e papel do convite, convite aceito', 'passa', 'authenticated', v_iv_auth, null,
      $q$select completar_cadastro('Convidada 072')->>'convite'$q$, 'true',
      format($v$select exists (select 1 from usuarios where auth_id = %1$L and empresa_id = %2$L and role = 'gestor')
                   and exists (select 1 from convites where empresa_id = %2$L
                                 and lower(email) = 'teste072.convidada@exemplo.invalid' and status = 'aceito')$v$,
             v_iv_auth, v_t)),
    ('convite ignora o nome de escritório enviado', 'passa', 'authenticated', v_iv_auth, null,
      $q$select completar_cadastro('Convidada 072', 'TESTE 072 não deve existir')->>'empresa_id'$q$, v_t::text,
      $q$select not exists (select 1 from empresas where nome = 'TESTE 072 não deve existir')$q$),
    ('convite de outro e-mail não vale', 'falha', 'authenticated', v_io_auth, null,
      $q$select completar_cadastro('Outra 072')::text$q$, null,
      format('select not exists (select 1 from usuarios where auth_id = %L)', v_io_auth)),
    ('convite de outro e-mail: cria o próprio escritório', 'passa', 'authenticated', v_io_auth, null,
      $q$select completar_cadastro('Outra 072', 'TESTE 072 da outra')->>'role'$q$, 'master',
      format($v$select exists (select 1 from usuarios where auth_id = %1$L and empresa_id <> %2$L and role = 'master')
                   and exists (select 1 from convites where empresa_id = %2$L
                                 and lower(email) = 'teste072.convidada@exemplo.invalid' and status = 'pendente')$v$,
             v_io_auth, v_t)),
    ('convite prolu_admin nunca é aplicado (sem escritório: recusa)', 'falha', 'authenticated', v_ia_auth, null,
      $q$select completar_cadastro('Forjado 072')::text$q$, null,
      format('select not exists (select 1 from usuarios where auth_id = %L)', v_ia_auth)),
    ('convite prolu_admin nunca é aplicado (vira master do próprio)', 'passa', 'authenticated', v_ia_auth, null,
      $q$select completar_cadastro('Forjado 072', 'TESTE 072 do forjado')->>'role'$q$, 'master',
      format($v$select exists (select 1 from usuarios where auth_id = %1$L and empresa_id <> %2$L and role = 'master')
                   and not exists (select 1 from usuarios where auth_id = %1$L and role = 'prolu_admin')$v$,
             v_ia_auth, v_t)),
    -- ── WhatsApp e termos ──
    ('WhatsApp inválido é ignorado sem bloquear', 'passa', 'authenticated', v_wi_auth, null,
      $q$select completar_cadastro('Wi 072', 'TESTE 072 wi')->>'role'$q$, 'master',
      format('select not exists (select 1 from usuario_contato uc join usuarios u on u.id = uc.usuario_id where u.auth_id = %L)', v_wi_auth)),
    ('WhatsApp do cadastro (metadata) gravado em E.164', 'passa', 'authenticated', v_wv_auth, null,
      $q$select completar_cadastro('Wv 072', 'TESTE 072 wv')::text$q$, null,
      format($v$select (select uc.whatsapp from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                         where u.auth_id = %L) = '+5543999998888'$v$, v_wv_auth)),
    ('p_whatsapp prevalece sobre o do cadastro', 'passa', 'authenticated', v_wp_auth, null,
      $q$select completar_cadastro('Wp 072', 'TESTE 072 wp', '(21) 97777-6666')::text$q$, null,
      format($v$select (select uc.whatsapp from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                         where u.auth_id = %L) = '+5521977776666'$v$, v_wp_auth)),
    ('p_whatsapp inválido: vale o do cadastro', 'passa', 'authenticated', v_wp_auth, null,
      $q$select completar_cadastro('Wp 072', 'TESTE 072 wp', '123')::text$q$, null,
      format($v$select (select uc.whatsapp from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                         where u.auth_id = %L) = '+5511988887777'$v$, v_wp_auth)),
    ('aceite dos termos gravado (data da conta + versão)', 'passa', 'authenticated', v_tt_auth, null,
      $q$select completar_cadastro('Termos 072', 'TESTE 072 termos')::text$q$, null,
      format($v$select exists (select 1 from usuario_contato uc join usuarios u on u.id = uc.usuario_id
                               where u.auth_id = %L and uc.aceitou_termos_em = %L::timestamptz
                                 and uc.termos_versao = '2026-12' and uc.whatsapp is null)$v$, v_tt_auth, v_tt_criado)),
    -- ── usuario_contato: quem lê e quem grava ──
    ('contato: a própria pessoa lê', 'passa', 'authenticated', v_c1_auth, null,
      format('select count(*)::text from usuario_contato where usuario_id = %L', v_c1_id), '1', null),
    ('contato: colega do mesmo escritório NÃO lê', 'passa', 'authenticated', v_c2_auth, null,
      format('select count(*)::text from usuario_contato where usuario_id = %L', v_c1_id), '0', null),
    ('contato: gestor do escritório NÃO lê', 'passa', 'authenticated', v_g1_auth, null,
      format('select count(*)::text from usuario_contato where usuario_id = %L', v_c1_id), '0', null),
    ('contato: master do escritório NÃO lê', 'passa', 'authenticated', v_m_auth, null,
      format('select count(*)::text from usuario_contato where usuario_id = %L', v_c1_id), '0', null),
    ('contato: prolu_admin lê', 'passa', 'authenticated', v_p1_auth, null,
      format('select count(*)::text from usuario_contato where usuario_id = %L', v_c1_id), '1', null),
    ('contato: anon NÃO lê', 'falha', 'anon', null::uuid, null,
      'select count(*)::text from usuario_contato', null, null),
    ('contato: a própria pessoa altera o WhatsApp', 'passa', 'authenticated', v_c1_auth, null,
      format($v$with x as (update usuario_contato set whatsapp = '+5543988887777' where usuario_id = %L returning 1)
               select count(*)::text from x$v$, v_c1_id), '1',
      format($v$select whatsapp = '+5543988887777' from usuario_contato where usuario_id = %L$v$, v_c1_id)),
    ('contato: a própria pessoa NÃO altera o aceite', 'falha', 'authenticated', v_c1_auth, null,
      format('update usuario_contato set aceitou_termos_em = now() where usuario_id = %L returning 1', v_c1_id), null, null),
    ('contato: colega NÃO altera o de outra pessoa', 'passa', 'authenticated', v_c2_auth, null,
      format($v$with x as (update usuario_contato set whatsapp = '+5543900000000' where usuario_id = %L returning 1)
               select count(*)::text from x$v$, v_c1_id), '0', null),
    ('contato: prolu_admin NÃO altera', 'passa', 'authenticated', v_p1_auth, null,
      format($v$with x as (update usuario_contato set whatsapp = '+5543900000000' where usuario_id = %L returning 1)
               select count(*)::text from x$v$, v_c1_id), '0', null),
    ('contato: ninguém insere pela API', 'falha', 'authenticated', v_c2_auth, null,
      format($v$insert into usuario_contato (usuario_id, whatsapp) values (%L, '+5543911113333') returning 1$v$, v_c2_id), null, null),
    -- ── transição: o caminho antigo (INSERT direto) continua ──
    ('policy antiga: cadastro direto (empresa + master)', 'passa', 'authenticated', v_n_auth,
      format('insert into empresas (id, nome) values (%L, %L)', v_nova, 'TESTE 072 direto'),
      format('insert into usuarios (auth_id, empresa_id, nome, email, role) values (%L, %L, %L, %L, %L) returning role',
             v_n_auth, v_nova, 'Nova direto', 'teste072.nova@exemplo.invalid', 'master'), 'master',
      format('select criado_por = %L and plano = %L from empresas where id = %L', v_n_auth, 'starter', v_nova)),
    ('policy antiga: convite aceito por INSERT direto', 'passa', 'authenticated', v_iv_auth, null,
      format('insert into usuarios (auth_id, empresa_id, nome, email, role) values (%L, %L, %L, %L, %L) returning role',
             v_iv_auth, v_t, 'Convidada direto', 'teste072.convidada@exemplo.invalid', 'gestor'), 'gestor',
      format($v$select status = 'aceito' from convites where empresa_id = %L and lower(email) = 'teste072.convidada@exemplo.invalid'$v$, v_t))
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

  raise exception E'RESULTADO DA MIGRATION 072 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
