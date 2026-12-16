-- ════════════════════════════════════════════════════════════════
-- Empresas órfãs: escritórios sem nenhum usuário. SOMENTE LEITURA.
-- Rodar no SQL Editor. Não apaga nada.
--
-- De onde vêm: o cadastro antigo grava a empresa e depois o usuário em duas
-- chamadas separadas do navegador. Se a segunda falhar (ou a pessoa fechar a
-- tela no meio), a empresa fica sem ninguém. Também pode vir de um INSERT
-- direto pela API (policy "usuario autenticado cria empresa"). A partir da
-- migration_072 o cadastro pelo app passa por completar_cadastro, numa
-- transação só.
--
-- criado_por: null = empresa anterior à migration_061 ou criada pelo SQL
-- Editor/service role. criador_tem_cadastro = a pessoa que criou já tem
-- registro em usuarios (em outro escritório): sinal de tentativa repetida.
-- ════════════════════════════════════════════════════════════════

-- 1. Contagem
select count(*) as empresas_orfas
  from empresas e
 where not exists (select 1 from usuarios u where u.empresa_id = e.id);

-- 2. Lista
select e.id,
       e.nome,
       e.created_at as criado_em,
       e.criado_por,
       au.email as email_do_criador,
       exists (select 1 from usuarios u2 where u2.auth_id = e.criado_por) as criador_tem_cadastro,
       e.plano,
       e.status_conta
  from empresas e
  left join auth.users au on au.id = e.criado_por
 where not exists (select 1 from usuarios u where u.empresa_id = e.id)
 order by e.created_at desc nulls last, e.id;
