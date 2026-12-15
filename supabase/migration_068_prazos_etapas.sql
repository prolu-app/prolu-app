-- ════════════════════════════════════════════════════════════════
-- MIGRATION 068 — Prazos das etapas da precificação → datas das etapas do projeto
-- Rodar no SQL Editor do Supabase DEPOIS da 064 (e da 063–067). Idempotente.
-- Testes: diagnosticos/testar_migration_068.sql.
-- Desfazer: diagnosticos/desfazer_migration_068.sql.
-- ATENÇÃO: depois desta, NÃO rode de novo a 064 (ela recriaria a versão
-- antiga da função ao lado da nova). Se rodar por engano, rode esta de novo.
--
-- 1. precificacao_etapas ganha 3 colunas (todas opcionais na prática):
--      prazo_dias           int, 1…1000 (null = etapa sem prazo)
--      prazo_tipo           'uteis' | 'corridos' (padrão 'uteis')
--      prazo_apos_etapa_id  uuid (null = "Início do projeto"; senão o id de
--                           uma etapa ANTERIOR da mesma precificação)
--    Sem chave estrangeira de propósito: se a etapa de referência for
--    excluída, o id fica "órfão" e a tela mostra o aviso (nunca troca em
--    silêncio para "Início do projeto"). A duplicação de precificação
--    (src/utils/duplicar.js) remapeia o id para a etapa copiada.
--    PERMISSÕES: nada muda. As colunas seguem a RLS de precificacao_etapas
--    (migration_062): lê e grava só o master do escritório (prolu_admin lê).
--
-- 2. projeto_criar_da_precificacao ganha 2 parâmetros (com padrão null, então
--    chamadas antigas continuam valendo):
--      p_data_inicio   date  → projetos.data_inicio
--      p_datas_etapas  jsonb → [{ "etapa_id", "inicio", "prazo" }, …]
--    As datas são CALCULADAS no app, numa função só e testada
--    (src/utils/prazosEtapas.js: dias úteis = seg–sex menos feriados
--    nacionais, com a Sexta-feira Santa pela data da Páscoa). Aqui elas só
--    são gravadas, e SÓ nas etapas (nível 1) da precificação escolhida;
--    ids que não são etapas dela são ignorados. Tarefas e subtarefas não
--    recebem datas. Datas com início depois do prazo são recusadas.
--    Sem p_datas_etapas (ou sem data de início), o projeto nasce como hoje.
--    O resto da função é a 064 sem mudança (quem pode, plano, Fechado,
--    1 negócio = 1 projeto, cópia congelada). O gatilho da 066 (estimadas só
--    do master) e o de integridade da 063 continuam valendo.
-- ════════════════════════════════════════════════════════════════

-- ───────── 1. Colunas de prazo nas etapas da precificação ─────────
alter table precificacao_etapas add column if not exists prazo_dias int;
alter table precificacao_etapas add column if not exists prazo_tipo text not null default 'uteis';
alter table precificacao_etapas add column if not exists prazo_apos_etapa_id uuid;

alter table precificacao_etapas drop constraint if exists precificacao_etapas_prazo_dias_valido;
alter table precificacao_etapas add constraint precificacao_etapas_prazo_dias_valido
  check (prazo_dias is null or prazo_dias between 1 and 1000);

alter table precificacao_etapas drop constraint if exists precificacao_etapas_prazo_tipo_valido;
alter table precificacao_etapas add constraint precificacao_etapas_prazo_tipo_valido
  check (prazo_tipo in ('uteis', 'corridos'));

alter table precificacao_etapas drop constraint if exists precificacao_etapas_prazo_apos_outra;
alter table precificacao_etapas add constraint precificacao_etapas_prazo_apos_outra
  check (prazo_apos_etapa_id is null or prazo_apos_etapa_id <> id);

-- ───────── 2. Criar projeto com as datas das etapas ─────────
-- assinatura antiga (064): sai, para não ficar ambígua com a nova
drop function if exists projeto_criar_da_precificacao(uuid, uuid, boolean, text);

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
  v_txt     text;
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
     and c.opcoes->>'slug' in ('cliente', 'cidade', 'segmento', 'tipo_projeto', 'valor', 'status', 'data_fechamento');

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

  -- financeiro: valor vazio fica vazio; valor fora da faixa da tabela também
  v_txt := btrim(v_linha.valores ->> (v_cols->>'valor'));
  v_valor := case when coalesce(v_txt, '') = '' then null else crm_try_numeric(v_linha.valores -> (v_cols->>'valor')) end;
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
