-- ════════════════════════════════════════════════════════════════
-- MIGRATION 066 — Gestão de Projetos: horas ESTIMADAS só do master
-- Rodar no SQL Editor do Supabase DEPOIS da 063, 064 e 065. Idempotente.
-- Testes: diagnosticos/testar_migration_066.sql.
-- Desfazer: diagnosticos/desfazer_migration_066.sql.
--
-- Gatilho projeto_itens_2_estimadas (BEFORE INSERT/UPDATE, roda depois do
-- projeto_itens_1_integridade da 063 — ordem alfabética):
--   gestor e comum (pela API) não gravam horas_estimadas:
--     INSERT com horas_estimadas preenchida → recusa
--     UPDATE que muda horas_estimadas       → recusa
--   O resto do item segue igual: gestor e comum continuam criando,
--   renomeando, movendo, concluindo, lançando horas trabalhadas, anotando
--   e excluindo (RLS da 063 e restrições da 065).
--
-- QUEM PASSA (mesmo critério do usuarios_protege, migration_061):
--   decide por current_user, então o gatilho é SECURITY INVOKER.
--   'authenticated' → só master e prolu_admin (auth_is_empresa_master());
--                     prolu_admin fora do próprio escritório já é barrado
--                     pela RLS de projeto_itens (063)
--   'anon'          → recusa (a RLS e os grants já barram antes)
--   qualquer outro  → passa: service_role, postgres no SQL Editor,
--                     supabase_admin, cascatas de FK e funções SECURITY
--                     DEFINER, como projeto_criar_da_precificacao (064),
--                     que continua copiando as estimadas da precificação.
--                     Essa RPC só é executada por master (ela confere).
-- Nada de R$ envolvido; políticas (RLS) não mudam.
-- ════════════════════════════════════════════════════════════════

create or replace function projeto_itens_estimadas_permissao()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if current_user = 'authenticated' and coalesce(auth_is_empresa_master(), false) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.horas_estimadas is not null then
      raise exception 'Só o master define as horas estimadas.' using errcode = '42501';
    end if;
  elsif new.horas_estimadas is distinct from old.horas_estimadas then
    raise exception 'Só o master altera as horas estimadas.' using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function projeto_itens_estimadas_permissao() from public, anon;

drop trigger if exists projeto_itens_2_estimadas on projeto_itens;
create trigger projeto_itens_2_estimadas before insert or update on projeto_itens
  for each row execute function projeto_itens_estimadas_permissao();

notify pgrst, 'reload schema';
