-- ════════════════════════════════════════════════════════════════
-- LIMPEZA — indicadores padrão duplicados (antes da migration_070)
-- Rodar no SQL Editor do Supabase, o arquivo INTEIRO de uma vez.
--
-- Por padrão termina em ROLLBACK: mostra a contagem antes/depois e desfaz
-- tudo. Para valer, troque o ROLLBACK do fim por COMMIT e rode de novo.
--
-- Diagnóstico (diagnostico_indicadores_duplicados.sql): só o escritório
-- "teste" tem duplicadas — 6 indicadores, 12 linhas, 6 sobrando; cópias
-- idênticas (meta 2026 = 0, sem resultados), criadas com 37 ms de
-- diferença (duas cargas simultâneas da tela).
-- Esperado: indicadores do "teste" 12 → 6; nenhum outro escritório muda.
--
-- Identificador: (empresa_id, fonte_coluna), só onde fonte_coluna não é
-- nula = os 6 indicadores padrão automáticos. É a mesma chave do índice
-- único da 070. Indicadores manuais (fonte_coluna nula) NÃO são tocados:
-- o usuário pode ter dois com o mesmo nome.
--
-- Em cada grupo FICA a cópia mais antiga (created_at, depois id). Antes de
-- apagar as outras:
--   • metas: o ano que só a cópia apagada tem passa para a que fica; se a
--     que fica tem meta 0 e a apagada tem meta ≠ 0, fica a ≠ 0;
--   • resultados: o (ano, trimestre) que só a apagada tem passa para a que
--     fica; se a que fica tem valor vazio e a apagada tem valor, fica o valor.
--
-- Chaves estrangeiras: indicador_metas.indicador_id e
-- indicador_resultados.indicador_id são ON DELETE CASCADE. Apagar um
-- indicador apaga as metas/resultados DELE — por isso os dados são
-- copiados para a cópia que fica ANTES do delete, e tudo vai para o backup.
--
-- BACKUP: public._bkp_indicadores_dup (criada aqui; com COMMIT ela fica).
--   Uma linha por registro, com a tabela de origem e a linha inteira em
--   jsonb: os indicadores apagados e TODAS as metas/resultados dos grupos
--   duplicados (das cópias apagadas e da que fica), no estado de antes.
--   RLS ligada e sem policy: a API não lê. Apague depois de conferir:
--     drop table public._bkp_indicadores_dup;
--   Para desfazer (depois de um COMMIT), ver o bloco DESFAZER no fim.
-- ════════════════════════════════════════════════════════════════

begin;

-- ───────── contagem ANTES ─────────
create temp table _antes on commit drop as
select empresa_id, count(*) as n from indicadores group by empresa_id;

-- ───────── mapa: cada indicador padrão → a cópia que fica ─────────
create temp table _mapa on commit drop as
select i.id,
       i.empresa_id,
       i.fonte_coluna,
       i.created_at,
       first_value(i.id) over (partition by i.empresa_id, i.fonte_coluna
                               order by i.created_at, i.id) as fica,
       count(*) over (partition by i.empresa_id, i.fonte_coluna) as copias
  from indicadores i
 where i.fonte_coluna is not null;

delete from _mapa where copias = 1;   -- só grupos duplicados

-- ───────── backup (estado de antes) ─────────
create table if not exists public._bkp_indicadores_dup (
  id          bigserial primary key,
  tabela      text        not null,   -- indicadores | indicador_metas | indicador_resultados
  papel       text        not null,   -- apagado | fica
  linha       jsonb       not null,
  feito_em    timestamptz not null default now()
);
alter table public._bkp_indicadores_dup enable row level security;
revoke all on public._bkp_indicadores_dup from anon, authenticated;

insert into public._bkp_indicadores_dup (tabela, papel, linha)
select 'indicadores', 'apagado', to_jsonb(i)
  from indicadores i join _mapa m on m.id = i.id
 where m.id <> m.fica;

insert into public._bkp_indicadores_dup (tabela, papel, linha)
select 'indicador_metas', case when m.id = m.fica then 'fica' else 'apagado' end, to_jsonb(x)
  from indicador_metas x join _mapa m on m.id = x.indicador_id;

insert into public._bkp_indicadores_dup (tabela, papel, linha)
select 'indicador_resultados', case when m.id = m.fica then 'fica' else 'apagado' end, to_jsonb(x)
  from indicador_resultados x join _mapa m on m.id = x.indicador_id;

-- ───────── passa para a cópia que fica o que só a outra tem ─────────
-- metas: unique (indicador_id, ano)
insert into indicador_metas (indicador_id, ano, meta)
select distinct on (m.fica, x.ano) m.fica, x.ano, x.meta
  from indicador_metas x
  join _mapa m on m.id = x.indicador_id
 where m.id <> m.fica
 order by m.fica, x.ano, (x.meta <> 0) desc, m.created_at, m.id
on conflict (indicador_id, ano) do update
   set meta = excluded.meta
 where indicador_metas.meta = 0 and excluded.meta <> 0;

-- resultados: unique (indicador_id, ano, trimestre)
insert into indicador_resultados (indicador_id, ano, trimestre, valor)
select distinct on (m.fica, x.ano, x.trimestre) m.fica, x.ano, x.trimestre, x.valor
  from indicador_resultados x
  join _mapa m on m.id = x.indicador_id
 where m.id <> m.fica
 order by m.fica, x.ano, x.trimestre, (x.valor is not null) desc, m.created_at, m.id
on conflict (indicador_id, ano, trimestre) do update
   set valor = excluded.valor, updated_at = now()
 where indicador_resultados.valor is null and excluded.valor is not null;

-- ───────── apaga as cópias (as metas/resultados delas vão junto, em cascata) ─────────
delete from indicadores i
 using _mapa m
 where m.id = i.id and m.id <> m.fica;

-- ───────── resultado: antes × depois (só escritórios que mudaram) + conferências ─────────
with depois as (select empresa_id, count(*) as n from indicadores group by empresa_id),
mudou as (
  select coalesce(e.slug, e.nome, a.empresa_id::text) as escritorio,
         a.n as antes, coalesce(d.n, 0) as depois
    from _antes a
    left join depois d on d.empresa_id = a.empresa_id
    left join empresas e on e.id = a.empresa_id
   where a.n <> coalesce(d.n, 0)
)
select 1 as ordem, escritorio as item, antes::text, depois::text from mudou
union all
select 2, 'TOTAL de indicadores (todos os escritórios)',
       (select sum(n) from _antes)::text, (select count(*) from indicadores)::text
union all
select 3, 'grupos padrão ainda duplicados (esperado 0)', '',
       (select count(*) from (select 1 from indicadores where fonte_coluna is not null
                               group by empresa_id, fonte_coluna having count(*) > 1) g)::text
union all
select 4, 'linhas no backup (indicadores / metas / resultados)', '',
       (select count(*) filter (where tabela = 'indicadores') || ' / ' ||
               count(*) filter (where tabela = 'indicador_metas') || ' / ' ||
               count(*) filter (where tabela = 'indicador_resultados')
          from public._bkp_indicadores_dup)
order by 1, 2;

rollback;   -- ← troque por COMMIT para valer


-- ════════════════════════════════════════════════════════════════
-- DESFAZER (só depois de um COMMIT; rode à parte, em transação):
--
-- begin;
-- -- 1. devolve os indicadores apagados
-- insert into indicadores
-- select (jsonb_populate_record(null::indicadores, linha)).*
--   from public._bkp_indicadores_dup where tabela = 'indicadores'
-- on conflict (id) do nothing;
-- -- 2. metas e resultados voltam ao estado de antes
-- delete from indicador_metas where indicador_id in
--   (select (linha->>'indicador_id')::uuid from public._bkp_indicadores_dup where tabela = 'indicador_metas');
-- insert into indicador_metas
-- select (jsonb_populate_record(null::indicador_metas, linha)).*
--   from public._bkp_indicadores_dup where tabela = 'indicador_metas';
-- delete from indicador_resultados where indicador_id in
--   (select (linha->>'indicador_id')::uuid from public._bkp_indicadores_dup where tabela = 'indicador_resultados');
-- insert into indicador_resultados
-- select (jsonb_populate_record(null::indicador_resultados, linha)).*
--   from public._bkp_indicadores_dup where tabela = 'indicador_resultados';
-- commit;
--
-- Atenção: com a migration_070 já rodada, o índice único impede a volta
-- das duplicadas (o passo 1 falha). Nesse caso rode antes o
-- desfazer_migration_070.sql.
-- ════════════════════════════════════════════════════════════════
