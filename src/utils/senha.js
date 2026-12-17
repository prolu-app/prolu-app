// "Esqueci a senha" (/recuperar-senha) e nova senha (/redefinir-senha):
// funções puras, testadas em scripts/testar_recuperar_senha.mjs.

import { errosDe } from './cadastro.js'
import { SENHA_TEXTOS } from '../content/cadastro.js'

export { ESPERA_REENVIO_MS, segundosParaReenvio } from './rotasAuth.js'

// Erros dos dois campos de /redefinir-senha (mesma regra de senha do cadastro)
// { senha?, senhaRepetida? } só com os campos com erro
export function errosNovaSenha({ senha, repetir }) {
  return errosDe({ senha, senhaRepetida: repetir }, ['senha', 'senhaRepetida'], { senhaRepetida: { senha } })
}

// Erro do updateUser({ password }) → mensagem amigável, sem o texto técnico.
// O Supabase usa error.code ('same_password', 'weak_password'); versões
// antigas só trazem a mensagem em inglês.
export function mensagemErroNovaSenha(error) {
  if (!error) return ''
  const codigo = String(error.code || '')
  const msg = String(error.message || '').toLowerCase()
  if (codigo === 'same_password' || msg.includes('different from the old password')) return SENHA_TEXTOS.redefinirMesmaSenha
  if (codigo === 'weak_password' || msg.includes('password should') || msg.includes('weak')) return SENHA_TEXTOS.redefinirFraca
  return SENHA_TEXTOS.redefinirErro
}

// Resposta do resetPasswordForEmail → o que mostrar. Sem erro, a mesma frase
// exista a conta ou não (o Supabase também não diz). Erro (rede, limite de
// envios) → frase amigável; nunca o texto técnico nem se o e-mail existe.
export function resultadoEnvioLink(error) {
  return error
    ? { ok: false, mensagem: SENHA_TEXTOS.recuperarErro }
    : { ok: true, mensagem: SENHA_TEXTOS.recuperarEnviado }
}
