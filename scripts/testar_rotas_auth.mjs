// Testes das rotas de autenticação e do cadastro novo (/entrar, /cadastro,
// /termos, /privacidade), sem navegador e sem dependência nova:
//
//   node scripts/testar_rotas_auth.mjs
//
// Confere as funções puras (utils/rotasAuth.js, utils/cadastro.js,
// utils/telefone.js): ?volta= seguro, decisão de redirecionamento (sessão
// carregando, hash de confirmação, perfil pendente), options.data do signUp
// (limites, só texto, sem utm quando não há), regra do WhatsApp igual à do
// servidor (migration_072) e o que o passo de perfil pede. Também lê App.jsx,
// Login.jsx, Onboarding.jsx, AceitarConvite.jsx, AuthContext.jsx, os textos
// de src/content e o CSS do cadastro.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const importar = (arq) => import(pathToFileURL(path.join(raiz, arq)).href)
const r = await importar('src/utils/rotasAuth.js')
const cad = await importar('src/utils/cadastro.js')
const tel = await importar('src/utils/telefone.js')
const legal = await importar('src/content/legal.js')
const textos = await importar('src/content/cadastro.js')

let falhas = 0
let total = 0
function confere(nome, ok, detalhe) {
  total++
  if (ok) return
  falhas++
  console.log(`FALHOU  ${nome}${detalhe !== undefined ? `\n        ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`)
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const ler = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8')
const semComentarios = (arq) => ler(arq)
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')

// ── ?volta= ──
{
  const casos = [
    ['//evil.com', '/'],
    ['https://evil.com', '/'],
    ['http://evil.com/crm', '/'],
    ['/\\evil.com', '/'],
    ['\\\\evil.com', '/'],
    ['javascript:alert(1)', '/'],
    ['JavaScript:alert(1)', '/'],
    ['%2F%2Fevil.com', '/'],
    ['/%2F%2Fevil.com', '/'],
    ['%2Fcrm', '/'],
    ['/%5Cevil.com', '/'],
    ['/%2Fevil.com', '/'],
    ['/\t/evil.com', '/'],
    ['/\n/evil.com', '/'],
    ['/%09/evil.com', '/'],
    ['/%00', '/'],
    [' /crm', '/'],
    ['crm', '/'],
    ['/%E0%A4%A', '/'],
    ['/entrar', '/'],
    ['/entrar?volta=/crm', '/'],
    ['/Entrar/', '/'],
    ['/cadastro', '/'],
    ['/cadastro#x', '/'],
    ['', '/'],
    [null, '/'],
    [undefined, '/'],
    [123, '/'],
    ['/', '/'],
    ['/crm', '/crm'],
    ['/crm?x=1', '/crm?x=1'],
    ['/projetos/abc/itens/def?aba=horas', '/projetos/abc/itens/def?aba=horas'],
    ['/precificacao/valor-hora', '/precificacao/valor-hora'],
    ['/entrar-agora', '/entrar-agora'],
  ]
  for (const [entrada, esperado] of casos) {
    const saida = r.destinoSeguro(entrada)
    confere(`volta: ${JSON.stringify(entrada)} → ${esperado}`, saida === esperado, saida)
  }
  // o que App.jsx recebe: URLSearchParams já decodifica uma vez
  const daUrl = (qs) => r.destinoSeguro(new URLSearchParams(qs).get('volta'))
  confere('volta pela URL: ?volta=%2F%2Fevil.com → /', daUrl('volta=%2F%2Fevil.com') === '/')
  confere('volta pela URL: ?volta=%252F%252Fevil.com → /', daUrl('volta=%252F%252Fevil.com') === '/')
  confere('volta pela URL: ?volta=%2Fcrm%3Fx%3D1 → /crm?x=1', daUrl('volta=%2Fcrm%3Fx%3D1') === '/crm?x=1')
  confere('volta pela URL: sem volta → /', daUrl('') === '/')
}

// ── /entrar?volta= montado a partir da URL atual ──
{
  confere('urlEntrar: raiz → /entrar (sem volta)', r.urlEntrar('/', '') === '/entrar')
  confere('urlEntrar: guarda caminho e query', r.urlEntrar('/crm', '?open=1') === '/entrar?volta=%2Fcrm%3Fopen%3D1')
  const ida = r.urlEntrar('/projetos/1', '?aba=x&y=2')
  confere('urlEntrar: ida e volta dá o mesmo caminho', r.destinoSeguro(new URLSearchParams(ida.split('?')[1]).get('volta')) === '/projetos/1?aba=x&y=2', ida)
  confere('urlEntrar: caminho estranho não vira volta', r.urlEntrar('//evil.com', '') === '/entrar')
}

// ── hash do e-mail ──
{
  confere('hash: access_token', r.hashTemTokenAuth('#access_token=abc&expires_in=3600&refresh_token=x&token_type=bearer&type=signup'))
  confere('hash: type=invite', r.hashTemTokenAuth('#type=invite'))
  confere('hash: type=signup sem #', r.hashTemTokenAuth('type=signup'))
  confere('hash: vazio', !r.hashTemTokenAuth('') && !r.hashTemTokenAuth('#') && !r.hashTemTokenAuth(undefined))
  confere('hash: âncora comum não conta', !r.hashTemTokenAuth('#secao-2'))
  confere('hash: erro do Supabase não segura a tela', !r.hashTemTokenAuth('#error=access_denied&error_code=otp_expired'))
}

// ── decisão de rota ──
{
  const d = (o) => r.decidirRotaAuth({ search: '', carregando: false, usuario: null, tokenPendente: false, ...o })
  const semSessao = null
  const comPerfil = { needsOnboarding: false }
  const semPerfil = { needsOnboarding: true }

  confere('carregando: espera (sem redirecionar)', d({ pathname: '/crm', carregando: true }).tipo === 'esperar')
  confere('carregando com sessão: espera', d({ pathname: '/', carregando: true, usuario: comPerfil }).tipo === 'esperar')
  confere('hash de confirmação sem sessão ainda: espera', d({ pathname: '/', tokenPendente: true }).tipo === 'esperar')
  confere('hash de confirmação em /crm: espera', d({ pathname: '/crm', tokenPendente: true }).tipo === 'esperar')
  confere('hash processado → perfil (qualquer URL)', d({ pathname: '/', tokenPendente: true, usuario: semPerfil }).tipo === 'perfil')
  confere('sem sessão em /: vai para /entrar', igual(d({ pathname: '/' }), { tipo: 'redirecionar', para: '/entrar' }))
  confere('sem sessão em /crm?open=1: /entrar?volta=', igual(d({ pathname: '/crm', search: '?open=1' }), { tipo: 'redirecionar', para: '/entrar?volta=%2Fcrm%3Fopen%3D1' }))
  confere('sem sessão em /entrar: tela de entrar', d({ pathname: '/entrar' }).tipo === 'entrar')
  confere('sem sessão em /entrar/: tela de entrar', d({ pathname: '/entrar/' }).tipo === 'entrar')
  confere('sem sessão em /cadastro: tela de cadastro', d({ pathname: '/cadastro', search: '?utm_source=ig' }).tipo === 'cadastro')
  confere('perfil pendente em /crm: perfil', d({ pathname: '/crm', usuario: semPerfil }).tipo === 'perfil')
  confere('perfil pendente em /entrar: perfil', d({ pathname: '/entrar', usuario: semPerfil }).tipo === 'perfil')
  confere('perfil pendente em /cadastro: perfil', d({ pathname: '/cadastro', usuario: semPerfil }).tipo === 'perfil')
  confere('logado em /entrar: vai para /', igual(d({ pathname: '/entrar', usuario: comPerfil }), { tipo: 'redirecionar', para: '/' }))
  confere('logado em /cadastro: vai para /', igual(d({ pathname: '/cadastro', usuario: comPerfil }), { tipo: 'redirecionar', para: '/' }))
  confere('pós-login: ?volta= válido', igual(d({ pathname: '/entrar', search: '?volta=%2Fcrm%3Fx%3D1', usuario: comPerfil }), { tipo: 'redirecionar', para: '/crm?x=1' }))
  confere('pós-login: ?volta= externo vira /', igual(d({ pathname: '/entrar', search: '?volta=https%3A%2F%2Fevil.com', usuario: comPerfil }), { tipo: 'redirecionar', para: '/' }))
  confere('pós-login: ?volta=/entrar vira /', igual(d({ pathname: '/entrar', search: '?volta=%2Fentrar', usuario: comPerfil }), { tipo: 'redirecionar', para: '/' }))
  confere('logado no app: segue', d({ pathname: '/crm', usuario: comPerfil }).tipo === 'app')
  confere('logado na raiz: segue (admin vai para /admin pela rota index)', d({ pathname: '/', usuario: comPerfil }).tipo === 'app')
  confere('rotas legais reconhecidas', r.ehRotaLegal('/termos') && r.ehRotaLegal('/privacidade/') && !r.ehRotaLegal('/termos-x'))
  confere('sem sessão nunca cai em "app"', ['/', '/crm', '/admin', '/configuracoes'].every(p => d({ pathname: p }).tipo !== 'app'), semSessao)
}

// ── options.data do signUp ──
{
  const base = { nome: '  Ana Souza  ', whatsapp: '+5543999998888', search: '', referrer: '' }
  const d0 = cad.dadosDoSignUp(base)
  confere('signUp: dados básicos', igual(d0, { nome: 'Ana Souza', whatsapp: '+5543999998888', aceitou_termos: true, termos_versao: '2026-12' }), d0)
  confere('signUp: sem utm nem referrer → sem origem', !('origem' in d0))
  const d1 = cad.dadosDoSignUp({ ...base, search: '?utm_source=instagram&utm_medium=bio&utm_campaign=dez&utm_content=a&utm_term=b&outro=x', referrer: 'https://instagram.com/' })
  confere('signUp: utm e referrer em origem (e só eles)', igual(d1.origem, { utm_source: 'instagram', utm_medium: 'bio', utm_campaign: 'dez', utm_content: 'a', utm_term: 'b', referrer: 'https://instagram.com/' }), d1.origem)
  const longo = 'x'.repeat(500)
  const d2 = cad.dadosDoSignUp({ ...base, search: `?utm_source=${longo}`, referrer: longo })
  confere('signUp: origem corta em 200 caracteres', d2.origem.utm_source.length === 200 && d2.origem.referrer.length === 200)
  const d3 = cad.dadosDoSignUp({ ...base, search: '?utm_source=&utm_medium=%20%20', referrer: 42 })
  confere('signUp: vazio ou não texto fica de fora', !('origem' in d3), d3)
  const d4 = cad.dadosDoSignUp({ ...base, nome: 'n'.repeat(300) })
  confere('signUp: nome até 120', d4.nome.length === 120)
  confere('signUp: WhatsApp inválido não vai', cad.dadosDoSignUp({ ...base, whatsapp: '+55439999' }).whatsapp === null)
  confere('signUp: só texto, booleano e null nos valores', Object.values(d1).every(v => ['string', 'boolean'].includes(typeof v) || v === null || (typeof v === 'object' && Object.values(v).every(x => typeof x === 'string'))))
  confere('signUp: versão dos termos vem de content/legal.js', d0.termos_versao === legal.TERMOS_VERSAO && legal.TERMOS_VERSAO === '2026-12')
  confere('signUp: search com utm repetido pega o primeiro', cad.origemDoCadastro('?utm_source=a&utm_source=b', '').utm_source === 'a')
}

// ── WhatsApp: mesma regra do servidor ──
{
  const validos = ['+5543999998888', '+554333334444', '+14155550100', '+351912345678', '+447911123456']
  const invalidos = ['', null, undefined, '5543999998888', '+55439999', '+55439999988887', '+5543', '+1415555', '+1234567890123456', 'abc', '+55 43 99999-8888', 5543999998888]
  confere('whatsapp: válidos', validos.every(tel.whatsappValido), validos.filter(v => !tel.whatsappValido(v)))
  confere('whatsapp: inválidos', invalidos.every(v => !tel.whatsappValido(v)), invalidos.filter(v => tel.whatsappValido(v)))
  const sql = ler('supabase/migration_072_completar_cadastro.sql')
  confere('whatsapp: as duas regras do servidor estão na migration_072', sql.includes("v ~ '^\\+55[0-9]{10,11}$'") && sql.includes("(v ~ '^\\+[0-9]{11,15}$' and v !~ '^\\+55')"))
  confere('whatsapp: obrigatório no cadastro', cad.validar.whatsapp('') !== '' && cad.validar.whatsapp('', { obrigatorio: false }) === '')
  confere('whatsapp: erro curto para número inválido', cad.validar.whatsapp('+55439') === 'Confira o DDD e o número.')
}

// ── validação dos campos ──
{
  const v = cad.validar
  confere('nome: vazio e só espaços', v.nome('') && v.nome('   ') && !v.nome('Ana'))
  confere('nome: 120 ok, 121 não', !v.nome('a'.repeat(120)) && v.nome('a'.repeat(121)))
  confere('e-mail: formato', v.email('') && v.email('ana') && v.email('ana@x') && !v.email('ana@x.com') && !v.email(' ana@x.com '))
  confere('senha: mínimo 6 (mensagem de sempre)', v.senha('12345') === 'A senha precisa ter pelo menos 6 caracteres.' && !v.senha('123456'))
  confere('termos: obrigatório', v.termos(false) && !v.termos(true))
  confere('escritório: obrigatório (mensagem de sempre)', v.escritorio(' ') === 'Qual o nome do seu escritório?' && !v.escritorio('Estúdio'))
  const e = cad.errosDe({ nome: '', email: 'a@b.co', senha: '1', whatsapp: '', termos: false }, ['nome', 'email', 'senha', 'whatsapp', 'termos'])
  confere('errosDe: só os campos com erro', igual(Object.keys(e), ['nome', 'senha', 'whatsapp', 'termos']), e)
}

// ── passo de perfil ──
{
  const p = cad.camposDoPerfil
  confere('perfil: cadastro novo (com tudo nos metadados) pede só escritório',
    igual(p({ metadata: { nome: 'Ana', whatsapp: '+5543999998888', aceitou_termos: true }, comConvite: false }), { escritorio: true, whatsapp: false, termos: false }))
  confere('perfil: cadastro antigo pede escritório, WhatsApp e termos',
    igual(p({ metadata: {}, comConvite: false }), { escritorio: true, whatsapp: true, termos: true }))
  confere('perfil: WhatsApp inválido nos metadados é pedido de novo',
    p({ metadata: { whatsapp: 'abc', aceitou_termos: true }, comConvite: false }).whatsapp === true)
  confere('perfil: com convite, só o nome', igual(p({ metadata: {}, comConvite: true }), { escritorio: false, whatsapp: false, termos: false }))
  confere('perfil: metadata ausente não quebra', igual(p({ metadata: null, comConvite: false }), { escritorio: true, whatsapp: true, termos: true }))
}

// ── telas (leitura do código) ──
{
  const app = semComentarios('src/App.jsx')
  const login = semComentarios('src/screens/Login.jsx')
  const onb = semComentarios('src/screens/Onboarding.jsx')
  const aceitar = semComentarios('src/screens/AceitarConvite.jsx')
  const auth = semComentarios('src/contexts/AuthContext.jsx')
  const css = ler('src/screens/Cadastro.css')
  const telefone = ler('src/components/FormTelefoneField.jsx')

  confere('App: sem o useState showOnboarding', !/showOnboarding|onCreateAccount/.test(app))
  confere('App: decide pela função pura', /decidirRotaAuth\(\{/.test(app) && app.includes('<Navigate to={rota.para} replace'))
  const primeiroUso = app.indexOf("if (rota.tipo === 'esperar')")
  confere('App: /aceitar-convite desviado antes da decisão', app.includes("if (location.pathname === '/aceitar-convite') return") && app.indexOf("if (location.pathname === '/aceitar-convite') return") < primeiroUso)
  confere('App: /termos e /privacidade públicas, antes da decisão', app.includes('if (ehRotaLegal(location.pathname)) return') && app.indexOf('if (ehRotaLegal(location.pathname)) return') < primeiroUso)
  confere('App: desvios fora da decisão (usaDecisao)', /usaDecisao = !ehDominioCurto\(\) && location\.pathname !== '\/aceitar-convite'\s*&& !ehRotaLegal\(location\.pathname\) && !location\.pathname\.startsWith\('\/e\/'\)/.test(app))
  confere('App: perfil em qualquer URL com o usuário da sessão', /rota\.tipo === 'perfil'\) return[^\n]*<Onboarding key="perfil" initialUser=\{user\} \/>/.test(app))
  confere('Login: título "Entrar", autocomplete e link para /cadastro', /className="login-title">Entrar</.test(login) && /autoComplete="email"/.test(login) && /autoComplete="current-password"/.test(login) && /Criar conta grátis/.test(login))
  confere('Login: mensagens de erro de sempre', /'Preencha e-mail e senha\.'/.test(login) && /'Não foi possível entrar\. Confira seus dados\.'/.test(login))
  confere('Login: link "Esqueci a senha" para /recuperar-senha', login.includes('<Link to={linkRecuperar}>{SENHA_TEXTOS.esqueci}</Link>') && login.includes('linkComContexto(ROTA_RECUPERAR, location.search)'))
  confere('Login/Onboarding/AceitarConvite: sem href="/" (navegação do router)', ![login, onb, aceitar].some(s => /href="\/"/.test(s)) && /<Link to="\/entrar">/.test(aceitar))
  confere('cadastro: autocomplete name, email, new-password, tel', /autoComplete="name"/.test(onb) && /autoComplete="email"/.test(onb) && /autoComplete="new-password"/.test(onb) && /autoComplete="tel"/.test(telefone))
  confere('cadastro: termos desmarcados por padrão', /termos: false \}\)/.test(onb))
  confere('cadastro: links dos termos em aba nova com noopener', /href="\/termos" target="_blank" rel="noopener"/.test(onb) && /href="\/privacidade" target="_blank" rel="noopener"/.test(onb))
  confere('cadastro: botão "Criar conta" nunca desabilitado por campo faltando', /disabled=\{busy\}/.test(onb) && !/disabled=\{!/.test(onb) && textos.CADASTRO_TEXTOS.botao === 'Criar conta')
  confere('cadastro: signUp com options.data, sem emailRedirectTo', /options: \{ data: dados \}/.test(auth) && !/emailRedirectTo/.test(auth + onb))
  confere('cadastro: "Quase lá" sem remetente/assunto antigos', !/noreply@mail\.app\.supabase\.io|Confirm your email/.test(onb) && /caixa de spam/.test(onb) && /resendConfirmation\(email\)/.test(onb))
  confere('perfil: grava metadados antes da RPC e passa p_whatsapp', /salvarDadosCadastro\(novos\)/.test(onb) && onb.indexOf('salvarDadosCadastro(novos)') < onb.indexOf('completeOnboarding({') && auth.includes('argsCompletarCadastro({ nome, empresaNome, whatsapp, aceiteNoPerfil })'))
  confere('perfil: aceite dado agora vai como p_aceite_no_perfil (migration_073)', onb.includes('aceiteNoPerfil: !!campos.termos,'))
  confere('cadastro novo não passa aceiteNoPerfil', (onb.match(/aceiteNoPerfil/g) || []).length === 1)
  confere('telefone: o formulário público continua com prolu-form', /prefixo = 'prolu-form'/.test(telefone) && /prefixo: p = 'prolu-form'/.test(telefone))
  confere('telefone: o cadastro usa estilo próprio (cad-tel), sem prolu-form', /prefixo="cad-tel"/.test(onb) && !/prolu-form|--pf-/.test(css))
  confere('CSS do cadastro: duas colunas a partir de 900 px, celular em uma', /grid-template-columns: minmax\(0, 1fr\) minmax\(0, 440px\)/.test(css) && /@media \(max-width: 899px\)/.test(css))
  confere('CSS do cadastro: alvos de 44 px e movimento reduzido', /min-height: 44px/.test(css) && /prefers-reduced-motion: reduce/.test(css))
  confere('CSS do cadastro: foco visível', /:focus-visible/.test(css))
}

// ── textos ──
{
  const t = textos.CADASTRO_TEXTOS
  confere('textos: título e subtítulo', t.titulo === 'Crie sua conta grátis' && t.subtitulo === 'Ferramentas e treinamentos gratuitos para receber mais pedidos de orçamento e fechar mais projetos.')
  confere('textos: frase antiga do subtítulo saiu (inclusive do celular)', !/calculadora de valor-hora/.test(JSON.stringify(t)))
  confere('textos: apoio do WhatsApp igual', t.whatsappApoio === 'Usamos seu WhatsApp para falar sobre a sua conta e sobre o Prolu. Você pode pedir para parar a qualquer momento.')
  confere('textos: 3 benefícios com ícone, título e frase', t.beneficios.length === 3 && t.beneficios.every(b => b.icone && b.titulo && b.texto))
  confere('textos: grátis sem cartão', t.gratis === 'Grátis. Sem cartão de crédito.')
  const todos = JSON.stringify(t) + JSON.stringify(legal.TERMOS) + JSON.stringify(legal.PRIVACIDADE)
  confere('textos: nenhum travessão', !/[—–]/.test(todos))
  confere('legal: versão e data de atualização', legal.TERMOS.versao === '2026-12' && /^\d{4}-\d{2}-\d{2}$/.test(legal.TERMOS.atualizadoEm) && legal.PRIVACIDADE.versao === '2026-12')
  confere('legal: sem o texto provisório', !/Documento em elaboração/.test(todos))
  confere('legal: data 2026-12-16 (página mostra por extenso)', legal.LEGAL_ATUALIZADO_EM === '2026-12-16' && ler('src/screens/Legal.jsx').includes('dataPorExtenso(doc.atualizadoEm)') && /de dezembro de/.test(ler('src/screens/Legal.jsx')))
  const numeradas = (doc, n) => doc.secoes.length === n && doc.secoes.every((s, i) => s.titulo.startsWith(`${i + 1}. `))
  confere('legal: Termos com 13 seções numeradas', numeradas(legal.TERMOS, 13))
  confere('legal: Privacidade com 11 seções numeradas', numeradas(legal.PRIVACIDADE, 11))
  const blocosOk = (doc) => doc.secoes.every(s => s.conteudo.length && s.conteudo.every(b => (typeof b === 'string' && b.trim()) || (Array.isArray(b.lista) && b.lista.length && b.lista.every(x => typeof x === 'string' && x.trim()))))
  confere('legal: blocos são parágrafos ou listas', blocosOk(legal.TERMOS) && blocosOk(legal.PRIVACIDADE))
  const listas = (doc) => doc.secoes.map(s => s.conteudo.filter(b => b.lista).map(b => b.lista.length)).flat()
  confere('legal: listas dos Termos (seção 5, 4 itens)', JSON.stringify(listas(legal.TERMOS)) === '[4]')
  confere('legal: listas da Privacidade (8, 5 e 4 itens)', JSON.stringify(listas(legal.PRIVACIDADE)) === '[8,5,4]')
  confere('legal: dados da empresa e contato', todos.includes('CNPJ 55.590.807/0001-13') && todos.includes('contato@prolu.com.br') && todos.includes('comarca de Londrina, PR'))
  confere('legal: sede só com cidade e estado, nos dois documentos', JSON.stringify(legal.TERMOS.secoes[0]).includes('com sede em Londrina, PR. Contato') && JSON.stringify(legal.PRIVACIDADE.secoes[0]).includes('com sede em Londrina, PR, é a controladora'))
  confere('legal: sem rua, número, bairro ou CEP', !/Rua |Quadra|Lote|Residencial|CEP|\d{2}\.\d{3}-\d{3}/.test(todos))
  confere('legal: a página renderiza listas', ler('src/screens/Legal.jsx').includes('<ul key={j}>{b.lista.map'))
  const telas = ['src/screens/Login.jsx', 'src/screens/Onboarding.jsx', 'src/screens/Legal.jsx'].map(semComentarios).join('\n')
  confere('telas: nenhum travessão em texto visível', !/[—–]/.test(telas))
}

// ── completar_cadastro e migration_073 ──
{
  const a = cad.argsCompletarCadastro
  confere('RPC: cadastro novo sem p_aceite_no_perfil (app no ar e banco sem a 073 seguem iguais)',
    igual(a({ nome: 'Ana', empresaNome: 'Estúdio', whatsapp: '+5543999998888' }), { p_nome: 'Ana', p_escritorio: 'Estúdio', p_whatsapp: '+5543999998888' }))
  confere('RPC: convite sem escritório e sem WhatsApp → null', igual(a({ nome: 'Ana', empresaNome: '', whatsapp: undefined }), { p_nome: 'Ana', p_escritorio: null, p_whatsapp: null }))
  confere('RPC: aceite no perfil → p_aceite_no_perfil true', a({ nome: 'Ana', empresaNome: 'E', aceiteNoPerfil: true }).p_aceite_no_perfil === true)
  confere('RPC: aceiteNoPerfil false ou não booleano não vai', !('p_aceite_no_perfil' in a({ nome: 'Ana', aceiteNoPerfil: false })) && !('p_aceite_no_perfil' in a({ nome: 'Ana', aceiteNoPerfil: 'sim' })))
  const m073 = ler('supabase/migration_073_fecha_inserts_cadastro.sql')
  const slugMod = await importar('src/utils/slug.js')
  const bloco = m073.slice(m073.indexOf('create or replace function slug_reservado'))
  const lista = [...bloco.slice(bloco.indexOf('array['), bloco.indexOf('])')).matchAll(/'([a-z0-9-]+)'/g)].map(m => m[1])
  confere('slug: lista do banco (073) igual à do app', igual([...lista].sort(), [...slugMod.SLUGS_RESERVADOS].sort()), { banco: lista.length, app: slugMod.SLUGS_RESERVADOS.length })
  const m041 = ler('supabase/migration_041_minha_pagina.sql')
  const b41 = m041.slice(m041.indexOf('create or replace function slug_reservado'))
  const antigos = [...b41.slice(b41.indexOf('array['), b41.indexOf('])')).matchAll(/'([a-z0-9-]+)'/g)].map(m => m[1])
  confere('slug: 073 mantém todos os da 041 e soma brand, recuperar-senha e redefinir-senha',
    antigos.every(x => lista.includes(x)) && igual(lista.filter(x => !antigos.includes(x)).sort(), ['brand', 'recuperar-senha', 'redefinir-senha']))
  confere('073: remove policies de INSERT por consulta a pg_policies', /from pg_policies[\s\S]*cmd = 'INSERT'/.test(m073) && m073.includes("execute format('drop policy %I on %I.%I'"))
  confere('073: trava restritiva e revoke nas duas tabelas', (m073.match(/as restrictive\s+for insert to anon, authenticated\s+with check \(false\)/g) || []).length === 2
    && m073.includes('revoke insert on empresas from anon, authenticated;') && m073.includes('revoke insert on usuarios from anon, authenticated;'))
  confere('073: uma transação, termina recarregando o esquema', /^begin;$/m.test(m073) && /notify pgrst, 'reload schema';\s*commit;\s*$/.test(m073))
  confere('073: não apaga empresa nem mexe em usuarios_protege', !/delete from empresas|drop trigger|usuarios_protege\(/i.test(m073.replace(/^--.*$/gm, '')))
}

console.log(falhas ? `\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
