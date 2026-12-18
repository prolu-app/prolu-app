// Cadastro (/cadastro e passo de perfil): validação dos campos e os dados que
// vão no signUp (options.data → auth.users.raw_user_meta_data, lidos depois
// por completar_cadastro, migration_072). Funções puras, testadas em
// scripts/testar_rotas_auth.mjs.

import { whatsappValido } from './telefone.js'
import { TERMOS_VERSAO } from '../content/legal.js'

export const NOME_MAX = 120
export const ESCRITORIO_MAX = 120
export const SENHA_MIN = 6
export const ORIGEM_MAX = 200
export const CHAVES_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']

const aparar = v => (typeof v === 'string' ? v.trim() : '')

// Cada validador devolve '' (ok) ou a mensagem curta do campo.
export const validar = {
  nome(v) {
    const s = aparar(v)
    if (!s) return 'Informe seu nome.'
    if (s.length > NOME_MAX) return `Use até ${NOME_MAX} caracteres.`
    return ''
  },
  email(v) {
    const s = aparar(v)
    if (!s) return 'Informe seu e-mail.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'Confira o e-mail.'
    return ''
  },
  senha(v) {
    if (!v) return 'Crie uma senha.'
    if (String(v).length < SENHA_MIN) return `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`
    return ''
  },
  // /redefinir-senha: repetir a nova senha (opcoes.senha = a primeira)
  senhaRepetida(v, { senha } = {}) {
    if (!v) return 'Repita a nova senha.'
    if (v !== senha) return 'As senhas não são iguais.'
    return ''
  },
  whatsapp(v, { obrigatorio = true } = {}) {
    if (!v) return obrigatorio ? 'Informe seu WhatsApp.' : ''
    if (!whatsappValido(v)) return 'Confira o DDD e o número.'
    return ''
  },
  termos(v) {
    return v ? '' : 'Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.'
  },
  escritorio(v) {
    const s = aparar(v)
    if (!s) return 'Qual o nome do seu escritório?'
    if (s.length > ESCRITORIO_MAX) return `Use até ${ESCRITORIO_MAX} caracteres.`
    return ''
  },
}

// { campo: mensagem } só com os campos com erro
export function errosDe(valores, campos, opcoes = {}) {
  const erros = {}
  for (const c of campos) {
    const msg = validar[c](valores[c], opcoes[c])
    if (msg) erros[c] = msg
  }
  return erros
}

const textoCurto = v => (typeof v === 'string' ? v.trim().slice(0, ORIGEM_MAX) : '')

// De onde a pessoa veio: utm_* da URL da página e document.referrer. Só texto,
// até 200 caracteres cada; chave ausente ou vazia fica de fora.
export function origemDoCadastro(search, referrer) {
  const p = new URLSearchParams(typeof search === 'string' ? search : '')
  const origem = {}
  for (const k of CHAVES_UTM) {
    const v = textoCurto(p.get(k))
    if (v) origem[k] = v
  }
  const ref = textoCurto(referrer)
  if (ref) origem.referrer = ref
  return origem
}

// options.data do signUp. origem só vai quando há algo nela.
export function dadosDoSignUp({ nome, whatsapp, search, referrer }) {
  const dados = {
    nome: aparar(nome).slice(0, NOME_MAX),
    whatsapp: whatsappValido(whatsapp) ? whatsapp : null,
    aceitou_termos: true,
    termos_versao: TERMOS_VERSAO,
  }
  const origem = origemDoCadastro(search, referrer)
  if (Object.keys(origem).length) dados.origem = origem
  return dados
}

// Passo de perfil: o que falta pedir a quem se cadastrou antes desta tela
// (metadata sem WhatsApp válido ou sem aceite). Com convite, só o nome.
export function camposDoPerfil({ metadata, comConvite }) {
  const meta = metadata && typeof metadata === 'object' ? metadata : {}
  if (comConvite) return { escritorio: false, whatsapp: false, termos: false }
  return {
    escritorio: true,
    whatsapp: !whatsappValido(meta.whatsapp),
    termos: meta.aceitou_termos !== true && meta.aceitou_termos !== 'true',
  }
}

// Argumentos de completar_cadastro (migration_072/073). p_aceite_no_perfil só
// vai quando o aceite dos termos foi dado agora, no passo de perfil de uma
// conta antiga (o servidor grava aceitou_termos_em = agora); no cadastro novo
// fica de fora (vale a data de criação da conta).
export function argsCompletarCadastro({ nome, empresaNome, whatsapp, aceiteNoPerfil = false }) {
  const args = {
    p_nome: nome,
    p_escritorio: empresaNome || null,
    p_whatsapp: whatsapp || null,
  }
  if (aceiteNoPerfil === true) args.p_aceite_no_perfil = true
  return args
}

// Resposta de completar_cadastro (json): { empresa_id, usuario_id, role,
// convite, ja_existia }. Só true/false contam; qualquer outra coisa vira null
// (o app então não escolhe destino e segue o fluxo de sempre).
export function resultadoCompletarCadastro(data) {
  let d = data
  if (typeof d === 'string') { try { d = JSON.parse(d) } catch { d = null } }
  const bool = (v) => (v === true || v === false ? v : null)
  return { convite: bool(d?.convite), jaExistia: bool(d?.ja_existia) }
}
