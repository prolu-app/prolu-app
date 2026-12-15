-- ════════════════════════════════════════════════════════════════
-- Testes da migration_071 (fechamentos: só o "Valor de fechamento").
-- UM BLOCO DE CADA VEZ. Os blocos 0 e 1 só leem.
--   Bloco 0: rode ANTES e DEPOIS da 071 — os números não podem mudar.
--   Bloco 2 SEMPRE termina com um erro "RESULTADO …" de propósito: o
--   relatório vem na mensagem e o erro desfaz tudo (nada fica gravado).
--   Usa o escritório de TESTE (master andresouzavr@gmail.com, mentoria/ativa)
--   e cria só dentro da transação negócios "TESTE 071".
-- Obs.: depois da 071, os casos "C" do testar_migration_069.sql (fechamento
-- vazio usa a proposta 700) passam a falhar DE PROPÓSITO — a regra mudou.
-- ════════════════════════════════════════════════════════════════

-- ── 0. Números que não podem mudar ──
--    Melina (todas as datas): 23 e 319580.00 · Melina 2026: 14 e 190580.00
--    Prolu 2026: valor = soma da coluna "Valor de fechamento" (54200.00 em 15/12/2026)
select 'Melina, todas as datas' as recorte, count(*) as fechados, sum(f.valor) as soma,
       count(*) filter (where f.valor is null) as sem_valor_fechamento
  from _fechamentos_base((select id from empresas where slug = 'melinapinheiro'), '1900-01-01', '2999-12-31') f
union all
select 'Melina, 2026', count(*), sum(f.valor), count(*) filter (where f.valor is null)
  from _fechamentos_base((select id from empresas where slug = 'melinapinheiro'), '2026-01-01', '2026-12-31') f
union all
select 'Prolu (' || e.slug || '), 2026', count(*), sum(f.valor), count(*) filter (where f.valor is null)
  from empresas e
  cross join lateral _fechamentos_base(e.id, '2026-01-01', '2026-12-31') f
 where e.slug ilike '%prolu%' or e.nome ilike '%prolu%'
 group by e.slug;


-- ── 1. Estrutura (esperado: ok = true) ──
select 'fn_fechamentos_periodo devolve qtd_com_valor e qtd_sem_valor' as item,
       (select count(*) from information_schema.parameters
         where specific_name = (select specific_name from information_schema.routines
                                 where routine_name = 'fn_fechamentos_periodo' and routine_schema = 'public' limit 1)
           and parameter_name in ('qtd_com_valor', 'qtd_sem_valor')) = 2 as ok
union all select 'anon não executa fn_fechamentos_periodo',
       not has_function_privilege('anon', 'public.fn_fechamentos_periodo(uuid, date, date)', 'execute')
union all select 'authenticated executa fn_fechamentos_periodo',
       has_function_privilege('authenticated', 'public.fn_fechamentos_periodo(uuid, date, date)', 'execute')
union all select 'authenticated NÃO executa _fechamentos_base',
       not has_function_privilege('authenticated', 'public._fechamentos_base(uuid, date, date)', 'execute');


-- ── 2. Cenários (esperado: erro "RESULTADO DA MIGRATION 071 — falhas: 0 de 9") ──
do $cenarios$
declare
  v_t uuid; v_m_auth uuid;
  v_cols jsonb := '{}'; v_col uuid; s record;
  c_st text; c_val text; c_vf text; c_df text; c_cli text;
  v_a uuid; v_b uuid; v_c uuid; v_proj uuid;
  v_r record; v_x numeric;
  v_falhas int := 0; v_total int := 0; v_texto text := '';
begin
  select u.empresa_id, u.auth_id into v_t, v_m_auth
    from usuarios u where lower(u.email) = 'andresouzavr@gmail.com' and u.role = 'master';
  if v_t is null then
    raise exception 'andresouzavr@gmail.com não é master de nenhum escritório — teste abortado.';
  end if;

  for s in select * from (values
    ('cliente', 'client'), ('valor', 'money'), ('valor_fechamento', 'money'), ('status', 'select'), ('data_fechamento', 'date')
  ) as v(slug, tipo) loop
    v_col := null;
    select c.id into v_col from crm_colunas c where c.empresa_id = v_t and c.opcoes->>'slug' = s.slug;
    if v_col is null then
      insert into crm_colunas (empresa_id, nome, tipo, fixo, ordem, opcoes)
      values (v_t, 'TESTE 071 ' || s.slug, s.tipo, true, 99, jsonb_build_object('fixed', true, 'slug', s.slug))
      returning id into v_col;
    end if;
    v_cols := v_cols || jsonb_build_object(s.slug, v_col::text);
  end loop;
  c_st := v_cols->>'status'; c_val := v_cols->>'valor'; c_vf := v_cols->>'valor_fechamento';
  c_df := v_cols->>'data_fechamento'; c_cli := v_cols->>'cliente';

  -- A: proposta 1000, fechamento 900 · B: fechamento 0 (permuta) · C: fechamento vazio (proposta 700)
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 071 A', c_st, 'Fechado', c_val, 1000, c_vf, 900, c_df, '2001-02-03')) returning id into v_a;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 071 B', c_st, 'Fechado', c_val, 500,  c_vf, 0,   c_df, '2001-02-03')) returning id into v_b;
  insert into crm_linhas (empresa_id, valores) values (v_t, jsonb_build_object(c_cli, 'TESTE 071 C', c_st, 'Fechado', c_val, '700',            c_df, '2001-02-03')) returning id into v_c;

  select * into v_r from _fechamentos_base(v_t, '2001-01-01', '2001-12-31') f where f.linha_id = v_a;
  v_total := v_total + 1;
  if v_r.valor is distinct from 900 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ A: valor deveria ser 900 (fechamento), veio ' || coalesce(v_r.valor::text, 'null');
  end if;
  select * into v_r from _fechamentos_base(v_t, '2001-01-01', '2001-12-31') f where f.linha_id = v_b;
  v_total := v_total + 1;
  if v_r.valor is distinct from 0 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ B: fechamento R$ 0 deveria valer 0';
  end if;
  select * into v_r from _fechamentos_base(v_t, '2001-01-01', '2001-12-31') f where f.linha_id = v_c;
  v_total := v_total + 1;
  if v_r.linha_id is null or v_r.valor is not null or v_r.valor_proposta is distinct from 700 then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ C: fechamento vazio deveria vir como fechado com valor NULO (sem usar a proposta 700)';
  end if;

  -- agregado como master
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m_auth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select * into v_r from fn_fechamentos_periodo(v_t, '2001-01-01', '2001-12-31');
  reset role;
  v_total := v_total + 1;
  if v_r.qtd_fechados is distinct from 3::bigint then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ qtd_fechados deveria ser 3 (vazio e R$ 0 contam), veio ' || coalesce(v_r.qtd_fechados::text, 'null');
  end if;
  v_total := v_total + 1;
  if v_r.valor_fechado is distinct from 900::numeric then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ valor_fechado deveria ser 900 (900 + 0; vazio fora), veio ' || coalesce(v_r.valor_fechado::text, 'null');
  end if;
  v_total := v_total + 1;
  if v_r.qtd_com_valor is distinct from 1::bigint then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ qtd_com_valor (> 0) deveria ser 1, veio ' || coalesce(v_r.qtd_com_valor::text, 'null');
  end if;
  v_total := v_total + 1;
  if v_r.qtd_sem_valor is distinct from 1::bigint then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ qtd_sem_valor deveria ser 1, veio ' || coalesce(v_r.qtd_sem_valor::text, 'null');
  end if;

  -- criar projeto: só o valor de fechamento
  v_proj := projeto_criar_da_precificacao(v_a, null, true, null);
  v_total := v_total + 1;
  if not exists (select 1 from projeto_financeiro where projeto_id = v_proj and valor_fechado = 900) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ criar projeto: deveria copiar o fechamento 900';
  end if;
  v_proj := projeto_criar_da_precificacao(v_c, null, true, null);
  v_total := v_total + 1;
  if not exists (select 1 from projeto_financeiro where projeto_id = v_proj and valor_fechado is null) then
    v_falhas := v_falhas + 1; v_texto := v_texto || E'\n✗ criar projeto: fechamento vazio deveria deixar o valor vazio (não 700)';
  end if;
  perform set_config('request.jwt.claims', '', true);

  raise exception E'RESULTADO DA MIGRATION 071 — falhas: % de %\n%', v_falhas, v_total, v_texto;
end $cenarios$;
