// Rotas de autenticação (/entrar, /cadastro, /termos, /privacidade): funções
// puras, sem React, testadas em scripts/testar_rotas_auth.mjs. O App.jsx só
// aplica a decisão.

export const ROTA_ENTRAR = '/entrar'
export const ROTA_CADASTRO = '/cadastro'
export const ROTAS_LEGAIS = ['/termos', '/privacidade']

// '/entrar/' e '/Entrar' contam como '/entrar'
export function normalizarCaminho(pathname) {
  const p = String(pathname || '/').toLowerCase()
  return p.length > 1 ? p.replace(/\/+$/, '') || '/' : p
}

export function ehRotaLegal(pathname) {
  return ROTAS_LEGAIS.includes(normalizarCaminho(pathname))
}

const CONTROLE = /[\u0000-\u001F\u007F-\u009F]/

function caminhoInternoValido(s) {
  if (typeof s !== 'string' || s === '') return false
  if (CONTROLE.test(s)) return false
  if (s[0] !== '/') return false // também barra esquemas (http:, javascript:…)
  if (s[1] === '/') return false // //evil.com
  if (s.includes('\\')) return false // /\evil.com (navegador trata \ como /)
  const caminho = normalizarCaminho(s.split(/[?#]/)[0])
  if (caminho === ROTA_ENTRAR || caminho === ROTA_CADASTRO) return false
  return true
}

// ?volta= → destino seguro. Só caminho interno: começa com uma única "/",
// sem "//", sem "\", sem esquema, sem caractere de controle, antes E depois
// de decodificar; /entrar e /cadastro não são destino. Qualquer outra coisa → "/".
export function destinoSeguro(volta) {
  if (typeof volta !== 'string' || volta === '') return '/'
  let decodificado
  try { decodificado = decodeURIComponent(volta) } catch { return '/' }
  if (!caminhoInternoValido(volta) || !caminhoInternoValido(decodificado)) return '/'
  return volta
}

// Endereço de /entrar guardando onde a pessoa estava (caminho + query)
export function urlEntrar(pathname, search = '') {
  const atual = `${pathname || '/'}${search || ''}`
  if (atual === '/' || !caminhoInternoValido(atual)) return ROTA_ENTRAR
  return `${ROTA_ENTRAR}?volta=${encodeURIComponent(atual)}`
}

// O hash traz o retorno do e-mail (confirmação, convite, link mágico)?
// Enquanto o Supabase processa, nada de redirecionar.
export function hashTemTokenAuth(hash) {
  const h = String(hash || '').replace(/^#/, '')
  if (!h) return false
  const p = new URLSearchParams(h)
  return p.has('access_token') || p.has('refresh_token') || ['signup', 'invite', 'magiclink', 'recovery'].includes(p.get('type'))
}

// O que o App mostra, pelo estado da sessão e pela URL:
//   { tipo: 'esperar' }                  sessão carregando ou token do e-mail sendo processado
//   { tipo: 'perfil' }                   logado sem cadastro: passo de perfil em qualquer URL
//   { tipo: 'entrar' } / { tipo: 'cadastro' }   telas públicas
//   { tipo: 'redirecionar', para }       Navigate replace
//   { tipo: 'app' }                      rotas do app
// usuario: null (sem sessão) ou { needsOnboarding }
// tokenPendente: o hash ainda traz token e o prazo de espera não acabou
export function decidirRotaAuth({ pathname, search = '', carregando, usuario, tokenPendente = false }) {
  if (carregando) return { tipo: 'esperar' }
  const caminho = normalizarCaminho(pathname)
  const ehEntrar = caminho === ROTA_ENTRAR
  const ehCadastro = caminho === ROTA_CADASTRO

  if (usuario) {
    if (usuario.needsOnboarding) return { tipo: 'perfil' }
    if (ehEntrar || ehCadastro) {
      const volta = new URLSearchParams(search || '').get('volta')
      return { tipo: 'redirecionar', para: destinoSeguro(volta) }
    }
    return { tipo: 'app' }
  }

  if (tokenPendente) return { tipo: 'esperar' }
  if (ehEntrar) return { tipo: 'entrar' }
  if (ehCadastro) return { tipo: 'cadastro' }
  return { tipo: 'redirecionar', para: urlEntrar(pathname, search) }
}
