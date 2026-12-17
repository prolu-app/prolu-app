// Rotas de autenticação (/entrar, /cadastro, /recuperar-senha,
// /redefinir-senha, /termos, /privacidade): funções puras, sem React,
// testadas em scripts/testar_rotas_auth.mjs. O App.jsx só aplica a decisão.

export const ROTA_ENTRAR = '/entrar'
export const ROTA_CADASTRO = '/cadastro'
export const ROTA_RECUPERAR = '/recuperar-senha'
export const ROTA_REDEFINIR = '/redefinir-senha'
export const ROTAS_LEGAIS = ['/termos', '/privacidade']

// Aviso mostrado no /entrar quando o link do e-mail venceu (state da navegação)
export const AVISO_LINK_VENCIDO = 'link-vencido'

// '/entrar/' e '/Entrar' contam como '/entrar'
export function normalizarCaminho(pathname) {
  const p = String(pathname || '/').toLowerCase()
  return p.length > 1 ? p.replace(/\/+$/, '') || '/' : p
}

export function ehRotaLegal(pathname) {
  return ROTAS_LEGAIS.includes(normalizarCaminho(pathname))
}

const CONTROLE = /[\u0000-\u001F\u007F-\u009F]/
// telas de autenticação nunca são destino de ?volta=
const NAO_DESTINO = [ROTA_ENTRAR, ROTA_CADASTRO, ROTA_RECUPERAR, ROTA_REDEFINIR]

function caminhoInternoValido(s) {
  if (typeof s !== 'string' || s === '') return false
  if (CONTROLE.test(s)) return false
  if (s[0] !== '/') return false // também barra esquemas (http:, javascript:…)
  if (s[1] === '/') return false // //evil.com
  if (s.includes('\\')) return false // /\evil.com (navegador trata \ como /)
  if (NAO_DESTINO.includes(normalizarCaminho(s.split(/[?#]/)[0]))) return false
  return true
}

// ?volta= → destino seguro. Só caminho interno: começa com uma única "/",
// sem "//", sem "\", sem esquema, sem caractere de controle, antes E depois
// de decodificar; telas de autenticação não são destino. Senão → "/".
export function destinoSeguro(volta) {
  if (typeof volta !== 'string' || volta === '') return '/'
  let decodificado
  try { decodificado = decodeURIComponent(volta) } catch { return '/' }
  if (!caminhoInternoValido(volta) || !caminhoInternoValido(decodificado)) return '/'
  return volta
}

// ── retorno do e-mail (hash e query) ──
const CHAVES_ERRO = ['error', 'error_code', 'error_description']
// marcas do retorno do e-mail que nunca ficam no endereço depois de lidas
const CHAVES_RETORNO = [...CHAVES_ERRO, 'access_token', 'refresh_token', 'provider_token',
  'provider_refresh_token', 'expires_in', 'expires_at', 'token_type', 'type']

function paramsDe(hash, search) {
  const h = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  return { h, q, get: k => q.get(k) ?? h.get(k) } // a query vence, como no supabase-js
}

// O que o link do e-mail trouxe:
//   tipo: 'recovery' | 'signup' | 'invite' | 'magiclink' | … | null
//   temToken: há access_token/refresh_token para o Supabase processar
//   erro: null ou { codigo } (otp_expired, access_denied…); o texto técnico
//         (error_description) nunca vai para a tela
export function lerRetornoAuth(hash, search) {
  const p = paramsDe(hash, search)
  const temErro = CHAVES_ERRO.some(k => p.get(k) !== null)
  return {
    tipo: p.get('type') || null,
    temToken: p.get('access_token') !== null || p.get('refresh_token') !== null,
    erro: temErro ? { codigo: p.get('error_code') || p.get('error') || 'desconhecido' } : null,
  }
}

// O hash traz o retorno do e-mail (confirmação, convite, link mágico,
// recuperação)? Enquanto o Supabase processa, nada de redirecionar.
export function hashTemTokenAuth(hash) {
  const r = lerRetornoAuth(hash, '')
  return r.temToken || ['signup', 'invite', 'magiclink', 'recovery'].includes(r.tipo)
}

// Link de recuperação de senha (type=recovery com token)
export function ehLinkRecuperacao(hash, search) {
  const r = lerRetornoAuth(hash, search)
  return r.tipo === 'recovery' && r.temToken && !r.erro
}

// Endereço sem as marcas do retorno do e-mail (erro e, por garantia, token)
// e sem "#" vazio: para o replace depois de lido. O resto da query fica.
export function urlSemErro({ pathname, search, hash }) {
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  const h = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  for (const k of CHAVES_RETORNO) { q.delete(k); h.delete(k) }
  const qs = q.toString()
  const hs = h.toString()
  return `${pathname || '/'}${qs ? `?${qs}` : ''}${hs ? `#${hs}` : ''}`
}

function searchSemErro(search) {
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  for (const k of CHAVES_ERRO) q.delete(k)
  const qs = q.toString()
  return qs ? `?${qs}` : ''
}

// Endereço de /entrar guardando onde a pessoa estava (caminho + query)
export function urlEntrar(pathname, search = '') {
  const atual = `${pathname || '/'}${searchSemErro(search)}`
  if (atual === '/' || !caminhoInternoValido(atual)) return ROTA_ENTRAR
  return `${ROTA_ENTRAR}?volta=${encodeURIComponent(atual)}`
}

// Links entre /entrar, /cadastro e /recuperar-senha levam junto o ?volta= e
// os utm_* da tela atual.
const CHAVES_CONTEXTO = ['volta', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']
export function linkComContexto(rota, search) {
  const atual = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  const novo = new URLSearchParams()
  for (const k of CHAVES_CONTEXTO) {
    const v = atual.get(k)
    if (v) novo.set(k, v)
  }
  const qs = novo.toString()
  return qs ? `${rota}?${qs}` : rota
}

// ── "Enviar link" de novo só depois de 60 s ──
export const ESPERA_REENVIO_MS = 60000
// segundos que faltam (inteiro, arredondado para cima); 0 = pode enviar
export function segundosParaReenvio(enviadoEm, agora, espera = ESPERA_REENVIO_MS) {
  if (typeof enviadoEm !== 'number' || !Number.isFinite(enviadoEm)) return 0
  const falta = enviadoEm + espera - agora
  if (falta <= 0) return 0
  return Math.min(Math.ceil(espera / 1000), Math.ceil(falta / 1000))
}

// O que o App mostra, pelo estado da sessão e pela URL:
//   { tipo: 'esperar' }                  sessão carregando ou token do e-mail sendo processado
//   { tipo: 'redefinir' }                nova senha (recuperação pendente, ou /redefinir-senha)
//   { tipo: 'perfil' }                   logado sem cadastro: passo de perfil em qualquer URL
//   { tipo: 'entrar', aviso? } / { tipo: 'cadastro' } / { tipo: 'recuperar' }   telas públicas
//   { tipo: 'redirecionar', para, aviso? }   Navigate replace (aviso vai no state)
//   { tipo: 'app' }                      rotas do app
// usuario: null (sem sessão) ou { needsOnboarding }
// tokenPendente: o hash ainda traz token e o prazo de espera não acabou
// recuperacao: link de recuperação aberto e senha nova ainda não definida
//              (nunca abre o app nesse estado)
// erroLink: o link do e-mail veio com erro (vencido, já usado)
export function decidirRotaAuth({
  pathname, search = '', carregando, usuario, tokenPendente = false, recuperacao = false, erroLink = false,
}) {
  if (carregando) return { tipo: 'esperar' }
  const caminho = normalizarCaminho(pathname)

  if (recuperacao) {
    if (usuario) return { tipo: 'redefinir' }
    if (tokenPendente) return { tipo: 'esperar' }
    return { tipo: 'redefinir' } // a tela espera a sessão e avisa se o link venceu
  }
  if (usuario) {
    if (usuario.needsOnboarding) return { tipo: 'perfil' }
    // senha já trocada (ou nada a trocar): segue para o app
    if (caminho === ROTA_REDEFINIR) return { tipo: 'redirecionar', para: '/' }
    if (caminho === ROTA_ENTRAR || caminho === ROTA_CADASTRO || caminho === ROTA_RECUPERAR) {
      const volta = new URLSearchParams(search || '').get('volta')
      return { tipo: 'redirecionar', para: destinoSeguro(volta) }
    }
    return { tipo: 'app' }
  }

  if (tokenPendente) return { tipo: 'esperar' }
  // aberto direto, link vencido ou já usado: a própria tela explica
  if (caminho === ROTA_REDEFINIR) return { tipo: 'redefinir' }
  if (erroLink) {
    if (caminho === ROTA_ENTRAR) return { tipo: 'entrar', aviso: AVISO_LINK_VENCIDO }
    return { tipo: 'redirecionar', para: urlEntrar(pathname, search), aviso: AVISO_LINK_VENCIDO }
  }
  if (caminho === ROTA_ENTRAR) return { tipo: 'entrar' }
  if (caminho === ROTA_CADASTRO) return { tipo: 'cadastro' }
  if (caminho === ROTA_RECUPERAR) return { tipo: 'recuperar' }
  return { tipo: 'redirecionar', para: urlEntrar(pathname, search) }
}
