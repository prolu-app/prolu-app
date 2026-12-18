-- ════════════════════════════════════════════════════════════════
-- DESFAZER MIGRATION 075 — remove o Prolu 30 do banco e volta conta_atual()
-- para a versão da migration_045. Rodar no SQL Editor.
--
-- ANTES: volte o front (sem a tela /prolu-30 e sem prolu30Ativo), senão o
-- app tenta ler tabelas que deixam de existir.
--
-- APAGA as tabelas do Prolu 30, com as ativações, as listas de ações dos
-- escritórios e as tarefas-modelo. Por segurança, se existir QUALQUER
-- ativação, ação ou tarefa-modelo, o script para sem mudar nada. Para apagar
-- mesmo assim, troque "v_apagar_dados constant boolean := false" por true.
--
-- O Plano Prático não é tocado (a 075 também não tocou).
-- ════════════════════════════════════════════════════════════════

begin;

do $$
declare
  v_apagar_dados constant boolean := false;
  v_qtd bigint := 0;
begin
  if to_regclass('public.empresa_prolu30') is not null then
    execute 'select (select count(*) from empresa_prolu30)
                  + (select count(*) from prolu30_tags) + (select count(*) from prolu30_acoes)
                  + (select count(*) from prolu30_modelo_tags) + (select count(*) from prolu30_modelo_acoes)'
       into v_qtd;
  end if;
  if v_qtd > 0 and not v_apagar_dados then
    raise exception 'Há % linhas do Prolu 30 (ativações, ações ou tarefas-modelo). Nada foi alterado. Leia o topo do script.', v_qtd;
  end if;
end $$;

-- conta_atual() da migration_045 (sem prolu30_ativo)
drop function if exists conta_atual();
create function conta_atual()
returns table (empresa_id uuid, nome text, plano text, status_conta text)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, e.nome, e.plano, e.status_conta
    from usuarios u
    join empresas e on e.id = u.empresa_id
   where u.auth_id = auth.uid()
$$;
revoke all on function conta_atual() from public, anon;
grant execute on function conta_atual() to authenticated;

drop function if exists admin_salvar_prolu30_modelo(jsonb, jsonb);
drop function if exists admin_prolu30_modelo();
drop function if exists desativar_prolu30(uuid);
drop function if exists ativar_prolu30(uuid, text);
drop function if exists copiar_prolu30_modelo(uuid);

drop table if exists prolu30_acoes;
drop table if exists prolu30_tags;
drop table if exists prolu30_modelo_acoes;
drop table if exists prolu30_modelo_tags;
drop table if exists prolu30_modelo_meta;

-- as policies das tabelas acima já saíram com elas; a função vem depois
drop function if exists empresa_tem_prolu30(uuid);
drop table if exists empresa_prolu30;

notify pgrst, 'reload schema';

commit;
