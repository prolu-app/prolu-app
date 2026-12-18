-- ════════════════════════════════════════════════════════════════
-- migration_077 — Ativação dos 3 bônus do cadastro
--
-- No cadastro o escritório ganha 3 bônus. Agora cada um é ATIVADO com um
-- clique pelo master do escritório:
--   pagina_formulario  Minha Página e Formulários
--   crm_precificacao   CRM, Precificação e Valor-hora
--   treinamentos       Base de Conhecimento (cursos e aulas)
--
-- É uma camada de UX: o servidor NÃO bloqueia leitura nem gravação por causa
-- disso. Regra de plano, papéis e páginas públicas continuam como estão.
--
-- O que esta migration cria/altera:
--   empresa_bonus            — uma linha por bônus ativado (data, quem, origem)
--   empresa_bonus_ativos()   — lista de chaves ativas (uso interno)
--   ativar_bonus(text)       — só o master do próprio escritório
--   ativar_todos_bonus(uuid) — só o prolu_admin (origem 'admin')
--   conta_atual()            — + coluna bonus_ativos text[] (o resto igual à 075)
--
-- Backfill: os escritórios que JÁ EXISTEM ganham os 3 bônus com origem
-- 'backfill' (não contam como ativação nas métricas). Roda só quando a
-- tabela é criada: rodar a 077 de novo NÃO ativa nada para escritório novo
-- que tenha se cadastrado entre uma execução e outra.
--
-- Escritório novo pelo cadastro (completar_cadastro): nasce sem bônus.
-- Nada de gatilho em empresas; completar_cadastro não é tocada.
--
-- Não toca no Prolu 30 (075 e 076): tabelas, policies, funções e dados
-- ficam iguais. conta_atual() muda só para acrescentar a coluna nova.
-- Idempotente: pode rodar duas vezes.
-- ════════════════════════════════════════════════════════════════

begin;

-- ───────── 1. Tabela + backfill (só na criação) ─────────
do $criar$
begin
  if to_regclass('public.empresa_bonus') is null then
    create table empresa_bonus (
      empresa_id uuid not null references empresas(id) on delete cascade,
      bonus text not null check (bonus in ('pagina_formulario', 'crm_precificacao', 'treinamentos')),
      ativado_em timestamptz not null default now(),
      ativado_por uuid references usuarios(id) on delete set null,
      origem text not null default 'usuario' check (origem in ('usuario', 'backfill', 'admin')),
      primary key (empresa_id, bonus)
    );

    insert into empresa_bonus (empresa_id, bonus, origem)
    select e.id, b.bonus, 'backfill'
      from empresas e
     cross join (values ('pagina_formulario'), ('crm_precificacao'), ('treinamentos')) as b(bonus)
    on conflict (empresa_id, bonus) do nothing;

    raise notice 'empresa_bonus criada; backfill de % escritório(s).', (select count(*) from empresas);
  else
    raise notice 'empresa_bonus já existia; backfill não roda de novo.';
  end if;
end $criar$;

-- ───────── 2. RLS: leitura do próprio escritório e do prolu_admin ─────────
alter table empresa_bonus enable row level security;

drop policy if exists "bonus: escritorio e prolu_admin leem" on empresa_bonus;
create policy "bonus: escritorio e prolu_admin leem" on empresa_bonus
  for select to authenticated
  using (empresa_id = auth_empresa_id() or coalesce(auth_is_prolu_admin(), false));

-- gravação só pelas RPCs (security definer)
revoke all on empresa_bonus from anon;
revoke insert, update, delete, truncate on empresa_bonus from authenticated;
grant select on empresa_bonus to authenticated;

-- ───────── 3. Lista de chaves ativas (ordem fixa) ─────────
create or replace function empresa_bonus_ativos(p_empresa_id uuid) returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(b.bonus order by array_position(
           array['pagina_formulario', 'crm_precificacao', 'treinamentos'], b.bonus)), '{}'::text[])
    from empresa_bonus b
   where b.empresa_id = p_empresa_id
$$;
-- uso interno (conta_atual e as RPCs): ninguém consulta escritório alheio por ela
revoke all on function empresa_bonus_ativos(uuid) from public, anon, authenticated;

-- ───────── 4. ativar_bonus: só o master do próprio escritório ─────────
create or replace function ativar_bonus(p_bonus text) returns text[]
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_usuario record;
  v_empresa uuid;
begin
  select u.id, u.role into v_usuario from usuarios u where u.auth_id = auth.uid();
  -- auth_empresa_id() é nula para conta suspensa (045)
  v_empresa := auth_empresa_id();
  if v_usuario.id is null or v_usuario.role <> 'master' or v_empresa is null then
    raise exception 'Só o responsável pelo escritório pode ativar os bônus.' using errcode = '42501';
  end if;
  if p_bonus is null or p_bonus not in ('pagina_formulario', 'crm_precificacao', 'treinamentos') then
    raise exception 'Bônus desconhecido.' using errcode = '22023';
  end if;

  -- já ativo: não mexe (a data da primeira ativação fica)
  insert into empresa_bonus (empresa_id, bonus, ativado_por, origem)
  values (v_empresa, p_bonus, v_usuario.id, 'usuario')
  on conflict (empresa_id, bonus) do nothing;

  return empresa_bonus_ativos(v_empresa);
end $$;
revoke all on function ativar_bonus(text) from public, anon;
grant execute on function ativar_bonus(text) to authenticated;

-- ───────── 5. ativar_todos_bonus: só o prolu_admin ─────────
create or replace function ativar_todos_bonus(p_empresa_id uuid) returns text[]
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_admin uuid;
begin
  if not coalesce(auth_is_prolu_admin(), false) then
    raise exception 'Apenas a Prolu pode ativar todos os bônus de um escritório.' using errcode = '42501';
  end if;
  if p_empresa_id is null or not exists (select 1 from empresas where id = p_empresa_id) then
    raise exception 'Escritório não encontrado.' using errcode = '22023';
  end if;
  select u.id into v_admin from usuarios u where u.auth_id = auth.uid();

  -- só os que faltam; os já ativos ficam com a data e a origem que têm
  insert into empresa_bonus (empresa_id, bonus, ativado_por, origem)
  select p_empresa_id, b.bonus, v_admin, 'admin'
    from (values ('pagina_formulario'), ('crm_precificacao'), ('treinamentos')) as b(bonus)
  on conflict (empresa_id, bonus) do nothing;

  return empresa_bonus_ativos(p_empresa_id);
end $$;
revoke all on function ativar_todos_bonus(uuid) from public, anon;
grant execute on function ativar_todos_bonus(uuid) to authenticated;

-- ───────── 6. conta_atual(): + bonus_ativos ─────────
-- Mudar as colunas de retorno exige drop + create (o Postgres não aceita
-- "create or replace" com outro retorno). Dentro desta transação, então não
-- há instante sem a função. O resto é idêntico à 075.
drop function if exists conta_atual();
create function conta_atual()
returns table (empresa_id uuid, nome text, plano text, status_conta text, prolu30_ativo boolean, bonus_ativos text[])
language sql
stable
security definer
set search_path = public
as $$
  select e.id, e.nome, e.plano, e.status_conta, empresa_tem_prolu30(e.id), empresa_bonus_ativos(e.id)
    from usuarios u
    join empresas e on e.id = u.empresa_id
   where u.auth_id = auth.uid()
$$;
revoke all on function conta_atual() from public, anon;
grant execute on function conta_atual() to authenticated;

notify pgrst, 'reload schema';

commit;
