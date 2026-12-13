-- ════════════════════════════════════════════════════════════════
-- MIGRATION 064 — Gestão de Projetos: projeto a partir do CRM (Fase 2)
-- Rodar no SQL Editor do Supabase DEPOIS da 063. Idempotente.
-- Testes: diagnosticos/testar_migration_064.sql.
-- Desfazer: diagnosticos/desfazer_migration_064.sql.
--
-- projeto_criar_da_precificacao(negócio, precificação, sem_etapas, nome)
--   Botão MANUAL na gaveta do CRM (nunca automático). Tudo ou nada: é uma
--   função só, então qualquer erro no meio desfaz o projeto inteiro.
--
-- QUEM: master do escritório (ou prolu_admin no escritório dele), com o
--   recurso gestao_projetos no plano. Gestor e comum não leem o CRM e não
--   executam. DEFINER: lê CRM e precificação e grava sem depender da RLS;
--   por isso valida tudo aqui dentro.
-- REGRAS
--   negócio do escritório e com status 'Fechado';
--   1 negócio = 1 projeto: se já existe, devolve o id dele (sem erro);
--   precificação: a escolhida (do mesmo escritório) ou, vazia, a mais
--   recente vinculada ao negócio; p_sem_etapas = true ignora as duas;
--   nome: o informado ou o cliente do negócio.
-- O QUE É COPIADO (cópia congelada, nunca vínculo vivo)
--   projetos: cliente_nome, cidade, tags (segmento + tipo de projeto +
--     etiquetas da precificação), origem 'crm', crm_linha_id, precificacao_id
--   projeto_financeiro: valor_fechado e data_fechamento do CRM (valor vazio
--     fica vazio; o master digita depois); valor_hora_ref, margem_pct, nf_pct
--     e nf_ativo da precificação
--   projeto_itens: etapas → nível 1, tarefas → nível 2 (horas_estimadas_soltas
--     vira horas_estimadas), subtarefas → nível 3, na mesma ordem, com
--     origem_item_id; datas e responsáveis vazios, status 'a_fazer'.
--   Custos extras NÃO são copiados.
-- ════════════════════════════════════════════════════════════════

create or replace function projeto_criar_da_precificacao(
  p_crm_linha_id    uuid,
  p_precificacao_id uuid default null,
  p_sem_etapas      boolean default false,
  p_nome            text default null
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
begin
  if v_empresa is null or not coalesce(auth_is_empresa_master(), false) then
    raise exception 'Só o master cria projeto a partir do CRM.' using errcode = '42501';
  end if;
  if not empresa_libera(v_empresa, 'gestao_projetos') then
    raise exception 'A Gestão de Projetos está disponível no plano Business.' using errcode = 'P0001';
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

  insert into projetos (empresa_id, nome, cliente_nome, cidade, tags, origem, crm_linha_id, precificacao_id)
  values (v_empresa, v_nome, v_cliente, v_cidade, v_tags, 'crm', v_linha.id, v_prec.id)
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
    insert into projeto_itens (projeto_id, nome, ordem, origem_item_id)
    select v_projeto,
           left(coalesce(nullif(btrim(e.nome), ''), 'Etapa sem nome'), 300),
           row_number() over (order by coalesce(e.ordem, 0), e.id) - 1,
           e.id
      from precificacao_etapas e
     where e.precificacao_id = v_prec.id;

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

revoke all on function projeto_criar_da_precificacao(uuid, uuid, boolean, text) from public, anon;
grant execute on function projeto_criar_da_precificacao(uuid, uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
