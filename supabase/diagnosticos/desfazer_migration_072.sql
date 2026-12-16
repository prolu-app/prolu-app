-- ════════════════════════════════════════════════════════════════
-- DESFAZER MIGRATION 072 — remove completar_cadastro e usuario_contato.
-- Rodar no SQL Editor.
--
-- ANTES: volte o front para a versão que grava direto em empresas/usuarios
-- (AuthContext.completeOnboarding sem a RPC). O front da 072 chama
-- completar_cadastro e, sem ela, ninguém conclui o cadastro.
--
-- ATENÇÃO: apagar usuario_contato apaga o WhatsApp e o aceite dos termos
-- gravados desde a 072. Se quiser guardar, exporte antes:
--   select uc.*, u.email from usuario_contato uc join usuarios u on u.id = uc.usuario_id;
--
-- Nada mais precisa voltar: a 072 não alterou policies, gatilhos nem colunas
-- de empresas, usuarios ou convites. Cadastros feitos pela função continuam
-- válidos (são as mesmas linhas que o INSERT direto criaria).
-- ════════════════════════════════════════════════════════════════

drop function if exists public.completar_cadastro(text, text, text);
drop function if exists public.cadastro_whatsapp_e164(text);
drop table if exists public.usuario_contato;

notify pgrst, 'reload schema';
