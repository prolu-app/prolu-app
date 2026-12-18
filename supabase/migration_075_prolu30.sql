-- ════════════════════════════════════════════════════════════════
-- MIGRATION 075 — Prolu 30 (substitui o Plano Prático na tela)
-- Rodar no SQL Editor do Supabase ANTES de publicar o front novo.
-- Idempotente (pode rodar duas vezes). Roda numa transação só.
-- Testes: diagnosticos/testar_migration_075.sql
-- Desfazer: diagnosticos/desfazer_migration_075.sql
--
-- Prolu 30 NÃO é plano: é uma ativação por escritório, feita só pelo
-- prolu_admin (ativar_prolu30 / desativar_prolu30), em qualquer plano.
--
--   empresa_prolu30            — uma linha por escritório ativado. Desativar
--                                só marca ativo = false: nada é apagado.
--   empresa_tem_prolu30()      — true com linha ativo = true
--   prolu30_tags/prolu30_acoes — lista de ações do escritório: cópia
--                                estrutural de plano_tags/plano_acoes
--   prolu30_modelo_*           — tarefas-modelo do Prolu 30 (admin): cópia
--                                da estrutura de plano_modelo_* (049)
--   copiar_prolu30_modelo()    — MESMA regra de copiar_plano_modelo (049 +
--                                051), disparada na ATIVAÇÃO em vez da
--                                criação do escritório: copia uma única vez
--                                por escritório (marca acoes_copiadas_em),
--                                nunca se ele já tiver tag ou ação, e editar
--                                o modelo depois nunca muda o que ele recebeu.
--                                Diferença: com o modelo vazio não grava a
--                                marca (ativar de novo copia depois).
--   conta_atual()              — + coluna prolu30_ativo (o resto igual à 045)
--
-- O Plano Prático NÃO é tocado: plano_tags, plano_acoes, plano_modelo_*,
-- policies, funções, o gatilho de cópia na criação do escritório e os dados
-- continuam exatamente como estão. Nada é copiado do Plano Prático para cá.
-- ════════════════════════════════════════════════════════════════

begin;

-- ───────── 1. Ativação por escritório ─────────
create table if not exists empresa_prolu30 (
  empresa_id uuid primary key references empresas(id) on delete cascade,
  ativado_em timestamptz not null default now(),
  ativado_por uuid references usuarios(id) on delete set null,
  turma text,
  observacao text,
  ativo boolean not null default true,
  -- marca da cópia das tarefas-modelo (mesmo papel de
  -- empresas.plano_pratico_inicializado_em na 051): preenchida uma vez só
  acoes_copiadas_em timestamptz
);

alter table empresa_prolu30 enable row level security;
-- leitura: só o prolu_admin (o escritório lê o próprio estado por conta_atual)
drop policy if exists "prolu_admin le ativacoes" on empresa_prolu30;
create policy "prolu_admin le ativacoes" on empresa_prolu30
  for select using (auth_is_prolu_admin());
-- gravação: só pelas RPCs (security definer)
revoke insert, update, delete, truncate on empresa_prolu30 from anon, authenticated;
revoke all on empresa_prolu30 from anon;

create or replace function empresa_tem_prolu30(p_empresa_id uuid) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from empresa_prolu30 where empresa_id = p_empresa_id and ativo)
$$;
revoke all on function empresa_tem_prolu30(uuid) from public, anon;
grant execute on function empresa_tem_prolu30(uuid) to authenticated, service_role;

-- ───────── 2. Lista de ações do escritório (cópia de plano_tags/plano_acoes) ─────────
create table if not exists prolu30_tags (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid references empresas(id) on delete cascade,
  nome text not null,
  cor text not null default '#CBE921',
  created_at timestamptz default now()
);

create table if not exists prolu30_acoes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid references empresas(id) on delete cascade,
  tag_id uuid references prolu30_tags(id) on delete set null,
  texto text not null default '',
  status text not null default 'pend' check (status in ('pend', 'prog', 'done')),
  responsavel_id uuid references usuarios(id),
  ordem int default 0,
  prazo date,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- tag única por escritório (igual a plano_tags_nome_unico, 051)
create unique index if not exists prolu30_tags_nome_unico on prolu30_tags (empresa_id, lower(trim(nome)));
create index if not exists prolu30_tags_empresa on prolu30_tags (empresa_id);
create index if not exists prolu30_acoes_empresa on prolu30_acoes (empresa_id);

alter table prolu30_tags enable row level security;
alter table prolu30_acoes enable row level security;
revoke all on prolu30_tags, prolu30_acoes from anon;

do $$
declare
  t text;
begin
  foreach t in array array['prolu30_tags', 'prolu30_acoes'] loop
    -- permissivas: o próprio escritório (gestor ou superior); prolu_admin lê
    execute format('drop policy if exists "prolu30: le escritorio ou prolu_admin" on %I', t);
    execute format($p$create policy "prolu30: le escritorio ou prolu_admin" on %I for select
      using ((empresa_id = auth_empresa_id() and auth_is_gestor_ou_superior()) or auth_is_prolu_admin())$p$, t);
    execute format('drop policy if exists "prolu30: escritorio insere" on %I', t);
    execute format($p$create policy "prolu30: escritorio insere" on %I for insert
      with check (empresa_id = auth_empresa_id() and auth_is_gestor_ou_superior())$p$, t);
    execute format('drop policy if exists "prolu30: escritorio altera" on %I', t);
    execute format($p$create policy "prolu30: escritorio altera" on %I for update
      using (empresa_id = auth_empresa_id() and auth_is_gestor_ou_superior())
      with check (empresa_id = auth_empresa_id() and auth_is_gestor_ou_superior())$p$, t);
    execute format('drop policy if exists "prolu30: escritorio apaga" on %I', t);
    execute format($p$create policy "prolu30: escritorio apaga" on %I for delete
      using (empresa_id = auth_empresa_id() and auth_is_gestor_ou_superior())$p$, t);

    -- RESTRICTIVE (somam-se às de cima com AND), no padrão da 021 e da 045
    execute format('drop policy if exists "ferramentas: so gestor ou superior" on %I', t);
    execute format($p$create policy "ferramentas: so gestor ou superior" on %I
      as restrictive for all to public
      using (auth_is_gestor_ou_superior()) with check (auth_is_gestor_ou_superior())$p$, t);
    execute format('drop policy if exists "prolu30 ativo le" on %I', t);
    execute format($p$create policy "prolu30 ativo le" on %I as restrictive for select
      using (auth_is_prolu_admin() or empresa_tem_prolu30(empresa_id))$p$, t);
    execute format('drop policy if exists "prolu30 libera insert" on %I', t);
    execute format($p$create policy "prolu30 libera insert" on %I as restrictive for insert
      with check (empresa_tem_prolu30(empresa_id))$p$, t);
    execute format('drop policy if exists "prolu30 libera update" on %I', t);
    execute format($p$create policy "prolu30 libera update" on %I as restrictive for update
      using (empresa_tem_prolu30(empresa_id)) with check (empresa_tem_prolu30(empresa_id))$p$, t);
    execute format('drop policy if exists "prolu30 libera delete" on %I', t);
    execute format($p$create policy "prolu30 libera delete" on %I as restrictive for delete
      using (empresa_tem_prolu30(empresa_id))$p$, t);
  end loop;
end $$;

-- ───────── 3. Tarefas-modelo do Prolu 30 (cópia da estrutura da 049) ─────────
create table if not exists prolu30_modelo_tags (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cor text not null default '#CBE921',
  ordem int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists prolu30_modelo_acoes (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid references prolu30_modelo_tags(id) on delete set null,
  texto text not null default '',
  status text not null default 'pend' check (status in ('pend', 'prog', 'done')),
  ordem int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists prolu30_modelo_meta (
  id int primary key default 1 check (id = 1),
  salvo_em timestamptz,
  salvo_por uuid references usuarios(id) on delete set null
);
insert into prolu30_modelo_meta (id) values (1) on conflict (id) do nothing;

alter table prolu30_modelo_tags enable row level security;
alter table prolu30_modelo_acoes enable row level security;
alter table prolu30_modelo_meta enable row level security;
revoke all on prolu30_modelo_tags, prolu30_modelo_acoes, prolu30_modelo_meta from anon;

drop policy if exists "prolu_admin gerencia modelo" on prolu30_modelo_tags;
create policy "prolu_admin gerencia modelo" on prolu30_modelo_tags
  for all using (auth_is_prolu_admin()) with check (auth_is_prolu_admin());
drop policy if exists "prolu_admin gerencia modelo" on prolu30_modelo_acoes;
create policy "prolu_admin gerencia modelo" on prolu30_modelo_acoes
  for all using (auth_is_prolu_admin()) with check (auth_is_prolu_admin());
drop policy if exists "prolu_admin le meta" on prolu30_modelo_meta;
create policy "prolu_admin le meta" on prolu30_modelo_meta
  for select using (auth_is_prolu_admin());

-- O modelo começa VAZIO: a Prolu cria as tarefas no Admin antes da primeira
-- ativação. Escritório ativado com o modelo vazio começa sem ações e sem a
-- marca de cópia: ativar de novo (ou reativar) copia o modelo daquele momento.

-- ───────── 4. Cópia do modelo para um escritório (regra da 049 + 051) ─────────
-- Só copia uma vez: marca acoes_copiadas_em na mesma transação, travando a
-- linha da ativação (uma segunda execução concorrente espera e encontra a
-- marca). Com qualquer tag ou ação já gravada, só garante a marca e sai.
create or replace function copiar_prolu30_modelo(p_empresa_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  v_mapa jsonb := '{}'::jsonb;
  v_nova uuid;
  v_base timestamptz := clock_timestamp();
  v_qtd int;
begin
  if p_empresa_id is null then return 0; end if;

  if exists (select 1 from prolu30_tags where empresa_id = p_empresa_id)
     or exists (select 1 from prolu30_acoes where empresa_id = p_empresa_id) then
    update empresa_prolu30 set acoes_copiadas_em = coalesce(acoes_copiadas_em, now())
     where empresa_id = p_empresa_id;
    return 0;
  end if;

  -- Modelo vazio: não copia nada e NÃO grava a marca, para que uma nova
  -- ativação (ou reativação) copie quando o modelo já tiver tarefas.
  if not exists (select 1 from prolu30_modelo_tags) and not exists (select 1 from prolu30_modelo_acoes) then
    return 0;
  end if;

  update empresa_prolu30 set acoes_copiadas_em = now()
   where empresa_id = p_empresa_id and acoes_copiadas_em is null;
  if not found then return 0; end if;

  for t in select id, nome, cor, ordem from prolu30_modelo_tags order by ordem, created_at, id loop
    insert into prolu30_tags (empresa_id, nome, cor, created_at)
    values (p_empresa_id, t.nome, t.cor, v_base + make_interval(secs => t.ordem / 1000.0))
    returning id into v_nova;
    v_mapa := v_mapa || jsonb_build_object(t.id::text, v_nova);
  end loop;

  insert into prolu30_acoes (empresa_id, tag_id, texto, status, ordem)
  select p_empresa_id, (v_mapa->>a.tag_id::text)::uuid, a.texto, a.status,
         row_number() over (order by a.ordem, a.created_at, a.id) - 1
    from prolu30_modelo_acoes a;
  get diagnostics v_qtd = row_count;
  return v_qtd;
end $$;
-- só a ativação e o SQL Editor chamam: nenhum papel da API executa
revoke all on function copiar_prolu30_modelo(uuid) from public, anon, authenticated;

-- ───────── 5. Ativar e desativar (só prolu_admin) ─────────
-- Ativar de novo um escritório ativo não muda nada (nem a data original).
-- Reativar um desativado volta a liberar os dados que ele já tinha.
-- Como no gatilho da 049, um erro na cópia vira aviso: a ativação vale e a
-- próxima chamada de ativar tenta copiar de novo (a marca é desfeita junto).
create or replace function ativar_prolu30(p_empresa_id uuid, p_turma text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_copiadas int := 0;
  v_linha empresa_prolu30;
begin
  if not coalesce(auth_is_prolu_admin(), false) then
    raise exception 'Apenas a Prolu pode ativar o Prolu 30.' using errcode = '42501';
  end if;
  if p_empresa_id is null or not exists (select 1 from empresas where id = p_empresa_id) then
    raise exception 'Escritório não encontrado.' using errcode = 'P0002';
  end if;
  select id into v_admin from usuarios where auth_id = auth.uid();

  insert into empresa_prolu30 (empresa_id, ativado_por, turma)
  values (p_empresa_id, v_admin, nullif(trim(p_turma), ''))
  on conflict (empresa_id) do update
     set ativo = true,
         turma = coalesce(nullif(trim(excluded.turma), ''), empresa_prolu30.turma);

  begin
    v_copiadas := copiar_prolu30_modelo(p_empresa_id);
  exception when others then
    raise warning 'copiar_prolu30_modelo(%) falhou: %', p_empresa_id, sqlerrm;
  end;

  select * into v_linha from empresa_prolu30 where empresa_id = p_empresa_id;
  return jsonb_build_object(
    'ativo', v_linha.ativo, 'ativado_em', v_linha.ativado_em, 'turma', v_linha.turma,
    'acoes_copiadas', v_copiadas, 'acoes_copiadas_em', v_linha.acoes_copiadas_em);
end $$;
revoke all on function ativar_prolu30(uuid, text) from public, anon;
grant execute on function ativar_prolu30(uuid, text) to authenticated;

create or replace function desativar_prolu30(p_empresa_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(auth_is_prolu_admin(), false) then
    raise exception 'Apenas a Prolu pode desativar o Prolu 30.' using errcode = '42501';
  end if;
  update empresa_prolu30 set ativo = false where empresa_id = p_empresa_id;
  return jsonb_build_object('ativo', false);
end $$;
revoke all on function desativar_prolu30(uuid) from public, anon;
grant execute on function desativar_prolu30(uuid) to authenticated;

-- ───────── 6. RPCs da tela "Tarefas do Prolu 30" no admin (cópia da 049) ─────────
create or replace function admin_prolu30_modelo()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not coalesce(auth_is_prolu_admin(), false) then
    raise exception 'Apenas a Prolu pode ver o modelo.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'tags', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'cor', cor) order by ordem, created_at, id)
                        from prolu30_modelo_tags), '[]'::jsonb),
    'acoes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'tag_id', tag_id, 'texto', texto, 'status', status) order by ordem, created_at, id)
                         from prolu30_modelo_acoes), '[]'::jsonb),
    'salvo_em', (select salvo_em from prolu30_modelo_meta where id = 1),
    'salvo_por', (select u.nome from prolu30_modelo_meta m join usuarios u on u.id = m.salvo_por where m.id = 1),
    -- escritórios com o Prolu 30 ativo
    'escritorios', (select count(*) from empresa_prolu30 where ativo)
  );
end $$;
revoke all on function admin_prolu30_modelo() from public, anon;
grant execute on function admin_prolu30_modelo() to authenticated;

create or replace function admin_salvar_prolu30_modelo(p_tags jsonb, p_acoes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  v_mapa jsonb := '{}'::jsonb;
  v_nova uuid;
begin
  if not coalesce(auth_is_prolu_admin(), false) then
    raise exception 'Apenas a Prolu pode alterar o modelo.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_tags, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_acoes, '[]'::jsonb)) <> 'array' then
    raise exception 'Dados inválidos.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_tags, '[]'::jsonb)) x where trim(coalesce(x->>'nome', '')) = '') then
    raise exception 'Toda tag precisa de nome.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_acoes, '[]'::jsonb)) x
              where coalesce(x->>'status', 'pend') not in ('pend', 'prog', 'done')) then
    raise exception 'Status de ação inválido.' using errcode = '22023';
  end if;

  delete from prolu30_modelo_acoes where true;
  delete from prolu30_modelo_tags where true;

  for t in select x, ord from jsonb_array_elements(coalesce(p_tags, '[]'::jsonb)) with ordinality as e(x, ord) loop
    insert into prolu30_modelo_tags (nome, cor, ordem)
    values (trim(t.x->>'nome'), coalesce(nullif(t.x->>'cor', ''), '#CBE921'), t.ord - 1)
    returning id into v_nova;
    v_mapa := v_mapa || jsonb_build_object(coalesce(t.x->>'chave', t.ord::text), v_nova);
  end loop;

  insert into prolu30_modelo_acoes (tag_id, texto, status, ordem)
  select (v_mapa->>(x->>'tag_chave'))::uuid, coalesce(x->>'texto', ''), coalesce(x->>'status', 'pend'), ord - 1
    from jsonb_array_elements(coalesce(p_acoes, '[]'::jsonb)) with ordinality as e(x, ord);

  update prolu30_modelo_meta
     set salvo_em = now(), salvo_por = (select id from usuarios where auth_id = auth.uid())
   where id = 1;
end $$;
revoke all on function admin_salvar_prolu30_modelo(jsonb, jsonb) from public, anon;
grant execute on function admin_salvar_prolu30_modelo(jsonb, jsonb) to authenticated;

-- ───────── 7. conta_atual(): + prolu30_ativo ─────────
-- Mudar as colunas de retorno exige drop + create (o Postgres não aceita
-- "create or replace" com outro retorno). Dentro desta transação, então não
-- há instante sem a função. O resto é idêntico à migration_045.
drop function if exists conta_atual();
create function conta_atual()
returns table (empresa_id uuid, nome text, plano text, status_conta text, prolu30_ativo boolean)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, e.nome, e.plano, e.status_conta, empresa_tem_prolu30(e.id)
    from usuarios u
    join empresas e on e.id = u.empresa_id
   where u.auth_id = auth.uid()
$$;
revoke all on function conta_atual() from public, anon;
grant execute on function conta_atual() to authenticated;

notify pgrst, 'reload schema';

commit;
