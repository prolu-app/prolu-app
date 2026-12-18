-- ════════════════════════════════════════════════════════════════
-- MIGRATION 076 — Vitrine do Prolu 30 (próxima turma, preço e WhatsApp)
-- Rodar no SQL Editor do Supabase ANTES de publicar o front novo.
-- Idempotente (pode rodar duas vezes). Roda numa transação só.
-- Testes: diagnosticos/testar_migration_076.sql
-- Desfazer: diagnosticos/desfazer_migration_076.sql
--
--   prolu30_vitrine            — UMA linha só (id = true): o que a página de
--                                apresentação do Prolu 30 mostra perto do
--                                botão. Qualquer usuário de um escritório lê;
--                                ninguém grava direto.
--   salvar_prolu30_vitrine()   — só o prolu_admin grava (Admin → Vitrine do
--                                Prolu 30). Campos vazios viram nulo; o
--                                WhatsApp aceita espaços, parênteses, traços e
--                                "+" e guarda só os dígitos (10 a 15).
--
-- Não toca em nada da 075 (ativação, tarefas-modelo, prolu30_*, conta_atual).
-- ════════════════════════════════════════════════════════════════

begin;

create table if not exists prolu30_vitrine (
  id boolean primary key default true check (id),
  proxima_turma text check (char_length(proxima_turma) <= 60),
  preco_texto text check (char_length(preco_texto) <= 40),
  whatsapp text check (whatsapp ~ '^[0-9]{10,15}$'),
  atualizado_em timestamptz,
  atualizado_por uuid references usuarios(id) on delete set null
);

-- valor inicial (rodar de novo não sobrescreve o que o Admin já salvou)
insert into prolu30_vitrine (id, proxima_turma, preco_texto, whatsapp)
values (true, '15/01', 'R$ 997,00', '5543991115017')
on conflict (id) do nothing;

alter table prolu30_vitrine enable row level security;

-- leitura: quem está num escritório (a página de apresentação) e o prolu_admin
drop policy if exists "prolu30 vitrine: escritorio le" on prolu30_vitrine;
create policy "prolu30 vitrine: escritorio le" on prolu30_vitrine
  for select to authenticated
  using (auth_empresa_id() is not null or coalesce(auth_is_prolu_admin(), false));

-- gravação: só pela RPC (security definer)
revoke all on prolu30_vitrine from anon;
revoke insert, update, delete, truncate on prolu30_vitrine from authenticated;
grant select on prolu30_vitrine to authenticated;

create or replace function salvar_prolu30_vitrine(p_proxima_turma text, p_preco_texto text, p_whatsapp text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_turma text := nullif(trim(p_proxima_turma), '');
  v_preco text := nullif(trim(p_preco_texto), '');
  v_whats text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '[[:space:]()+.-]', '', 'g'), '');
  v_linha prolu30_vitrine;
begin
  if not coalesce(auth_is_prolu_admin(), false) then
    raise exception 'Apenas a Prolu pode alterar a vitrine do Prolu 30.' using errcode = '42501';
  end if;
  if char_length(v_turma) > 60 then
    raise exception 'Próxima turma: no máximo 60 caracteres.' using errcode = '22023';
  end if;
  if char_length(v_preco) > 40 then
    raise exception 'Preço: no máximo 40 caracteres.' using errcode = '22023';
  end if;
  if v_whats is not null and v_whats !~ '^[0-9]{10,15}$' then
    raise exception 'WhatsApp: só números, com DDI e DDD (10 a 15 dígitos).' using errcode = '22023';
  end if;

  insert into prolu30_vitrine (id, proxima_turma, preco_texto, whatsapp, atualizado_em, atualizado_por)
  values (true, v_turma, v_preco, v_whats, now(), (select id from usuarios where auth_id = auth.uid()))
  on conflict (id) do update
     set proxima_turma = excluded.proxima_turma,
         preco_texto = excluded.preco_texto,
         whatsapp = excluded.whatsapp,
         atualizado_em = excluded.atualizado_em,
         atualizado_por = excluded.atualizado_por
  returning * into v_linha;

  return jsonb_build_object(
    'proxima_turma', v_linha.proxima_turma, 'preco_texto', v_linha.preco_texto, 'whatsapp', v_linha.whatsapp,
    'atualizado_em', v_linha.atualizado_em, 'atualizado_por', v_linha.atualizado_por);
end $$;
revoke all on function salvar_prolu30_vitrine(text, text, text) from public, anon;
grant execute on function salvar_prolu30_vitrine(text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
