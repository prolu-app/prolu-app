-- ════════════════════════════════════════════════════════════════
-- Diagnóstico: indicadores duplicados + fonte do valor dos fechados.
-- SOMENTE LEITURA (só SELECT). Rodar no SQL Editor, UM BLOCO DE CADA
-- VEZ (o editor mostra só o resultado da última consulta).
-- "Identificador" do indicador = fonte_coluna (automáticos) ou o nome
-- (manuais, que não têm fonte_coluna).
-- ════════════════════════════════════════════════════════════════


-- ── 0. A 069 já foi rodada? (todas as colunas "sim" = rodada) ──
select
  (to_regprocedure('public.crm_numeric_ou_nulo(jsonb)') is not null)                       as tem_crm_numeric_ou_nulo,
  exists (select 1 from pg_trigger where tgname = 'crm_linhas_limpa_fechamento')           as tem_gatilho_limpa_fechamento,
  (select count(distinct empresa_id) from crm_colunas
    where jsonb_typeof(opcoes) = 'object' and opcoes->>'slug' = 'valor_fechamento')        as escritorios_com_coluna_vf,
  (select count(distinct empresa_id) from crm_colunas)                                     as escritorios_com_crm,
  (select pg_get_function_result(p.oid) from pg_proc p
    where p.proname = 'fn_fechamentos' and p.pronamespace = 'public'::regnamespace limit 1) as retorno_fn_fechamentos;
    -- retorno com "valor_proposta numeric, valor_fechamento numeric" = versão da 069


-- ── 1. Resumo: quantos grupos duplicados, por escritório ──
select e.nome as escritorio, e.slug,
       count(*)                       as identificadores_duplicados,
       sum(g.copias)                  as linhas_nesses_grupos,
       sum(g.copias - 1)              as linhas_sobrando
  from (select empresa_id, coalesce(fonte_coluna, 'manual:' || lower(btrim(nome))) as ident, count(*) as copias
          from indicadores
         group by 1, 2
        having count(*) > 1) g
  join empresas e on e.id = g.empresa_id
 group by e.nome, e.slug
 order by linhas_sobrando desc;


-- ── 2. Cada cópia: datas de criação, distância da 1ª cópia, meta e resultados ──
--    segundos_desde_1a perto de 0 (ms) = duas criações simultâneas (corrida).
with dup as (
  select i.*,
         coalesce(i.fonte_coluna, 'manual:' || lower(btrim(i.nome))) as ident,
         count(*)  over (partition by i.empresa_id, coalesce(i.fonte_coluna, 'manual:' || lower(btrim(i.nome)))) as copias,
         row_number() over (partition by i.empresa_id, coalesce(i.fonte_coluna, 'manual:' || lower(btrim(i.nome)))
                            order by i.created_at, i.id) as n,
         min(i.created_at) over (partition by i.empresa_id, coalesce(i.fonte_coluna, 'manual:' || lower(btrim(i.nome)))) as primeira
    from indicadores i
)
select e.slug as escritorio, d.ident, d.n as copia, d.id, d.nome, d.tipo, d.unidade, d.grupo,
       d.created_at,
       round(extract(epoch from d.created_at - d.primeira)::numeric, 3) as segundos_desde_1a,
       (select string_agg(m.ano || '=' || m.meta, ', ' order by m.ano)
          from indicador_metas m where m.indicador_id = d.id)                         as metas,
       (select count(*) from indicador_resultados r where r.indicador_id = d.id)       as qtd_resultados,
       (select string_agg(r.ano || 'Q' || r.trimestre || '=' || coalesce(r.valor::text, 'vazio'), ', '
                          order by r.ano, r.trimestre)
          from indicador_resultados r where r.indicador_id = d.id)                     as resultados
  from dup d
  join empresas e on e.id = d.empresa_id
 where d.copias > 1
 order by e.slug, d.ident, d.n;


-- ── 3. Os pares diferem? (uma linha por grupo duplicado) ──
--    metas_iguais / resultados_iguais = false → as cópias divergem
with dup as (
  select i.id, i.empresa_id, coalesce(i.fonte_coluna, 'manual:' || lower(btrim(i.nome))) as ident,
         coalesce((select jsonb_agg(jsonb_build_object('ano', m.ano, 'meta', m.meta) order by m.ano)
                     from indicador_metas m where m.indicador_id = i.id), '[]') as metas,
         coalesce((select jsonb_agg(jsonb_build_object('ano', r.ano, 't', r.trimestre, 'v', r.valor) order by r.ano, r.trimestre)
                     from indicador_resultados r where r.indicador_id = i.id), '[]') as resultados
    from indicadores i
)
select e.slug as escritorio, d.ident, count(*) as copias,
       count(distinct d.metas::text) = 1      as metas_iguais,
       count(distinct d.resultados::text) = 1 as resultados_iguais,
       bool_or(d.metas <> '[]' and exists (select 1 from jsonb_array_elements(d.metas) x where (x->>'meta')::numeric <> 0))
                                              as alguma_meta_preenchida,
       bool_or(d.resultados <> '[]')          as algum_resultado_manual
  from dup d
  join empresas e on e.id = d.empresa_id
 group by e.slug, d.empresa_id, d.ident
having count(*) > 1
 order by e.slug, d.ident;


-- ── 4. Melina: 23 fechados = R$ 319.580,00? (todos os anos e só 2026) ──
--    total_fonte_unica = o que Dashboard/Indicadores mostram (valor de fechamento,
--    reserva = proposta). total_so_proposta = o que dariam se lessem a proposta.
select 'todos os anos' as recorte, count(*) as fechados,
       sum(f.valor) as total_fonte_unica,
       sum(coalesce(f.valor_proposta, 0)) as total_so_proposta,
       count(*) filter (where f.valor_fechamento is null) as sem_valor_fechamento,
       count(*) filter (where f.valor_fechamento is distinct from f.valor_proposta) as vf_diferente_da_proposta
  from _fechamentos_base((select id from empresas where slug = 'melinapinheiro'), date '1900-01-01', date '2999-12-31') f
union all
select 'ano 2026', count(*), sum(f.valor), sum(coalesce(f.valor_proposta, 0)),
       count(*) filter (where f.valor_fechamento is null),
       count(*) filter (where f.valor_fechamento is distinct from f.valor_proposta)
  from _fechamentos_base((select id from empresas where slug = 'melinapinheiro'), date '2026-01-01', date '2026-12-31') f;
-- (se der erro de colunas, a 069 não foi rodada: a _fechamentos_base antiga só tem linha_id, empresa_id, data_fechamento, valor)


-- ── 5. Prolu: Faturamento do ano × soma da coluna "Valor de fechamento" ──
--    Ajuste o filtro se o escritório da Prolu tiver outro slug/nome.
with emp as (select id, slug, nome from empresas where slug ilike '%prolu%' or nome ilike '%prolu%'),
cols as (
  select c.empresa_id,
         max(case when c.opcoes->>'slug' = 'status'           then c.id::text end) as status_id,
         max(case when c.opcoes->>'slug' = 'data_fechamento'  then c.id::text end) as df_id,
         max(case when c.opcoes->>'slug' = 'valor_fechamento' then c.id::text end) as vf_id
    from crm_colunas c where jsonb_typeof(c.opcoes) = 'object' group by c.empresa_id
)
select emp.slug, emp.nome,
       (select sum(f.valor) from _fechamentos_base(emp.id, date '2026-01-01', date '2026-12-31') f) as faturamento_fonte_unica,
       (select sum(crm_numeric_ou_nulo(l.valores -> k.vf_id))
          from crm_linhas l join cols k on k.empresa_id = l.empresa_id
         where l.empresa_id = emp.id and l.valores ->> k.status_id = 'Fechado'
           and crm_try_date(l.valores -> k.df_id) between date '2026-01-01' and date '2026-12-31') as soma_coluna_valor_fechamento
  from emp;
