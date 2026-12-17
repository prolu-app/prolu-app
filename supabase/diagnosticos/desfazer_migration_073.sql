-- ════════════════════════════════════════════════════════════════
-- DESFAZER MIGRATION 073 — reabre o INSERT direto em empresas/usuarios,
-- volta completar_cadastro para 3 parâmetros e tira os 3 endereços novos
-- de slug_reservado(). Rodar no SQL Editor. Uma transação só.
--
-- ANTES: se o front que passa p_aceite_no_perfil já estiver no ar, volte-o
-- (ou aceite que o passo de perfil de contas antigas dê erro até lá): a
-- função de 3 parâmetros não conhece esse argumento. O cadastro novo e o
-- convite não passam o argumento e seguem funcionando.
--
-- Policies recriadas: as definições conhecidas das migrations 001/007. Se o
-- banco tinha outra policy de INSERT com outro nome, ela apareceu no NOTICE
-- da 073 ("Removendo policy de INSERT …"); recrie-a à mão se precisar.
-- Aceites já gravados com now() pela 073 ficam como estão.
-- ════════════════════════════════════════════════════════════════

begin;

-- 1. INSERT pela API (estado anterior: 001/007 e o grant padrão)
drop policy if exists "cadastro: INSERT só pela RPC" on empresas;
drop policy if exists "cadastro: INSERT só pela RPC" on usuarios;

drop policy if exists "usuario autenticado cria empresa" on empresas;
create policy "usuario autenticado cria empresa" on empresas
  for insert with check (auth.uid() is not null);

drop policy if exists "usuario cria o próprio registro" on usuarios;
create policy "usuario cria o próprio registro" on usuarios
  for insert with check (auth_id = auth.uid());

grant insert on empresas to authenticated;
grant insert on usuarios to authenticated;
-- anon continua sem INSERT em usuarios (migration_061)

-- 2. completar_cadastro de 3 parâmetros (corpo da migration_072)
drop function if exists public.completar_cadastro(text, text, text, boolean);

create or replace function completar_cadastro(
  p_nome text,
  p_escritorio text default null,
  p_whatsapp text default null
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

  perform pg_advisory_xact_lock(hashtextextended('completar_cadastro:' || v_uid::text, 0));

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
    insert into empresas (nome, plano, status_conta, criado_por)
    values (v_escritorio, 'starter', 'ativa', v_uid)
    returning id into v_empresa_id;
    v_role := 'master';
  end if;

  insert into usuarios (auth_id, empresa_id, nome, email, role)
  values (v_uid, v_empresa_id, v_nome, v_au.email, v_role)
  returning id into v_usuario_id;

  if v_por_convite then
    update convites set status = 'aceito' where id = v_convite.id;
  end if;

  v_meta := coalesce(v_au.raw_user_meta_data, '{}'::jsonb);
  v_whatsapp := coalesce(cadastro_whatsapp_e164(p_whatsapp),
                         cadastro_whatsapp_e164(v_meta->>'whatsapp'));
  if lower(coalesce(v_meta->>'aceitou_termos', '')) = 'true' then
    v_aceite_em := v_au.created_at;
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

revoke all on function completar_cadastro(text, text, text) from public, anon;
grant execute on function completar_cadastro(text, text, text) to authenticated;

-- 3. slug_reservado() da migration_041
create or replace function slug_reservado(p_slug text)
returns boolean language sql immutable as $$
  select lower(coalesce(p_slug, '')) = any (array[
    'admin', 'aceitar-convite', 'agente-prolu', 'api', 'app', 'assets', 'avisos',
    'base-conhecimento', 'cadastro', 'cliente-ideal', 'clientes', 'configuracoes',
    'contato', 'crm', 'dashboard', 'embed', 'entrar', 'equipe', 'formularios',
    'indicadores', 'login', 'logout', 'minha-pagina', 'onboarding', 'plano-pratico',
    'precificacao', 'privacidade', 'prolu', 'shadows', 'static', 'suporte',
    'termos', 'textures', 'www'
  ])
$$;

notify pgrst, 'reload schema';

commit;
