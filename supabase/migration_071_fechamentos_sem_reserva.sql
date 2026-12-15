-- ════════════════════════════════════════════════════════════════
-- MIGRATION 071 — Fechamentos: só o "Valor de fechamento" (sem reserva)
-- Rodar no SQL Editor do Supabase DEPOIS da 069 (ela confere). Idempotente.
-- Sem dependência de ordem com a limpeza dos indicadores nem com a 070.
-- Publicar o front NO MESMO DIA (ele lê as colunas novas de
-- fn_fechamentos_periodo e trata valor nulo).
-- Testes: diagnosticos/testar_migration_071.sql.
-- Desfazer: diagnosticos/desfazer_migration_071.sql (volta à regra da 069).
--
-- REGRA ÚNICA (espelho em JS: src/utils/fechamento.js — valorEfetivoFechamento,
-- totaisFechamentos, ticketMedio; usada por fechamentosLocais e ProjetoDetalhe):
--   valor de um fechado = "Valor de fechamento" (slug valor_fechamento).
--   A proposta NUNCA serve de reserva.
--   • vazio  → valor NULL: conta como fechamento (qtd_fechados), fica fora
--              da soma (valor_fechado) e do ticket; conta em qtd_sem_valor.
--   • R$ 0   → valor 0 (permuta): conta como fechamento, soma 0, fica fora
--              do ticket.
--   • ticket médio = valor_fechado ÷ qtd_com_valor (fechados com valor > 0);
--              nenhum → sem ticket (o app mostra "—").
--
-- 1. _fechamentos_base: coluna valor = valor de fechamento (nulo se vazio).
--    Mesma assinatura e retorno → create or replace (grants mantidos).
--    fn_fechamentos não muda (devolve f.* da base, com a mesma trava).
-- 2. fn_fechamentos_periodo: + qtd_com_valor e qtd_sem_valor. O retorno muda
--    → drop e create (mesmas permissões da 069).
-- 3. projeto_criar_da_precificacao: projeto_financeiro.valor_fechado recebe
--    só o valor de fechamento (sem reserva). Resto da função idêntico à 069.
--
-- Com os dados de 15/12/2026 nada muda: nenhum fechado sem valor de
-- fechamento e nenhum com valor diferente da proposta (Melina: 23 fechados,
-- R$ 319.580,00; Prolu 2026: R$ 54.200,00).
-- ════════════════════════════════════════════════════════════════

do $$
begin
  if to_regprocedure('public.crm_numeric_ou_nulo(jsonb)') is null then
    raise exception 'Rode a migration_069_valor_fechamento.sql antes desta.';
  end if;
end $$;

-- ───────── 1. Base: valor = valor de fechamento, sem reserva ─────────
create or replace function public._fechamentos_base(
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
         -- valor do fechamento; vazio → NULL (sem reserva na proposta; 0 é 0)
         crm_numeric_ou_nulo(l.valores -> k.vf_id),
         crm_numeric_ou_nulo(l.valores -> k.valor_id),
         crm_numeric_ou_nulo(l.valores -> k.vf_id)
  from crm_linhas l
  join cols k on k.empresa_id = l.empresa_id
  cross join periodo p
  where (p_empresa_id is null or l.empresa_id = p_empresa_id)
    and l.valores ->> k.status_id = 'Fechado'
    and crm_try_date(l.valores -> k.data_fech_id) between p.ini and p.fim
$$;
revoke all on function public._fechamentos_base(uuid, date, date) from public, anon, authenticated;

-- ───────── 2. Agregado por escritório ─────────
drop function if exists public.fn_fechamentos_periodo(uuid, date, date);
create function public.fn_fechamentos_periodo(
  p_empresa_id  uuid default null,
  p_data_inicio date default null,
  p_data_fim    date default null
) returns table (empresa_id uuid, qtd_fechados bigint, valor_fechado numeric,
                 qtd_com_valor bigint, qtd_sem_valor bigint)
language sql
stable
security definer
set search_path to 'public'
as $$
  select f.empresa_id,
         count(*),
         coalesce(sum(f.valor), 0),                    -- vazio (null) fica fora da soma
         count(*) filter (where f.valor > 0),          -- base do ticket médio
         count(*) filter (where f.valor is null)       -- "N fechados sem valor de fechamento"
    from fn_fechamentos(p_empresa_id, p_data_inicio, p_data_fim) f
   group by f.empresa_id
$$;
revoke all on function public.fn_fechamentos_periodo(uuid, date, date) from public, anon;
grant execute on function public.fn_fechamentos_periodo(uuid, date, date) to authenticated, service_role;

-- ───────── 3. Criar projeto: só o valor de fechamento ─────────
-- (cópia da função da 069; só muda o trecho "financeiro (071)")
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

  -- financeiro (071): SÓ o valor de FECHAMENTO do negócio, sem reserva na
  -- proposta (regra única dos fechamentos). Vazio fica vazio; 0 é 0; fora
  -- da faixa da tabela também fica vazio.
  v_valor := crm_numeric_ou_nulo(v_linha.valores -> (v_cols->>'valor_fechamento'));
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
