-- ════════════════════════════════════════════════════════════════
-- Desfaz a migration_069 (Valor de fechamento no CRM).
--
-- ATENÇÃO — PERDA DE DADOS: apagar a coluna perde os valores de fechamento
-- digitados depois da migration. Por isso o passo 1 guarda TODOS eles na
-- tabela backup_valor_fechamento_069 (linha, escritório, valor, quando).
-- Ela NÃO é apagada por este arquivo; apague à mão quando não precisar mais:
--   drop table backup_valor_fechamento_069;
--
-- Ordem:
--   0) volte o front para a versão anterior ANTES (senão o app recria a
--      coluna "Valor de fechamento" ao abrir o CRM);
--   1) rode este arquivo inteiro;
--   2) rode de novo supabase/migration_024_crm_acoes_em_massa.sql e
--      supabase/migration_068_prazos_etapas.sql (as duas são idempotentes e
--      voltam a ação em massa e o "Criar projeto" para o valor da proposta).
-- ════════════════════════════════════════════════════════════════

-- 1. Backup dos valores de fechamento (antes de apagar qualquer coisa)
create table if not exists backup_valor_fechamento_069 (
  linha_id         uuid,
  empresa_id       uuid,
  valor_fechamento jsonb,
  salvo_em         timestamptz default now()
);
alter table backup_valor_fechamento_069 enable row level security; -- sem policy: só postgres/service_role leem

insert into backup_valor_fechamento_069 (linha_id, empresa_id, valor_fechamento)
select l.id, l.empresa_id, l.valores -> c.id::text
  from crm_linhas l
  join crm_colunas c on c.empresa_id = l.empresa_id
                    and jsonb_typeof(c.opcoes) = 'object' and c.opcoes->>'slug' = 'valor_fechamento'
 where l.valores ? c.id::text and jsonb_typeof(l.valores -> c.id::text) <> 'null';

select count(*) as valores_de_fechamento_guardados from backup_valor_fechamento_069;

-- 2. Gatilho de limpeza
drop trigger if exists crm_linhas_limpa_fechamento on crm_linhas;
drop function if exists crm_linhas_limpa_fechamento();

-- 3. Tira a chave dos negócios e apaga a coluna (a ordem das outras fica)
update crm_linhas l
   set valores = l.valores - c.id::text
  from crm_colunas c
 where c.empresa_id = l.empresa_id and jsonb_typeof(c.opcoes) = 'object'
   and c.opcoes->>'slug' = 'valor_fechamento' and l.valores ? c.id::text;

delete from crm_colunas where jsonb_typeof(opcoes) = 'object' and opcoes->>'slug' = 'valor_fechamento';

-- 4. Fechamentos como na 062 (somam a proposta)
drop function if exists public.fn_fechamentos_periodo(uuid, date, date);
drop function if exists public.fn_fechamentos(uuid, date, date);
drop function if exists public._fechamentos_base(uuid, date, date);

create function public._fechamentos_base(
  p_empresa_id  uuid,
  p_data_inicio date,
  p_data_fim    date
) returns table (linha_id uuid, empresa_id uuid, data_fechamento date, valor numeric)
language sql stable as $$
  with periodo as (
    select coalesce(p_data_inicio, date_trunc('year', now() at time zone 'America/Sao_Paulo')::date) as ini,
           coalesce(p_data_fim,    (now() at time zone 'America/Sao_Paulo')::date)                  as fim
  ),
  cols as (
    select c.empresa_id,
           max(case when c.opcoes->>'slug' = 'status'          then c.id::text end) as status_id,
           max(case when c.opcoes->>'slug' = 'data_fechamento' then c.id::text end) as data_fech_id,
           max(case when c.opcoes->>'slug' = 'valor'           then c.id::text end) as valor_id
    from crm_colunas c
    where jsonb_typeof(c.opcoes) = 'object'
    group by c.empresa_id
  )
  select l.id,
         l.empresa_id,
         crm_try_date(l.valores -> k.data_fech_id),
         crm_try_numeric(l.valores -> k.valor_id)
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
) returns table (linha_id uuid, empresa_id uuid, data_fechamento date, valor numeric)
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

-- crm_numeric_ou_nulo fica (é só leitura e a 068 reexecutada não a usa)

notify pgrst, 'reload schema';
-- Agora rode de novo a 024 e a 068 (veja o topo).
