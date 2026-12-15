-- ════════════════════════════════════════════════════════════════
-- MIGRATION 069 — CRM: "Valor da proposta" × "Valor de fechamento"
-- Rodar no SQL Editor do Supabase DEPOIS da 068 (ela confere e para se a
-- 068 não tiver sido rodada). Idempotente. Publicar o front NO MESMO DIA.
-- Testes: diagnosticos/testar_migration_069.sql.
-- Desfazer: diagnosticos/desfazer_migration_069.sql (faz backup antes).
--
-- O CRM guarda os campos em crm_linhas.valores (jsonb { coluna_id: valor }),
-- com colunas próprias de cada escritório (crm_colunas, marcadas por slug).
-- "Valor da proposta" continua sendo a coluna de slug 'valor' (o nome na
-- tela já é esse). O valor de fechamento é uma COLUNA FIXA NOVA do CRM:
--   slug 'valor_fechamento', tipo money, logo depois de "Valor da proposta".
-- Vazio (nulo) é diferente de 0: R$ 0 é um fechamento de valor zero.
--
-- 1. Cria a coluna nos escritórios que já têm CRM. Escritórios que abrirem o
--    CRM depois recebem a coluna do próprio app (FIXED_COLS_DEF em CRM.jsx,
--    o mesmo caminho de todas as colunas fixas; o índice único da 047 impede
--    duplicata).
-- 2. Backfill: negócios "Fechado" sem valor de fechamento recebem o valor da
--    proposta. Os demais ficam vazios.
-- 3. Gatilho: ao sair de "Fechado", limpa valor de fechamento e data de
--    fechamento (vale para qualquer caminho: tabela, gaveta, mobile, massa).
-- 4. Ação em massa (024): ao passar para "Fechado", o valor de fechamento
--    vazio recebe o da proposta; negócio sem proposta NÃO é fechado em massa
--    (o app já tira esses da lista e avisa quais).
-- 5. Fechamentos (020/062): somam o valor de fechamento; se ele estiver
--    VAZIO (nunca quando for 0), usam a proposta como reserva. fn_fechamentos
--    passa a devolver também valor_proposta e valor_fechamento (o real, sem
--    reserva) para o desconto médio, que conta só negócios com os dois.
--    Mesmas permissões: DEFINER, só master do escritório e prolu_admin
--    recebem linhas; gestor e comum recebem vazio; _fechamentos_base só para
--    postgres/service_role.
-- 6. Criar projeto (064/068): projeto_financeiro.valor_fechado recebe o
--    valor de fechamento (reserva: proposta). Data de fechamento como antes.
-- RLS do CRM (062) não muda: gestor e comum não leem crm_linhas.
-- ════════════════════════════════════════════════════════════════

do $$
begin
  if to_regprocedure('public.projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb)') is null then
    raise exception 'Rode a migration_068_prazos_etapas.sql antes desta (a 069 parte dela).';
  end if;
end $$;

-- ───────── leitura de número que diferencia vazio de 0 ─────────
-- (crm_try_numeric da 020 devolve 0 para vazio; aqui vazio/inválido = null)
create or replace function crm_numeric_ou_nulo(v jsonb) returns numeric
language plpgsql immutable as $$
begin
  if v is null or jsonb_typeof(v) not in ('number', 'string') or btrim(v #>> '{}') = '' then
    return null;
  end if;
  return (v #>> '{}')::numeric;
exception when others then
  return null;
end $$;

-- ───────── 1. Coluna fixa "Valor de fechamento" ─────────
do $$
declare
  e record;
  v_valor_ordem int;
  v_criadas int := 0;
begin
  for e in select distinct empresa_id from crm_colunas where empresa_id is not null loop
    if exists (select 1 from crm_colunas where empresa_id = e.empresa_id
                and jsonb_typeof(opcoes) = 'object' and opcoes->>'slug' = 'valor_fechamento') then
      continue;
    end if;
    select ordem into v_valor_ordem from crm_colunas
     where empresa_id = e.empresa_id and jsonb_typeof(opcoes) = 'object' and opcoes->>'slug' = 'valor'
     limit 1;
    if v_valor_ordem is null then
      select coalesce(max(ordem), 0) into v_valor_ordem from crm_colunas where empresa_id = e.empresa_id;
    else
      update crm_colunas set ordem = ordem + 1 where empresa_id = e.empresa_id and ordem > v_valor_ordem;
    end if;
    insert into crm_colunas (empresa_id, nome, tipo, fixo, ordem, opcoes)
    values (e.empresa_id, 'Valor de fechamento', 'money', true, v_valor_ordem + 1,
            '{"fixed": true, "slug": "valor_fechamento", "editableOptions": false, "items": []}'::jsonb);
    v_criadas := v_criadas + 1;
  end loop;
  raise notice 'Coluna "Valor de fechamento" criada em % escritórios', v_criadas;
end $$;

-- ───────── 2. Backfill: fechados recebem o valor da proposta ─────────
with cols as (
  select c.empresa_id,
         max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as status_id,
         max(case when c.opcoes->>'slug' = 'valor'            then c.id::text end) as valor_id,
         max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as vf_id
    from crm_colunas c
   where jsonb_typeof(c.opcoes) = 'object'
   group by c.empresa_id
)
update crm_linhas l
   set valores = l.valores || jsonb_build_object(k.vf_id, crm_numeric_ou_nulo(l.valores -> k.valor_id))
  from cols k
 where k.empresa_id = l.empresa_id
   and k.vf_id is not null and k.valor_id is not null and k.status_id is not null
   and l.valores ->> k.status_id = 'Fechado'
   and crm_numeric_ou_nulo(l.valores -> k.vf_id) is null
   and crm_numeric_ou_nulo(l.valores -> k.valor_id) is not null;

-- ───────── 3. Gatilho: saiu de "Fechado" → limpa fechamento ─────────
create or replace function crm_linhas_limpa_fechamento()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  k record;
begin
  select max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as status_id,
         max(case when c.opcoes->>'slug' = 'data_fechamento'  then c.id::text end) as data_fech_id,
         max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as vf_id
    into k
    from crm_colunas c
   where c.empresa_id = new.empresa_id and jsonb_typeof(c.opcoes) = 'object';

  if k.status_id is not null
     and old.valores ->> k.status_id = 'Fechado'
     and (new.valores ->> k.status_id) is distinct from 'Fechado' then
    if k.vf_id is not null then
      new.valores := new.valores || jsonb_build_object(k.vf_id, null);
    end if;
    if k.data_fech_id is not null then
      new.valores := new.valores || jsonb_build_object(k.data_fech_id, null);
    end if;
  end if;
  return new;
end $$;

revoke all on function crm_linhas_limpa_fechamento() from public, anon, authenticated;

drop trigger if exists crm_linhas_limpa_fechamento on crm_linhas;
create trigger crm_linhas_limpa_fechamento
  before update of valores on crm_linhas
  for each row execute function crm_linhas_limpa_fechamento();

-- ───────── 4. Ação em massa (024) ─────────
-- SECURITY INVOKER como antes (a RLS do usuário vale). Ao passar para
-- "Fechado": data vazia → p_hoje; valor de fechamento vazio → proposta.
-- Negócio que ainda não está fechado e não tem proposta fica de fora.
-- A limpeza ao sair de "Fechado" é feita pelo gatilho acima.
create or replace function crm_linhas_atualizar_em_massa(
  p_ids   uuid[],
  p_patch jsonb,
  p_hoje  date default null
) returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  n integer;
begin
  update crm_linhas l
  set valores = l.valores || p_patch || coalesce((
        select case
          when k.status_id is null or not (p_patch ? k.status_id)
               or p_patch->>k.status_id is distinct from 'Fechado' then '{}'::jsonb
          else
            case when k.data_fech_id is not null and coalesce(l.valores->>k.data_fech_id, '') = ''
                 then jsonb_build_object(k.data_fech_id, coalesce(p_hoje, current_date)::text)
                 else '{}'::jsonb end
            ||
            case when k.vf_id is not null and crm_numeric_ou_nulo(l.valores -> k.vf_id) is null
                      and crm_numeric_ou_nulo(l.valores -> k.valor_id) is not null
                 then jsonb_build_object(k.vf_id, crm_numeric_ou_nulo(l.valores -> k.valor_id))
                 else '{}'::jsonb end
        end
        from (
          select max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as status_id,
                 max(case when c.opcoes->>'slug' = 'data_fechamento'  then c.id::text end) as data_fech_id,
                 max(case when c.opcoes->>'slug' = 'valor'            then c.id::text end) as valor_id,
                 max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as vf_id
          from crm_colunas c
          where c.empresa_id = l.empresa_id and jsonb_typeof(c.opcoes) = 'object'
        ) k
      ), '{}'::jsonb),
      updated_at = now()
  where l.id = any(p_ids)
    -- fechar em massa sem proposta: fica de fora (já fechado passa)
    and not exists (
      select 1
        from (
          select max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as status_id,
                 max(case when c.opcoes->>'slug' = 'valor'            then c.id::text end) as valor_id,
                 max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as vf_id
          from crm_colunas c
          where c.empresa_id = l.empresa_id and jsonb_typeof(c.opcoes) = 'object'
        ) k
       where k.status_id is not null and k.vf_id is not null
         and p_patch->>k.status_id = 'Fechado'
         and l.valores->>k.status_id is distinct from 'Fechado'
         and crm_numeric_ou_nulo(l.valores -> k.vf_id) is null
         and crm_numeric_ou_nulo(l.valores -> k.valor_id) is null
    );

  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function crm_linhas_atualizar_em_massa(uuid[], jsonb, date) from public, anon;
grant execute on function crm_linhas_atualizar_em_massa(uuid[], jsonb, date) to authenticated;

-- ───────── 5. Fechamentos: valor de fechamento (reserva: proposta) ─────────
-- O retorno muda (2 colunas a mais): precisa apagar e recriar.
drop function if exists public.fn_fechamentos_periodo(uuid, date, date);
drop function if exists public.fn_fechamentos(uuid, date, date);
drop function if exists public._fechamentos_base(uuid, date, date);

create function public._fechamentos_base(
  p_empresa_id  uuid,
  p_data_inicio date,
  p_data_fim    date
) returns table (linha_id uuid, empresa_id uuid, data_fechamento date, valor numeric,
                 valor_proposta numeric, valor_fechamento numeric)
language sql
stable
set search_path = public
as $$
  with periodo as (
    select coalesce(p_data_inicio, date_trunc('year', now() at time zone 'America/Sao_Paulo')::date) as ini,
           coalesce(p_data_fim,    (now() at time zone 'America/Sao_Paulo')::date)                  as fim
  ),
  cols as (
    select c.empresa_id,
           max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as status_id,
           max(case when c.opcoes->>'slug' = 'data_fechamento'  then c.id::text end) as data_fech_id,
           max(case when c.opcoes->>'slug' = 'valor'            then c.id::text end) as valor_id,
           max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as vf_id
    from crm_colunas c
    where jsonb_typeof(c.opcoes) = 'object'
    group by c.empresa_id
  )
  select l.id,
         l.empresa_id,
         crm_try_date(l.valores -> k.data_fech_id),
         -- valor do fechamento; vazio → proposta; os dois vazios → 0 (como antes)
         coalesce(crm_numeric_ou_nulo(l.valores -> k.vf_id), crm_numeric_ou_nulo(l.valores -> k.valor_id), 0),
         crm_numeric_ou_nulo(l.valores -> k.valor_id),
         crm_numeric_ou_nulo(l.valores -> k.vf_id)
  from crm_linhas l
  join cols k on k.empresa_id = l.empresa_id
  cross join periodo p
  where (p_empresa_id is null or l.empresa_id = p_empresa_id)
    and l.valores ->> k.status_id = 'Fechado'
    and crm_try_date(l.valores -> k.data_fech_id) between p.ini and p.fim
$$;

create function public.fn_fechamentos(
  p_empresa_id  uuid default null,
  p_data_inicio date default null,
  p_data_fim    date default null
) returns table (linha_id uuid, empresa_id uuid, data_fechamento date, valor numeric,
                 valor_proposta numeric, valor_fechamento numeric)
language sql
stable
security definer
set search_path to 'public'
as $$
  select f.*
    from _fechamentos_base(p_empresa_id, p_data_inicio, p_data_fim) f
   where coalesce(auth_is_prolu_admin(), false)
      or (f.empresa_id = auth_empresa_id() and coalesce(auth_is_empresa_master(), false))
$$;

create function public.fn_fechamentos_periodo(
  p_empresa_id  uuid default null,
  p_data_inicio date default null,
  p_data_fim    date default null
) returns table (empresa_id uuid, qtd_fechados bigint, valor_fechado numeric)
language sql
stable
security definer
set search_path to 'public'
as $$
  select f.empresa_id, count(*), coalesce(sum(f.valor), 0)
    from fn_fechamentos(p_empresa_id, p_data_inicio, p_data_fim) f
   group by f.empresa_id
$$;

revoke all on function public._fechamentos_base(uuid, date, date)       from public, anon, authenticated;
revoke all on function public.fn_fechamentos(uuid, date, date)          from public, anon;
revoke all on function public.fn_fechamentos_periodo(uuid, date, date)  from public, anon;
grant execute on function public.fn_fechamentos(uuid, date, date)         to authenticated, service_role;
grant execute on function public.fn_fechamentos_periodo(uuid, date, date) to authenticated, service_role;

-- ───────── 6. Criar projeto: valor de fechamento ─────────
-- (mesma função da 068; só muda de onde vem projeto_financeiro.valor_fechado)
create or replace function projeto_criar_da_precificacao(
  p_crm_linha_id    uuid,
  p_precificacao_id uuid default null,
  p_sem_etapas      boolean default false,
  p_nome            text default null,
  p_data_inicio     date default null,
  p_datas_etapas    jsonb default null
) returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_empresa uuid := auth_empresa_id();
  v_linha   crm_linhas%rowtype;
  v_cols    jsonb;
  v_prec    precificacoes%rowtype;
  v_projeto uuid;
  v_nome    text;
  v_cliente text;
  v_cidade  text;
  v_tags    text[];
  v_valor   numeric;
  v_datas   jsonb;
begin
  if v_empresa is null or not coalesce(auth_is_empresa_master(), false) then
    raise exception 'Só o master cria projeto a partir do CRM.' using errcode = '42501';
  end if;
  if not empresa_libera(v_empresa, 'gestao_projetos') then
    raise exception 'A Gestão de Projetos está disponível no plano Business.' using errcode = 'P0001';
  end if;

  -- datas das etapas: lista de objetos; só lidas se houver data de início
  if p_datas_etapas is not null and jsonb_typeof(p_datas_etapas) <> 'array' then
    raise exception 'Datas das etapas em formato inválido.' using errcode = 'P0001';
  end if;
  v_datas := case when p_data_inicio is null then '[]'::jsonb else coalesce(p_datas_etapas, '[]'::jsonb) end;
  if jsonb_array_length(v_datas) > 500 then
    raise exception 'Etapas demais.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_datas) d
     where jsonb_typeof(d) <> 'object'
        or coalesce(d->>'inicio', '') !~ '^\d{4}-\d{2}-\d{2}$'
        or coalesce(d->>'prazo', '') !~ '^\d{4}-\d{2}-\d{2}$'
        or coalesce(d->>'etapa_id', '') !~ '^[0-9a-fA-F-]{36}$'
  ) then
    raise exception 'Datas das etapas em formato inválido.' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_datas) d where (d->>'prazo')::date < (d->>'inicio')::date) then
    raise exception 'Etapa com prazo antes do início.' using errcode = 'P0001';
  end if;

  -- trava o negócio: duas chamadas ao mesmo tempo viram uma criação e uma leitura
  select * into v_linha from crm_linhas where id = p_crm_linha_id and empresa_id = v_empresa for update;
  if v_linha.id is null then
    raise exception 'Negócio não encontrado neste escritório.' using errcode = 'P0001';
  end if;

  select p.id into v_projeto from projetos p where p.crm_linha_id = v_linha.id;
  if v_projeto is not null then
    return v_projeto;
  end if;

  -- colunas fixas do CRM deste escritório: slug → id (mesmo mapa da 020)
  select coalesce(jsonb_object_agg(c.opcoes->>'slug', c.id::text), '{}'::jsonb) into v_cols
    from crm_colunas c
   where c.empresa_id = v_empresa
     and jsonb_typeof(c.opcoes) = 'object'
     and c.opcoes->>'slug' in ('cliente', 'cidade', 'segmento', 'tipo_projeto', 'valor', 'valor_fechamento', 'status', 'data_fechamento');

  if v_linha.valores ->> (v_cols->>'status') is distinct from 'Fechado' then
    raise exception 'O negócio precisa estar com status Fechado.' using errcode = 'P0001';
  end if;

  -- precificação
  if not coalesce(p_sem_etapas, false) then
    if p_precificacao_id is not null then
      select * into v_prec from precificacoes where id = p_precificacao_id and empresa_id = v_empresa;
      if v_prec.id is null then
        raise exception 'Precificação não encontrada neste escritório.' using errcode = 'P0001';
      end if;
    else
      select * into v_prec from precificacoes
       where crm_linha_id = v_linha.id and empresa_id = v_empresa
       order by created_at desc nulls last, id desc
       limit 1;
    end if;
  end if;

  -- dados copiados do negócio
  v_cliente := left(nullif(btrim(v_linha.valores ->> (v_cols->>'cliente')), ''), 200);
  v_cidade  := left(nullif(btrim(v_linha.valores ->> (v_cols->>'cidade')), ''), 120);
  v_nome    := left(coalesce(nullif(btrim(p_nome), ''), v_cliente, 'Projeto do CRM'), 200);

  -- tags: segmento + tipo de projeto + etiquetas da precificação, sem
  -- repetir, até 20 (limite da tabela)
  select coalesce(array_agg(t order by primeira), '{}') into v_tags
    from (select t, min(ord) as primeira
            from (select btrim(x) as t, ord
                    from unnest(array_cat(
                           array[v_linha.valores ->> (v_cols->>'segmento'), v_linha.valores ->> (v_cols->>'tipo_projeto')],
                           coalesce((select array_agg(e.nome order by e.nome) from precificacao_etiquetas e
                                      where v_prec.id is not null and e.precificacao_id = v_prec.id), '{}')
                         )) with ordinality as u(x, ord)) s
           where coalesce(t, '') <> ''
           group by t
           order by min(ord)
           limit 20) d;

  insert into projetos (empresa_id, nome, cliente_nome, cidade, tags, origem, crm_linha_id, precificacao_id, data_inicio)
  values (v_empresa, v_nome, v_cliente, v_cidade, v_tags, 'crm', v_linha.id, v_prec.id, p_data_inicio)
  returning id into v_projeto;

  -- financeiro (069): o valor de FECHAMENTO do negócio; vazio (nulo) → o da
  -- proposta (negócio fechado antes da 069 ou por fora do app). 0 é 0.
  -- Vazio nos dois fica vazio; fora da faixa da tabela também.
  v_valor := coalesce(crm_numeric_ou_nulo(v_linha.valores -> (v_cols->>'valor_fechamento')),
                      crm_numeric_ou_nulo(v_linha.valores -> (v_cols->>'valor')));
  insert into projeto_financeiro (projeto_id, valor_fechado, data_fechamento, valor_hora_ref, margem_pct, nf_pct, nf_ativo)
  values (
    v_projeto,
    case when v_valor >= 0 then round(v_valor, 2) end,
    crm_try_date(v_linha.valores -> (v_cols->>'data_fechamento')),
    case when v_prec.valor_hora >= 0 then round(v_prec.valor_hora, 2) end,
    case when v_prec.margem_pct between 0 and 1000 then round(v_prec.margem_pct, 2) end,
    case when v_prec.nf_pct between 0 and 100 then round(v_prec.nf_pct, 2) end,
    coalesce(v_prec.nf_ativo, false)
  );

  -- árvore (o gatilho de integridade calcula nível e escritório)
  if v_prec.id is not null then
    -- etapas: com as datas calculadas no app, quando vierem (só as desta precificação)
    insert into projeto_itens (projeto_id, nome, ordem, origem_item_id, data_inicio, prazo)
    select v_projeto,
           left(coalesce(nullif(btrim(e.nome), ''), 'Etapa sem nome'), 300),
           row_number() over (order by coalesce(e.ordem, 0), e.id) - 1,
           e.id,
           (d.dado->>'inicio')::date,
           (d.dado->>'prazo')::date
      from precificacao_etapas e
      left join lateral (
        select x as dado from jsonb_array_elements(v_datas) x
         where x->>'etapa_id' = e.id::text
         limit 1
      ) d on true
     where e.precificacao_id = v_prec.id;

    -- tarefas e subtarefas: como na 064 (sem datas)
    insert into projeto_itens (projeto_id, parent_id, nome, ordem, horas_estimadas, origem_item_id)
    select v_projeto, pe.id,
           left(coalesce(nullif(btrim(t.nome), ''), 'Tarefa sem nome'), 300),
           row_number() over (partition by t.etapa_id order by coalesce(t.ordem, 0), t.id) - 1,
           t.horas_estimadas_soltas,
           t.id
      from precificacao_tarefas t
      join projeto_itens pe on pe.projeto_id = v_projeto and pe.nivel = 1 and pe.origem_item_id = t.etapa_id;

    insert into projeto_itens (projeto_id, parent_id, nome, ordem, horas_estimadas, origem_item_id)
    select v_projeto, pt.id,
           left(coalesce(nullif(btrim(s.nome), ''), 'Subtarefa sem nome'), 300),
           row_number() over (partition by s.tarefa_id order by coalesce(s.ordem, 0), s.id) - 1,
           s.horas_estimadas,
           s.id
      from precificacao_subtarefas s
      join projeto_itens pt on pt.projeto_id = v_projeto and pt.nivel = 2 and pt.origem_item_id = s.tarefa_id;
  end if;

  return v_projeto;
end $$;
revoke all on function projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb) from public, anon;
grant execute on function projeto_criar_da_precificacao(uuid, uuid, boolean, text, date, jsonb) to authenticated;

notify pgrst, 'reload schema';
