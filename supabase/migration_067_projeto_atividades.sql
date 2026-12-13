-- ════════════════════════════════════════════════════════════════
-- MIGRATION 067 — Gestão de Projetos: Atividade (comentários + histórico)
-- Rodar no SQL Editor do Supabase DEPOIS da 063, 065 e 066. Idempotente.
-- Testes: diagnosticos/testar_migration_067.sql.
-- Desfazer: diagnosticos/desfazer_migration_067.sql.
--
-- TABELA projeto_atividades (uma linha por comentário ou registro de histórico)
--   tipo 'comentario' → corpo (JSON do editor, limpo pelo app; o banco confere
--                        formato, tamanho e links http/https como na 065)
--   tipo 'log'        → acao (lista fechada) + dados {campo, de, para, nome}
--   autor_id NULL     → "Sistema" (mudança pelo SQL Editor/service role) ou
--                        autor desconhecido; com dados.anotacao_anterior =
--                        true, é a anotação antiga migrada (seção 7)
--   empresa_id e projeto_id: SEMPRE os do item (gatilho), como em projeto_itens
--
-- HISTÓRICO: só gatilho no banco (AFTER em projeto_itens, SECURITY DEFINER).
--   Pela API ninguém insere, altera ou apaga log (nem o master): as policies
--   só aceitam tipo 'comentario'. Some apenas no cascade ao excluir o item.
--   Registra só quando o valor muda: item criado, nome, status, responsável,
--   prazo, início, horas trabalhadas, horas estimadas, subitem criado e
--   subitem excluído (no item pai, com o nome).
--   FUSÃO: mudança no MESMO campo, pelo MESMO autor, até 10 min depois do
--   último registro do item (e sem outro registro no meio) atualiza a linha
--   existente (de = primeiro valor, para = último). Se voltar ao valor
--   inicial, a linha some. Autor NULL (Sistema) não funde.
--   SEM DINHEIRO: os gatilhos só leem projeto_itens e o nome em usuarios;
--   nunca projetos, projeto_financeiro, nome_oficial, valor, margem, NF ou
--   valor-hora. dados só aceita as chaves campo/de/para/nome/anotacao_anterior.
--
-- QUEM FAZ O QUÊ (RLS, só authenticated; anon sem acesso)
--   ler           → quem vê o item (proj_itens_pode_ver: gestor/comum não veem
--                   projeto arquivado; master e prolu_admin leem tudo)
--   comentar      → quem edita o item (proj_itens_pode_gravar) + plano
--                   (empresa_libera gestao_projetos, RESTRICTIVE)
--   editar        → só o autor, no próprio comentário (editado_em automático);
--                   comentário sem autor (anotação migrada): só o master
--   excluir       → o autor ou o master do escritório
--   O gatilho projeto_atividades_2_protege força, para anon/authenticated:
--   autor = quem está logado, created_at = agora, sem acao/dados; na edição só
--   o corpo muda.
-- ════════════════════════════════════════════════════════════════

-- ───────── 1. Quem está logado (usuarios.id) ─────────
create or replace function proj_ator_id()
returns uuid language sql stable security definer set search_path = public as $$
  select u.id from usuarios u where u.auth_id = auth.uid()
$$;
revoke all on function proj_ator_id() from public, anon;
grant execute on function proj_ator_id() to authenticated;

-- ───────── 2. Tabela ─────────
create table if not exists projeto_atividades (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  projeto_id uuid not null references projetos(id) on delete cascade,
  item_id uuid not null references projeto_itens(id) on delete cascade,
  tipo text not null,
  autor_id uuid references usuarios(id) on delete set null,
  corpo jsonb,
  acao text,
  dados jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),  -- hora real (várias mudanças na mesma transação ficam em ordem)
  editado_em timestamptz
);

alter table projeto_atividades drop constraint if exists projeto_atividades_tipo_check;
alter table projeto_atividades add constraint projeto_atividades_tipo_check
  check (tipo in ('comentario', 'log'));

alter table projeto_atividades drop constraint if exists projeto_atividades_forma;
alter table projeto_atividades add constraint projeto_atividades_forma check (
  (tipo = 'comentario' and corpo is not null and acao is null)
  or (tipo = 'log' and corpo is null and editado_em is null and acao in (
        'item_criado', 'nome_alterado', 'status_alterado', 'responsavel_alterado', 'prazo_alterado',
        'inicio_alterado', 'horas_trabalhadas_alteradas', 'horas_estimadas_alteradas',
        'subitem_criado', 'subitem_excluido'))
);

-- mesmo formato/limite/links das anotações (065)
alter table projeto_atividades drop constraint if exists projeto_atividades_corpo_valido;
alter table projeto_atividades add constraint projeto_atividades_corpo_valido check (
  corpo is null
  or (
    jsonb_typeof(corpo) = 'object'
    and corpo->>'type' = 'doc'
    and char_length(corpo::text) <= 120000
    and not jsonb_path_exists(
      corpo,
      '$.** ? (@.type == "link" && (@.attrs.href.type() != "string" || !(@.attrs.href like_regex "^https?://" flag "i")))'
    )
  )
);

-- dados: só as chaves conhecidas (nada de valores financeiros cabe aqui)
alter table projeto_atividades drop constraint if exists projeto_atividades_dados_validos;
alter table projeto_atividades add constraint projeto_atividades_dados_validos check (
  jsonb_typeof(dados) = 'object'
  and (dados - array['campo', 'de', 'para', 'nome', 'anotacao_anterior']) = '{}'::jsonb
  and char_length(dados::text) <= 2000
);

create index if not exists projeto_atividades_item_idx on projeto_atividades (item_id, created_at desc, id desc);
create index if not exists projeto_atividades_projeto_idx on projeto_atividades (projeto_id);

-- ───────── 3. Gatilhos de projeto_atividades ─────────
-- 3.1 Integridade (todos): escritório e projeto sempre os do item; item e
--     tipo não mudam.
create or replace function projeto_atividades_integridade()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  if tg_op = 'UPDATE' and (new.item_id is distinct from old.item_id or new.tipo is distinct from old.tipo) then
    raise exception 'Uma atividade não muda de item nem de tipo.' using errcode = '42501';
  end if;
  select i.projeto_id, i.empresa_id into v from projeto_itens i where i.id = new.item_id;
  if v.projeto_id is null then
    raise exception 'Item não encontrado.' using errcode = '23503';
  end if;
  new.projeto_id := v.projeto_id;
  new.empresa_id := v.empresa_id;
  return new;
end $$;
revoke all on function projeto_atividades_integridade() from public, anon, authenticated;

-- 3.2 Proteção (padrão usuarios_protege da 061: decide por current_user;
--     service_role, postgres, SQL Editor e as funções DEFINER passam)
create or replace function projeto_atividades_protege()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    if new.tipo is distinct from 'comentario' then
      raise exception 'O histórico é registrado só pelo sistema.' using errcode = '42501';
    end if;
    new.autor_id := proj_ator_id();
    new.acao := null;
    new.dados := '{}'::jsonb;
    new.created_at := clock_timestamp();
    new.editado_em := null;
  else
    if old.tipo <> 'comentario' then
      raise exception 'O histórico não pode ser alterado.' using errcode = '42501';
    end if;
    new.autor_id := old.autor_id;
    new.acao := old.acao;
    new.dados := old.dados;
    new.created_at := old.created_at;
    new.editado_em := case when new.corpo is distinct from old.corpo then now() else old.editado_em end;
  end if;
  return new;
end $$;
revoke all on function projeto_atividades_protege() from public, anon;

drop trigger if exists projeto_atividades_1_integridade on projeto_atividades;
create trigger projeto_atividades_1_integridade before insert or update on projeto_atividades
  for each row execute function projeto_atividades_integridade();
drop trigger if exists projeto_atividades_2_protege on projeto_atividades;
create trigger projeto_atividades_2_protege before insert or update on projeto_atividades
  for each row execute function projeto_atividades_protege();

-- ───────── 4. Histórico automático ─────────
-- 4.1 Grava (ou funde) um registro. Só chamada pelos gatilhos.
create or replace function proj_atividade_log(
  p_item uuid, p_acao text, p_campo text, p_de text, p_para text, p_nome text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_autor uuid := proj_ator_id();   -- NULL fora de sessão de usuário = "Sistema"
  v_ult record;
begin
  if p_campo is not null and p_de is not distinct from p_para then return; end if;

  if p_campo is not null and v_autor is not null then
    select a.id, a.acao, a.autor_id, a.created_at, a.dados into v_ult
      from projeto_atividades a
     where a.item_id = p_item and a.tipo = 'log'
     order by a.created_at desc, a.id desc
     limit 1;
    if v_ult.id is not null and v_ult.acao = p_acao and v_ult.autor_id = v_autor
       and v_ult.created_at > clock_timestamp() - interval '10 minutes' then
      if (v_ult.dados->>'de') is not distinct from p_para then
        delete from projeto_atividades where id = v_ult.id;           -- voltou ao valor inicial
      else
        update projeto_atividades
           set dados = case when p_para is null then dados - 'para'
                            else jsonb_set(dados, '{para}', to_jsonb(p_para)) end,
               created_at = clock_timestamp()
         where id = v_ult.id;
      end if;
      return;
    end if;
  end if;

  insert into projeto_atividades (item_id, tipo, autor_id, acao, dados)
  values (p_item, 'log', v_autor, p_acao,
          jsonb_strip_nulls(jsonb_build_object('campo', p_campo, 'de', p_de, 'para', p_para, 'nome', p_nome)));
end $$;
revoke all on function proj_atividade_log(uuid, text, text, text, text, text) from public, anon, authenticated;

-- nome legível de uma pessoa (só nome/e-mail; nada além disso)
create or replace function proj_nome_pessoa(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(u.nome), ''), u.email) from usuarios u where u.id = p_id
$$;
revoke all on function proj_nome_pessoa(uuid) from public, anon, authenticated;

-- 4.2 Gatilho em projeto_itens. Lê SÓ colunas do item (nada de R$).
create or replace function projeto_itens_atividade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform proj_atividade_log(new.id, 'item_criado', null, null, null, new.nome);
    if new.parent_id is not null then
      perform proj_atividade_log(new.parent_id, 'subitem_criado', null, null, null, new.nome);
    end if;
    return null;
  end if;

  if tg_op = 'DELETE' then
    -- no cascade (pai excluído junto) o pai já não existe: nada a registrar
    if old.parent_id is not null and exists (select 1 from projeto_itens i where i.id = old.parent_id) then
      perform proj_atividade_log(old.parent_id, 'subitem_excluido', null, null, null, old.nome);
    end if;
    return null;
  end if;

  perform proj_atividade_log(new.id, 'nome_alterado', 'nome', old.nome, new.nome);
  perform proj_atividade_log(new.id, 'status_alterado', 'status', old.status, new.status);
  if new.responsavel_id is distinct from old.responsavel_id then
    perform proj_atividade_log(new.id, 'responsavel_alterado', 'responsavel',
                               proj_nome_pessoa(old.responsavel_id), proj_nome_pessoa(new.responsavel_id));
  end if;
  perform proj_atividade_log(new.id, 'prazo_alterado', 'prazo', old.prazo::text, new.prazo::text);
  perform proj_atividade_log(new.id, 'inicio_alterado', 'inicio', old.data_inicio::text, new.data_inicio::text);
  perform proj_atividade_log(new.id, 'horas_trabalhadas_alteradas', 'horas_realizadas',
                             trim_scale(old.horas_realizadas)::text, trim_scale(new.horas_realizadas)::text);
  perform proj_atividade_log(new.id, 'horas_estimadas_alteradas', 'horas_estimadas',
                             trim_scale(old.horas_estimadas)::text, trim_scale(new.horas_estimadas)::text);
  return null;
end $$;
revoke all on function projeto_itens_atividade() from public, anon, authenticated;

drop trigger if exists projeto_itens_9_atividade on projeto_itens;
create trigger projeto_itens_9_atividade after insert or update or delete on projeto_itens
  for each row execute function projeto_itens_atividade();

-- ───────── 5. RLS ─────────
alter table projeto_atividades enable row level security;

drop policy if exists "atividades: le" on projeto_atividades;
create policy "atividades: le" on projeto_atividades for select to authenticated
  using (proj_itens_pode_ver(projeto_id));

drop policy if exists "atividades: comenta" on projeto_atividades;
create policy "atividades: comenta" on projeto_atividades for insert to authenticated
  with check (tipo = 'comentario' and autor_id = proj_ator_id() and proj_itens_pode_gravar(projeto_id));

drop policy if exists "atividades: autor edita" on projeto_atividades;
create policy "atividades: autor edita" on projeto_atividades for update to authenticated
  using (tipo = 'comentario' and proj_itens_pode_gravar(projeto_id)
         and (autor_id = proj_ator_id() or (autor_id is null and coalesce(auth_is_empresa_master(), false))))
  with check (tipo = 'comentario' and proj_itens_pode_gravar(projeto_id));

drop policy if exists "atividades: autor ou master exclui" on projeto_atividades;
create policy "atividades: autor ou master exclui" on projeto_atividades for delete to authenticated
  using (tipo = 'comentario' and proj_itens_pode_gravar(projeto_id)
         and (autor_id = proj_ator_id() or coalesce(auth_is_empresa_master(), false)));

-- plano: escrita só com gestao_projetos (Business+), como nas outras tabelas
drop policy if exists "plano libera insert" on projeto_atividades;
drop policy if exists "plano libera update" on projeto_atividades;
drop policy if exists "plano libera delete" on projeto_atividades;
create policy "plano libera insert" on projeto_atividades as restrictive for insert to authenticated
  with check (empresa_libera(proj_empresa(projeto_id), 'gestao_projetos'));
create policy "plano libera update" on projeto_atividades as restrictive for update to authenticated
  using (empresa_libera(proj_empresa(projeto_id), 'gestao_projetos'))
  with check (empresa_libera(proj_empresa(projeto_id), 'gestao_projetos'));
create policy "plano libera delete" on projeto_atividades as restrictive for delete to authenticated
  using (empresa_libera(proj_empresa(projeto_id), 'gestao_projetos'));

-- ───────── 6. Grants ─────────
revoke all on projeto_atividades from anon;
revoke truncate, trigger, references on projeto_atividades from authenticated;
grant select, insert, update, delete on projeto_atividades to authenticated;

-- ───────── 7. Anotações antigas → um comentário "Anotação anterior" ─────────
-- Idempotente: só itens com texto de verdade e ainda sem comentário migrado.
-- A coluna projeto_itens.anotacoes NÃO é apagada (fica para uma migration de
-- limpeza futura); a interface deixa de ler e gravar nela.
create or replace function proj_migrar_anotacoes()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  insert into projeto_atividades (item_id, tipo, autor_id, corpo, dados)
  select i.id, 'comentario', null, i.anotacoes, '{"anotacao_anterior": true}'::jsonb
    from projeto_itens i
   where i.anotacoes is not null
     and jsonb_path_exists(i.anotacoes, '$.** ? (@.type == "text" && @.text like_regex "\\S")')
     and not exists (select 1 from projeto_atividades a
                      where a.item_id = i.id and a.tipo = 'comentario' and a.dados ? 'anotacao_anterior');
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function proj_migrar_anotacoes() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- resultado: quantas anotações viraram comentário nesta execução (rodar de
-- novo dá 0; o total migrado aparece no bloco 2 do teste)
select proj_migrar_anotacoes() as anotacoes_migradas_agora;
