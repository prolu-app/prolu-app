-- ════════════════════════════════════════════════════════════════
-- Desfaz a migration_077 (ativação dos bônus).
-- ATENÇÃO: apaga empresa_bonus, isto é, as datas e quem ativou cada bônus.
-- conta_atual() volta a ser exatamente a da 075 (sem bonus_ativos).
-- Não toca no Prolu 30 (075 e 076) nem em nenhum outro dado.
-- Depois de desfazer, o front publicado continua funcionando: sem a coluna
-- bonus_ativos ele trata o escritório como sem bônus ativos (todas as telas
-- de bônus mostram o cartão de ativação, e ativar dá erro). Por isso, se for
-- desfazer em produção, volte também o front para a versão anterior.
-- ════════════════════════════════════════════════════════════════

begin;

drop function if exists conta_atual();
create function conta_atual()
returns table (empresa_id uuid, nome text, plano text, status_conta text, prolu30_ativo boolean)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, e.nome, e.plano, e.status_conta, empresa_tem_prolu30(e.id)
    from usuarios u
    join empresas e on e.id = u.empresa_id
   where u.auth_id = auth.uid()
$$;
revoke all on function conta_atual() from public, anon;
grant execute on function conta_atual() to authenticated;

drop function if exists ativar_todos_bonus(uuid);
drop function if exists ativar_bonus(text);
drop function if exists empresa_bonus_ativos(uuid);
drop table if exists empresa_bonus;

notify pgrst, 'reload schema';

commit;
