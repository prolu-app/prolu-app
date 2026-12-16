-- ════════════════════════════════════════════════════════════════
-- MIGRATION 072 — Cadastro numa função só (completar_cadastro) e contato
-- do usuário (usuario_contato). Passo 2 do novo cadastro.
-- Rodar no SQL Editor do Supabase ANTES de publicar o front que chama
-- completar_cadastro (AuthContext.completeOnboarding). Idempotente.
-- Testes: diagnosticos/testar_migration_072.sql.
-- Desfazer: diagnosticos/desfazer_migration_072.sql.
--
-- O que muda:
--   1. usuario_contato: WhatsApp (E.164) e aceite dos termos de cada usuário.
--      Fora de `usuarios` e de `empresas` de propósito (empresas.whatsapp_numero
--      é o número de NOTIFICAÇÕES do escritório, com opt-in próprio).
--      Lê: a própria pessoa e o prolu_admin. Ninguém mais (nem o master).
--      Grava: só completar_cadastro (sem INSERT pela API); a própria pessoa
--      altera só o whatsapp da sua linha.
--   2. completar_cadastro(p_nome, p_escritorio, p_whatsapp): conclui o
--      cadastro numa transação só (empresa + master, ou entrada por convite).
--
-- O que NÃO muda (transição): as policies de INSERT em empresas/usuarios e o
-- gatilho usuarios_protege (migration_061) continuam como estão. O front
-- antigo (INSERT direto) segue funcionando; o novo passa pela função.
--
-- SEGURANÇA DA FUNÇÃO (DEFINER): dentro dela o current_user é o dono, então
-- os gatilhos usuarios_protege e empresas_registra_criador deixam passar
-- (migration_061, "RPC SECURITY DEFINER que gravar em usuarios passa pelo
-- gatilho"). Por isso a função valida tudo sozinha:
--   • auth.uid() obrigatório e e-mail confirmado em auth.users;
--   • só cria o cadastro de quem chama (auth_id = auth.uid());
--   • um cadastro por login: se já existe, devolve o existente (trava por
--     usuário contra duas chamadas simultâneas);
--   • convite: mesmas regras do caminho (b) da 061 (pendente, mesmo e-mail,
--     e-mail confirmado), papel só master/gestor/comum — nunca prolu_admin;
--   • sem convite: empresa nova starter/ativa com criado_por = auth.uid()
--     (preenchido aqui: o gatilho da 061 não age dentro da função);
--   • tudo na mesma transação: erro no meio desfaz a empresa (sem órfã).
-- Gatilhos de empresas que continuam agindo como no INSERT do app:
--   empresas_preenche_slug (036), empresas_protege_plano (045: starter/ativa),
--   empresas_copia_plano_modelo (049: Plano Prático padrão).
-- Gatilho de usuarios que continua agindo: usuarios_marca_convite_aceito (061).
-- ════════════════════════════════════════════════════════════════

-- ───────── 1. usuario_contato ─────────
create table if not exists usuario_contato (
  usuario_id uuid primary key references usuarios(id) on delete cascade,
  whatsapp text,
  aceitou_termos_em timestamptz,
  termos_versao text,
  criado_em timestamptz not null default now()
);

alter table usuario_contato drop constraint if exists usuario_contato_whatsapp_formato;
alter table usuario_contato add constraint usuario_contato_whatsapp_formato
  check (whatsapp is null or whatsapp ~ '^\+[0-9]{10,15}$');
alter table usuario_contato drop constraint if exists usuario_contato_termos_versao_tamanho;
alter table usuario_contato add constraint usuario_contato_termos_versao_tamanho
  check (termos_versao is null or char_length(termos_versao) between 1 and 40);

alter table usuario_contato enable row level security;

drop policy if exists "contato: a própria pessoa lê" on usuario_contato;
create policy "contato: a própria pessoa lê" on usuario_contato
  for select to authenticated
  using (usuario_id = (select a.id from usuarios_ator() a));

drop policy if exists "contato: prolu_admin lê" on usuario_contato;
create policy "contato: prolu_admin lê" on usuario_contato
  for select to authenticated
  using (coalesce(auth_is_prolu_admin(), false));

drop policy if exists "contato: a própria pessoa atualiza" on usuario_contato;
create policy "contato: a própria pessoa atualiza" on usuario_contato
  for update to authenticated
  using (usuario_id = (select a.id from usuarios_ator() a))
  with check (usuario_id = (select a.id from usuarios_ator() a));

-- Sem INSERT/DELETE pela API. UPDATE só da coluna whatsapp: o aceite dos
-- termos é registro do cadastro e não é reescrito pela própria pessoa.
revoke all on usuario_contato from public, anon, authenticated;
grant select on usuario_contato to authenticated;
grant update (whatsapp) on usuario_contato to authenticated;

-- ───────── 2. WhatsApp → E.164 (mesma regra do app) ─────────
-- Espelho de src/utils/telefone.js (telefoneParaSalvar) + a validação de
-- Configurações (Brasil: +55 e 10 ou 11 dígitos; outro país: 11 a 15).
-- Inválido ou vazio → null (nunca dá erro).
create or replace function cadastro_whatsapp_e164(p_texto text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  s text := btrim(coalesce(p_texto, ''));
  d text;
  v text;
begin
  if s = '' then return null; end if;
  d := regexp_replace(s, '\D', '', 'g');
  if left(s, 1) = '+' then
    v := '+' || d;
  elsif char_length(d) in (10, 11) then
    v := '+55' || d;
  elsif char_length(d) in (12, 13) and left(d, 2) = '55' then
    v := '+' || d;
  else
    return null;
  end if;
  if v ~ '^\+55[0-9]{10,11}$' or (v ~ '^\+[0-9]{11,15}$' and v !~ '^\+55') then
    return v;
  end if;
  return null;
end $$;

revoke all on function cadastro_whatsapp_e164(text) from public, anon, authenticated;

-- ───────── 3. completar_cadastro ─────────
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

notify pgrst, 'reload schema';
