-- ════════════════════════════════════════════════════════════════
-- MIGRATION 073 — Fecha o INSERT direto em empresas e usuarios, corrige a
-- data do aceite dos termos no passo de perfil e reserva endereços novos.
-- Passo 5 do novo cadastro.
-- Rodar no SQL Editor do Supabase ANTES de publicar o front que passa
-- p_aceite_no_perfil (o front no ar hoje continua funcionando com ela).
-- Idempotente. Roda numa transação só (begin/commit abaixo).
-- Testes: diagnosticos/testar_migration_073.sql.
-- Desfazer: diagnosticos/desfazer_migration_073.sql.
--
-- 1. INSERT pela API em empresas e usuarios: fechado para anon e
--    authenticated, por três camadas:
--      a) remove TODA policy só de INSERT nas duas tabelas, achada por
--         consulta a pg_policies (o nome no banco já divergiu das migrations
--         antes; as conhecidas são "usuario autenticado cria empresa" e
--         "usuario cria o próprio registro", migrations 001/007);
--      b) policy RESTRICTIVE de INSERT com with check (false) para anon e
--         authenticated: vale também contra policies FOR ALL, como
--         "master gerencia usuarios da empresa" (061), que seguem valendo
--         para SELECT/UPDATE/DELETE sem nenhuma alteração;
--      c) revoke insert das duas tabelas para anon e authenticated.
--    Quem continua criando: completar_cadastro (SECURITY DEFINER, roda como
--    dono das tabelas: não passa por RLS nem pelo grant) e o service role /
--    SQL Editor. Levantamento (passo 5): nenhuma tela, nem do prolu_admin,
--    nem Edge Function grava direto nessas tabelas; o admin não cria
--    escritório pelo app. Por isso não há exceção para prolu_admin.
--    O gatilho usuarios_protege (061) fica como está (defesa extra).
--
-- 2. completar_cadastro ganha p_aceite_no_perfil boolean default false.
--    true  → conta antiga aceitou os termos agora, no passo de perfil:
--            aceitou_termos_em = now().
--    false → regra da 072: data de criação da conta (aceite no /cadastro).
--    Por que a versão de 3 parâmetros sai: com as duas no banco, a chamada
--    de 3 argumentos (a do app no ar) fica ambígua ("could not choose the
--    best candidate function", PGRST203) e o cadastro pararia. Com uma só
--    função de 4 parâmetros e o último com default, a chamada antiga
--    (p_nome, p_escritorio, p_whatsapp) continua valendo igual. A troca é
--    na mesma transação: não há momento sem a função.
--
-- 3. slug_reservado(): + 'brand', 'recuperar-senha', 'redefinir-senha'
--    (espelho de src/utils/slug.js). Escritório que já usa um desses
--    endereços não é alterado: a migration só avisa (NOTICE).
-- ════════════════════════════════════════════════════════════════

begin;

-- ───────── 1a. Policies só de INSERT (por consulta, não por nome) ─────────
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and tablename in ('empresas', 'usuarios')
       and cmd = 'INSERT'
       and policyname <> 'cadastro: INSERT só pela RPC'
  loop
    raise notice 'Removendo policy de INSERT "%" em %', p.policyname, p.tablename;
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- ───────── 1b. Trava restritiva (vale contra FOR ALL também) ─────────
drop policy if exists "cadastro: INSERT só pela RPC" on empresas;
create policy "cadastro: INSERT só pela RPC" on empresas
  as restrictive
  for insert to anon, authenticated
  with check (false);

drop policy if exists "cadastro: INSERT só pela RPC" on usuarios;
create policy "cadastro: INSERT só pela RPC" on usuarios
  as restrictive
  for insert to anon, authenticated
  with check (false);

-- ───────── 1c. Grant ─────────
revoke insert on empresas from anon, authenticated;
revoke insert on usuarios from anon, authenticated;

-- ───────── 2. completar_cadastro com p_aceite_no_perfil ─────────
drop function if exists public.completar_cadastro(text, text, text);

create or replace function completar_cadastro(
  p_nome text,
  p_escritorio text default null,
  p_whatsapp text default null,
  p_aceite_no_perfil boolean default false
)
returns json
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_au record;
  v_existente record;
  v_convite record;
  v_nome text;
  v_escritorio text;
  v_meta jsonb;
  v_whatsapp text;
  v_aceite_em timestamptz;
  v_versao text;
  v_empresa_id uuid;
  v_usuario_id uuid;
  v_role text;
  v_por_convite boolean := false;
begin
  if v_uid is null then
    raise exception 'Faça login para concluir o cadastro.' using errcode = '42501';
  end if;

  select au.email, au.email_confirmed_at, au.created_at, au.raw_user_meta_data
    into v_au
    from auth.users au
   where au.id = v_uid;
  if not found then
    raise exception 'Login não encontrado.' using errcode = '42501';
  end if;
  if v_au.email is null then
    raise exception 'Login sem e-mail.' using errcode = '42501';
  end if;
  if v_au.email_confirmed_at is null then
    raise exception 'Confirme seu e-mail antes de continuar. Verifique sua caixa de entrada e clique no link de confirmação.'
      using errcode = '42501';
  end if;

  -- Uma chamada por vez para o mesmo login (duplo clique, duas abas)
  perform pg_advisory_xact_lock(hashtextextended('completar_cadastro:' || v_uid::text, 0));

  -- Idempotente: cadastro já feito → devolve o existente, sem criar nada
  select u.id, u.empresa_id, u.role into v_existente
    from usuarios u
   where u.auth_id = v_uid;
  if found then
    return json_build_object(
      'empresa_id', v_existente.empresa_id,
      'usuario_id', v_existente.id,
      'role', v_existente.role,
      'convite', false,
      'ja_existia', true
    );
  end if;

  v_nome := regexp_replace(coalesce(p_nome, ''), '^\s+|\s+$', '', 'g');
  if char_length(v_nome) not between 1 and 120 then
    raise exception 'Informe seu nome (até 120 caracteres).' using errcode = '22023';
  end if;

  -- Convite pendente para o e-mail confirmado (caminho (b) da 061). Havendo
  -- mais de um, vale o mais recente. Papel fora da lista nunca é aplicado.
  select c.id, c.empresa_id, c.role into v_convite
    from convites c
    join empresas e on e.id = c.empresa_id
   where c.status = 'pendente'
     and lower(c.email) = lower(v_au.email)
     and c.role in ('master', 'gestor', 'comum')
   order by c.created_at desc nulls last, c.id
   limit 1
   for update of c;

  if found then
    v_por_convite := true;
    v_empresa_id := v_convite.empresa_id;
    v_role := v_convite.role;
  else
    v_escritorio := regexp_replace(coalesce(p_escritorio, ''), '^\s+|\s+$', '', 'g');
    if char_length(v_escritorio) not between 1 and 120 then
      raise exception 'Informe o nome do escritório (até 120 caracteres).' using errcode = '22023';
    end if;
    -- plano/status explícitos; empresas_protege_plano também força os dois
    insert into empresas (nome, plano, status_conta, criado_por)
    values (v_escritorio, 'starter', 'ativa', v_uid)
    returning id into v_empresa_id;
    v_role := 'master';
  end if;

  insert into usuarios (auth_id, empresa_id, nome, email, role)
  values (v_uid, v_empresa_id, v_nome, v_au.email, v_role)
  returning id into v_usuario_id;

  if v_por_convite then
    -- usuarios_marca_convite_aceito já marca; aqui fica explícito
    update convites set status = 'aceito' where id = v_convite.id;
  end if;

  -- Contato: p_whatsapp prevalece; inválido ou vazio → tenta o do cadastro
  -- (metadata 'whatsapp'); nenhum válido → sem WhatsApp (não bloqueia).
  v_meta := coalesce(v_au.raw_user_meta_data, '{}'::jsonb);
  v_whatsapp := coalesce(cadastro_whatsapp_e164(p_whatsapp),
                         cadastro_whatsapp_e164(v_meta->>'whatsapp'));
  if lower(coalesce(v_meta->>'aceitou_termos', '')) = 'true' then
    -- aceite no /cadastro: data da conta; aceite no passo de perfil (conta
    -- antiga, metadados gravados agora pelo app): agora
    v_aceite_em := case when coalesce(p_aceite_no_perfil, false) then now() else v_au.created_at end;
    v_versao := left(nullif(btrim(v_meta->>'termos_versao'), ''), 40);
  end if;

  if v_whatsapp is not null or v_aceite_em is not null then
    insert into usuario_contato (usuario_id, whatsapp, aceitou_termos_em, termos_versao)
    values (v_usuario_id, v_whatsapp, v_aceite_em, v_versao)
    on conflict (usuario_id) do update
      set whatsapp = coalesce(excluded.whatsapp, usuario_contato.whatsapp),
          aceitou_termos_em = coalesce(excluded.aceitou_termos_em, usuario_contato.aceitou_termos_em),
          termos_versao = coalesce(excluded.termos_versao, usuario_contato.termos_versao);
  end if;

  return json_build_object(
    'empresa_id', v_empresa_id,
    'usuario_id', v_usuario_id,
    'role', v_role,
    'convite', v_por_convite,
    'ja_existia', false
  );
end $$;

revoke all on function completar_cadastro(text, text, text, boolean) from public, anon;
grant execute on function completar_cadastro(text, text, text, boolean) to authenticated;

-- ───────── 3. Endereços reservados ─────────
-- Aviso (não altera nada) se algum escritório já usa um endereço novo
do $$
declare
  v_conflitos text;
begin
  select string_agg(format('%s (%s)', e.slug, e.nome), ', ' order by e.slug)
    into v_conflitos
    from empresas e
   where lower(e.slug) in ('brand', 'recuperar-senha', 'redefinir-senha');
  if v_conflitos is not null then
    raise notice 'Escritórios que já usam um endereço agora reservado (NÃO alterados): %', v_conflitos;
  end if;
end $$;

-- Mesma lista de src/utils/slug.js (SLUGS_RESERVADOS)
create or replace function slug_reservado(p_slug text)
returns boolean language sql immutable as $$
  select lower(coalesce(p_slug, '')) = any (array[
    'admin', 'aceitar-convite', 'agente-prolu', 'api', 'app', 'assets', 'avisos',
    'base-conhecimento', 'brand', 'cadastro', 'cliente-ideal', 'clientes', 'configuracoes',
    'contato', 'crm', 'dashboard', 'embed', 'entrar', 'equipe', 'formularios',
    'indicadores', 'login', 'logout', 'minha-pagina', 'onboarding', 'plano-pratico',
    'precificacao', 'privacidade', 'prolu', 'recuperar-senha', 'redefinir-senha',
    'shadows', 'static', 'suporte',
    'termos', 'textures', 'www'
  ])
$$;

notify pgrst, 'reload schema';

commit;
