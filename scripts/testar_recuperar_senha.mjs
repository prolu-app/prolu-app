// Testes do "Esqueci a senha" (/recuperar-senha), da nova senha
// (/redefinir-senha) e do aviso de link vencido, sem navegador e sem
// dependência nova:
//
//   node scripts/testar_recuperar_senha.mjs
//
// Confere as funções puras (utils/rotasAuth.js e utils/senha.js): leitura do
// hash e da query (type=recovery, error=otp_expired…), decisão de rota com
// recuperação pendente (nunca abre o app, nunca manda para /entrar enquanto o
// link é processado), regra da nova senha, espera de 60 s para reenviar e as
// mensagens (sem revelar se a conta existe, sem texto técnico). Também lê as
// telas, o AuthContext, o App e a lista de endereços reservados.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const importar = (arq) => import(pathToFileURL(path.join(raiz, arq)).href)
const r = await importar('src/utils/rotasAuth.js')
const senha = await importar('src/utils/senha.js')
const cad = await importar('src/utils/cadastro.js')
const slug = await importar('src/utils/slug.js')
const { SENHA_TEXTOS: T } = await importar('src/content/cadastro.js')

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

const HASH_RECUPERACAO = '#access_token=abc.def.ghi&expires_at=1999999999&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery'
const HASH_VENCIDO = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'

// ── leitura do hash e da query ──
{
  const rec = r.lerRetornoAuth(HASH_RECUPERACAO, '')
  confere('retorno: recuperação', rec.tipo === 'recovery' && rec.temToken && rec.erro === null, rec)
  const venc = r.lerRetornoAuth(HASH_VENCIDO, '')
  confere('retorno: otp_expired no hash', igual(venc.erro, { codigo: 'otp_expired' }) && !venc.temToken, venc)
  confere('retorno: texto técnico não sai da função', !JSON.stringify(venc).includes('invalid') && !JSON.stringify(venc).includes('expired+'), venc)
  confere('retorno: erro na query', igual(r.lerRetornoAuth('', '?error=access_denied&error_code=otp_expired').erro, { codigo: 'otp_expired' }))
  confere('retorno: só error (sem código)', igual(r.lerRetornoAuth('#error=access_denied', '').erro, { codigo: 'access_denied' }))
  confere('retorno: só error_description', igual(r.lerRetornoAuth('#error_description=x', '').erro, { codigo: 'desconhecido' }))
  confere('retorno: query vence o hash (como no supabase-js)', r.lerRetornoAuth('#type=signup', '?type=recovery').tipo === 'recovery')
  const vazio = r.lerRetornoAuth('', '')
  confere('retorno: endereço comum', vazio.tipo === null && !vazio.temToken && vazio.erro === null)
  confere('retorno: âncora comum', r.lerRetornoAuth('#secao-2', '').erro === null && r.lerRetornoAuth('#secao-2', '').tipo === null)
  confere('retorno: undefined não quebra', r.lerRetornoAuth(undefined, undefined).erro === null)
  confere('retorno: erro do convite também é lido', igual(r.lerRetornoAuth('#error=access_denied&error_code=otp_expired&type=invite', '').erro, { codigo: 'otp_expired' }))

  confere('link de recuperação: token + type=recovery', r.ehLinkRecuperacao(HASH_RECUPERACAO, ''))
  confere('link de recuperação: sem # também', r.ehLinkRecuperacao(HASH_RECUPERACAO.slice(1), ''))
  confere('link de recuperação: type sem token não conta', !r.ehLinkRecuperacao('#type=recovery', ''))
  confere('link de recuperação: signup não conta', !r.ehLinkRecuperacao(HASH_RECUPERACAO.replace('recovery', 'signup'), ''))
  confere('link de recuperação: com erro não conta', !r.ehLinkRecuperacao(`${HASH_RECUPERACAO}&error=access_denied`, ''))
  confere('link de recuperação: vazio', !r.ehLinkRecuperacao('', '') && !r.ehLinkRecuperacao(undefined, undefined))
  confere('hash de recuperação segura a tela enquanto o Supabase lê', r.hashTemTokenAuth(HASH_RECUPERACAO))
  confere('hash vencido não segura a tela', !r.hashTemTokenAuth(HASH_VENCIDO))
}

// ── limpar o endereço depois de lido ──
{
  confere('urlSemErro: hash de erro some inteiro', r.urlSemErro({ pathname: '/', search: '', hash: HASH_VENCIDO }) === '/')
  confere('urlSemErro: query de erro sai, o resto fica',
    r.urlSemErro({ pathname: '/entrar', search: '?error=access_denied&error_code=otp_expired&utm_source=ig&volta=%2Fcrm', hash: '' }) === '/entrar?utm_source=ig&volta=%2Fcrm')
  confere('urlSemErro: âncora comum fica', r.urlSemErro({ pathname: '/x', search: '', hash: '#error=a&secao=2' }) === '/x#secao=2')
  const comToken = r.urlSemErro({ pathname: '/', search: '', hash: `${HASH_RECUPERACAO}&error=x` })
  confere('urlSemErro: nenhum token fica no endereço', comToken === '/' && !/token|abc/.test(comToken), comToken)
  confere('urlSemErro: sem caminho → /', r.urlSemErro({ search: '?error=x' }) === '/')
}

// ── decisão de rota com recuperação ──
{
  const d = (o) => r.decidirRotaAuth({ search: '', carregando: false, usuario: null, tokenPendente: false, recuperacao: false, erroLink: false, ...o })
  const caminhos = ['/', '/crm', '/configuracoes', '/entrar', '/cadastro', '/recuperar-senha', '/redefinir-senha', '/projetos/1']
  const usuarios = [null, { needsOnboarding: false }, { needsOnboarding: true }]
  let nuncaApp = true
  let nuncaEntrarProcessando = true
  for (const pathname of caminhos) {
    for (const usuario of usuarios) {
      for (const tokenPendente of [false, true]) {
        for (const erroLink of [false, true]) {
          for (const carregando of [false, true]) {
            const rota = d({ pathname, usuario, tokenPendente, erroLink, carregando, recuperacao: true })
            if (!['esperar', 'redefinir'].includes(rota.tipo)) { nuncaApp = false; console.log('  recuperação →', pathname, JSON.stringify({ usuario, tokenPendente, erroLink, carregando }), rota) }
            const proc = d({ pathname, usuario: null, tokenPendente: true, erroLink, carregando, recuperacao: false })
            if (!['esperar', 'redefinir'].includes(proc.tipo) && proc.tipo !== 'perfil') { nuncaEntrarProcessando = false; console.log('  processando →', pathname, proc) }
          }
        }
      }
    }
  }
  confere('recuperação pendente: nunca abre o app nem outra tela (só esperar ou redefinir)', nuncaApp)
  confere('link sendo processado: nunca vai para /entrar', nuncaEntrarProcessando)

  confere('recuperação + sessão na raiz → redefinir', d({ pathname: '/', usuario: { needsOnboarding: false }, recuperacao: true }).tipo === 'redefinir')
  confere('recuperação + sessão em /crm → redefinir', d({ pathname: '/crm', usuario: { needsOnboarding: false }, recuperacao: true }).tipo === 'redefinir')
  confere('recuperação + perfil pendente → redefinir antes do perfil', d({ pathname: '/', usuario: { needsOnboarding: true }, recuperacao: true }).tipo === 'redefinir')
  confere('recuperação sem sessão, token sendo lido → esperar', d({ pathname: '/redefinir-senha', recuperacao: true, tokenPendente: true }).tipo === 'esperar')
  confere('recuperação sem sessão, prazo acabou → redefinir (tela explica)', d({ pathname: '/', recuperacao: true }).tipo === 'redefinir')
  confere('carregando sessão → esperar', d({ pathname: '/redefinir-senha', carregando: true, recuperacao: true }).tipo === 'esperar')

  confere('/redefinir-senha aberto direto, sem sessão → redefinir', igual(d({ pathname: '/redefinir-senha' }), { tipo: 'redefinir' }))
  confere('/redefinir-senha/ e maiúsculas contam', d({ pathname: '/Redefinir-Senha/' }).tipo === 'redefinir')
  confere('/redefinir-senha com token sendo lido → esperar', d({ pathname: '/redefinir-senha', tokenPendente: true }).tipo === 'esperar')
  confere('/redefinir-senha com link vencido → redefinir (não /entrar)', d({ pathname: '/redefinir-senha', erroLink: true }).tipo === 'redefinir')
  confere('senha trocada, ainda em /redefinir-senha → vai para /', igual(d({ pathname: '/redefinir-senha', usuario: { needsOnboarding: false } }), { tipo: 'redirecionar', para: '/' }))
  confere('senha trocada na raiz → app', d({ pathname: '/', usuario: { needsOnboarding: false } }).tipo === 'app')
  confere('senha trocada, perfil pendente → perfil', d({ pathname: '/redefinir-senha', usuario: { needsOnboarding: true } }).tipo === 'perfil')

  confere('/recuperar-senha sem sessão → recuperar', igual(d({ pathname: '/recuperar-senha' }), { tipo: 'recuperar' }))
  confere('/recuperar-senha logado → ?volta=', igual(d({ pathname: '/recuperar-senha', search: '?volta=%2Fcrm', usuario: { needsOnboarding: false } }), { tipo: 'redirecionar', para: '%2Fcrm' }) || igual(d({ pathname: '/recuperar-senha', search: '?volta=%2Fcrm', usuario: { needsOnboarding: false } }), { tipo: 'redirecionar', para: '/crm' }))
  confere('/recuperar-senha logado sem volta → /', igual(d({ pathname: '/recuperar-senha', usuario: { needsOnboarding: false } }), { tipo: 'redirecionar', para: '/' }))

  // link vencido
  confere('link vencido na raiz → /entrar com aviso', igual(d({ pathname: '/', erroLink: true }), { tipo: 'redirecionar', para: '/entrar', aviso: r.AVISO_LINK_VENCIDO }))
  confere('link vencido em /crm → /entrar?volta= com aviso', igual(d({ pathname: '/crm', erroLink: true }), { tipo: 'redirecionar', para: '/entrar?volta=%2Fcrm', aviso: r.AVISO_LINK_VENCIDO }))
  confere('link vencido: erro da query não vai para o volta',
    igual(d({ pathname: '/crm', search: '?error=access_denied&error_code=otp_expired', erroLink: true }), { tipo: 'redirecionar', para: '/entrar?volta=%2Fcrm', aviso: r.AVISO_LINK_VENCIDO }))
  confere('link vencido já em /entrar → entrar com aviso', igual(d({ pathname: '/entrar', erroLink: true }), { tipo: 'entrar', aviso: r.AVISO_LINK_VENCIDO }))
  confere('link vencido em /cadastro → /entrar com aviso', d({ pathname: '/cadastro', erroLink: true }).aviso === r.AVISO_LINK_VENCIDO && d({ pathname: '/cadastro', erroLink: true }).tipo === 'redirecionar')
  confere('link vencido, mas logado → segue no app', d({ pathname: '/', erroLink: true, usuario: { needsOnboarding: false } }).tipo === 'app')
  confere('link vencido carregando → esperar', d({ pathname: '/', erroLink: true, carregando: true }).tipo === 'esperar')
  confere('sem erro: /entrar sem aviso', igual(d({ pathname: '/entrar' }), { tipo: 'entrar' }))
  confere('sem erro: raiz → /entrar sem aviso', igual(d({ pathname: '/' }), { tipo: 'redirecionar', para: '/entrar' }))

  confere('volta: /recuperar-senha e /redefinir-senha nunca são destino',
    r.destinoSeguro('/recuperar-senha') === '/' && r.destinoSeguro('/redefinir-senha') === '/' && r.destinoSeguro('%2Fredefinir-senha') === '/' && r.destinoSeguro('/redefinir-senha?x=1') === '/')
  confere('urlEntrar: /redefinir-senha não vira volta', r.urlEntrar('/redefinir-senha', '') === '/entrar')
}

// ── links entre as telas levam ?volta= e utm_* ──
{
  confere('contexto: volta e utm seguem', r.linkComContexto('/recuperar-senha', '?volta=%2Fcrm&utm_source=ig&utm_campaign=x&outro=1') === '/recuperar-senha?volta=%2Fcrm&utm_source=ig&utm_campaign=x')
  confere('contexto: nada para levar', r.linkComContexto('/cadastro', '') === '/cadastro' && r.linkComContexto('/cadastro', '?a=1') === '/cadastro')
  confere('contexto: vazio não vai', r.linkComContexto('/entrar', '?volta=&utm_source=') === '/entrar')
  confere('contexto: erro do link não vai', r.linkComContexto('/entrar', '?error=x&error_code=otp_expired') === '/entrar')
}

// ── 60 s para enviar de novo ──
{
  const t0 = 1_000_000
  confere('espera: 60 s', senha.ESPERA_REENVIO_MS === 60000)
  confere('espera: nunca enviado → 0', senha.segundosParaReenvio(null, t0) === 0 && senha.segundosParaReenvio(undefined, t0) === 0 && senha.segundosParaReenvio(NaN, t0) === 0)
  confere('espera: acabou de enviar → 60', senha.segundosParaReenvio(t0, t0) === 60)
  confere('espera: 0,5 s depois → 60', senha.segundosParaReenvio(t0, t0 + 500) === 60)
  confere('espera: 1 s depois → 59', senha.segundosParaReenvio(t0, t0 + 1000) === 59)
  confere('espera: 59,001 s depois → 1', senha.segundosParaReenvio(t0, t0 + 59001) === 1)
  confere('espera: 60 s depois → 0', senha.segundosParaReenvio(t0, t0 + 60000) === 0)
  confere('espera: muito depois → 0', senha.segundosParaReenvio(t0, t0 + 3_600_000) === 0)
  confere('espera: relógio para trás não passa de 60', senha.segundosParaReenvio(t0, t0 - 30000) === 60)
  let desce = true
  for (let ms = 0; ms < 60000; ms += 250) {
    const a = senha.segundosParaReenvio(t0, t0 + ms)
    const b = senha.segundosParaReenvio(t0, t0 + ms + 250)
    if (b > a || a < 1 || a > 60) desce = false
  }
  confere('espera: contagem só desce, entre 1 e 60', desce)
}

// ── nova senha ──
{
  confere('nova senha: vazia', igual(senha.errosNovaSenha({ senha: '', repetir: '' }), { senha: 'Crie uma senha.', senhaRepetida: 'Repita a nova senha.' }))
  confere('nova senha: curta (mesma regra do cadastro)', senha.errosNovaSenha({ senha: '12345', repetir: '12345' }).senha === cad.validar.senha('12345') && cad.SENHA_MIN === 6)
  confere('nova senha: 6 caracteres e iguais → ok', igual(senha.errosNovaSenha({ senha: '123456', repetir: '123456' }), {}))
  confere('nova senha: diferentes', igual(senha.errosNovaSenha({ senha: '123456', repetir: '123457' }), { senhaRepetida: 'As senhas não são iguais.' }))
  confere('nova senha: maiúscula conta', senha.errosNovaSenha({ senha: 'Abcdef', repetir: 'abcdef' }).senhaRepetida === 'As senhas não são iguais.')
  confere('nova senha: espaço conta (não apara)', senha.errosNovaSenha({ senha: 'abcdef ', repetir: 'abcdef' }).senhaRepetida === 'As senhas não são iguais.')
  confere('nova senha: só repetir vazio', igual(senha.errosNovaSenha({ senha: '123456', repetir: '' }), { senhaRepetida: 'Repita a nova senha.' }))

  confere('erro: mesma senha (código)', senha.mensagemErroNovaSenha({ code: 'same_password', message: 'New password should be different from the old password.' }) === T.redefinirMesmaSenha)
  confere('erro: mesma senha (só mensagem)', senha.mensagemErroNovaSenha({ message: 'New password should be different from the old password.' }) === T.redefinirMesmaSenha)
  confere('erro: senha fraca', senha.mensagemErroNovaSenha({ code: 'weak_password', message: 'Password should contain at least one character of each: abc' }) === T.redefinirFraca)
  confere('erro: senha fraca (só mensagem)', senha.mensagemErroNovaSenha({ message: 'Password should be at least 8 characters.' }) === T.redefinirFraca)
  confere('erro: outro → genérico', senha.mensagemErroNovaSenha({ code: 'session_not_found', message: 'Auth session missing!' }) === T.redefinirErro)
  confere('erro: rede → genérico', senha.mensagemErroNovaSenha(new TypeError('Failed to fetch')) === T.redefinirErro)
  confere('erro: nenhum → vazio', senha.mensagemErroNovaSenha(null) === '')
  const msgs = [{ code: 'x', message: 'Auth session missing!' }, { message: 'Password should be at least 8 characters.' }].map(senha.mensagemErroNovaSenha)
  confere('erro: texto técnico nunca aparece', msgs.every(m => !/session|should|missing/i.test(m)), msgs)
}

// ── envio do link: mesma resposta, exista a conta ou não ──
{
  const ok = senha.resultadoEnvioLink(null)
  confere('envio: frase única de sucesso', ok.ok && ok.mensagem === 'Se esse e-mail tiver conta, enviamos um link para criar uma nova senha. Olhe também a caixa de spam.')
  confere('envio: a função não recebe o e-mail (não tem como variar por conta)', senha.resultadoEnvioLink.length === 1)
  const erro = senha.resultadoEnvioLink({ status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 52 seconds.' })
  confere('envio: limite do Supabase → frase amigável', !erro.ok && erro.mensagem === 'Não foi possível enviar agora. Tente de novo em alguns minutos.')
  confere('envio: erro de rede → frase amigável', senha.resultadoEnvioLink(new TypeError('Failed to fetch')).mensagem === T.recuperarErro)
  confere('envio: nenhum texto técnico', !/security|seconds|fetch/i.test(erro.mensagem))
}

// ── textos ──
{
  confere('textos: aviso do link vencido', T.avisoLinkVencido === "Esse link venceu ou já foi usado. Se você acabou de criar a conta, tente entrar. Se não conseguir, use 'Esqueci a senha'.")
  confere('textos: link vencido na recuperação', T.vencidoTitulo === 'Esse link venceu ou já foi usado' && T.vencidoBotao === 'Pedir novo link')
  confere('textos: botões e links', T.esqueci === 'Esqueci a senha' && T.recuperarBotao === 'Enviar link' && T.voltarEntrar === 'Voltar para entrar' && T.redefinirSucesso === 'Senha alterada')
  confere('textos: contagem', T.recuperarEspera(42) === 'Enviar de novo em 42 s')
  const todos = JSON.stringify(T) + T.recuperarEspera(9)
  confere('textos: sem travessão', !/[—–]/.test(todos))
  const telas = ['src/screens/RecuperarSenha.jsx', 'src/screens/RedefinirSenha.jsx', 'src/screens/Login.jsx'].map(semComentarios).join('\n')
  confere('telas: sem travessão em texto visível', !/[—–]/.test(telas))
}

// ── telas, AuthContext e App ──
{
  const auth = semComentarios('src/contexts/AuthContext.jsx')
  const rec = semComentarios('src/screens/RecuperarSenha.jsx')
  const red = semComentarios('src/screens/RedefinirSenha.jsx')
  const login = semComentarios('src/screens/Login.jsx')
  const app = semComentarios('src/App.jsx')
  const cliente = semComentarios('src/services/supabaseClient.js')

  confere('Auth: resetPasswordForEmail com redirectTo da origem + /redefinir-senha',
    auth.includes('supabase.auth.resetPasswordForEmail(') && auth.includes('redirectTo: `${window.location.origin}${ROTA_REDEFINIR}`'))
  confere('Auth: signUp continua sem emailRedirectTo', !/emailRedirectTo/.test(auth))
  confere('Auth: evento PASSWORD_RECOVERY marca a recuperação', /event === 'PASSWORD_RECOVERY'\) marcarRecuperacao\(true\)/.test(auth))
  confere('Auth: link de recuperação lido do endereço inicial', auth.includes('ehLinkRecuperacao(URL_INICIAL.hash, URL_INICIAL.search)'))
  confere('Auth: nova senha limpa a recuperação só com sucesso', /updateUser\(\{ password \}\)\s*\n\s*if \(!error\) marcarRecuperacao\(false\)/.test(auth))
  confere('Auth: sair limpa a recuperação', /supabase\.auth\.signOut\(\)\s*\n\s*marcarRecuperacao\(false\)/.test(auth))
  confere('Auth: sem sessão limpa a recuperação', (auth.match(/marcarRecuperacao\(false\); setUser\(null\)/g) || []).length === 1 && auth.includes('else { marcarRecuperacao(false); setLoading(false) }'))
  confere('Auth: expõe recuperacao, enviarLinkRecuperacao e definirNovaSenha', /user, loading, recuperacao,/.test(auth) && /enviarLinkRecuperacao, definirNovaSenha,/.test(auth))
  confere('cliente: endereço inicial guardado antes do createClient', cliente.indexOf('export const URL_INICIAL') > -1 && cliente.indexOf('export const URL_INICIAL') < cliente.indexOf('createClient('))

  const consoles = [auth, rec, red].join('\n').match(/console\.\w+\([^)]*\)/g) || []
  confere('nenhum e-mail no console', consoles.every(c => !/email/i.test(c)), consoles)
  confere('telas novas sem console', !/console\./.test(rec + red))

  confere('recuperar: e-mail com autocomplete e rótulo', rec.includes('autoComplete="email"') && rec.includes('htmlFor="recuperar-email"') && rec.includes('id="recuperar-email"'))
  confere('recuperar: botão travado durante a espera', rec.includes('disabled={busy || falta > 0}') && rec.includes('T.recuperarEspera(falta)'))
  confere('recuperar: mensagem vem de resultadoEnvioLink', rec.includes('resultadoEnvioLink(error)'))
  confere('recuperar: link "Voltar para entrar"', rec.includes('linkComContexto(ROTA_ENTRAR, location.search)') && rec.includes('{T.voltarEntrar}'))
  confere('redefinir: dois campos new-password', (red.match(/autoComplete="new-password"/g) || []).length === 2)
  confere('redefinir: rótulos visíveis', red.includes('>Nova senha</label>') && red.includes('>Repetir a nova senha</label>'))
  confere('redefinir: mostrar/ocultar (PasswordField)', (red.match(/<PasswordField/g) || []).length === 2)
  confere('redefinir: valida ao sair do campo', (red.match(/onBlur=\{\(\) => aoSair\(/g) || []).length === 2)
  confere('redefinir: espera no máximo 4 s', /ESPERA_SESSAO_MS = 4000/.test(ler('src/screens/RedefinirSenha.jsx')) && red.includes('setTimeout(() => setEsgotou(true)'))
  confere('redefinir: só com sessão de recuperação', red.includes('const pronta = !!user && recuperacao'))
  confere('redefinir: "Pedir novo link" para /recuperar-senha', red.includes('<Link to={ROTA_RECUPERAR}') && red.includes('{T.vencidoBotao}'))
  confere('redefinir: sucesso avisa "Senha alterada"', red.includes('toast(T.redefinirSucesso)'))
  confere('redefinir: erro amigável', red.includes('setErroEnvio(mensagemErroNovaSenha(error))'))

  confere('login: aviso do link vencido acima do formulário', login.indexOf('SENHA_TEXTOS.avisoLinkVencido') > -1 && login.indexOf('SENHA_TEXTOS.avisoLinkVencido') < login.indexOf('<form'))
  confere('login: aviso some ao digitar', (login.match(/; tirarAviso\(\) \}/g) || []).length === 2)
  confere('login: "Esqueci a senha" abaixo do campo de senha', login.indexOf('{SENHA_TEXTOS.esqueci}') > login.indexOf('id="entrar-senha"'))
  confere('login: "Criar conta grátis" continua', login.includes('Criar conta grátis') && login.includes('linkComContexto(ROTA_CADASTRO, location.search)'))

  confere('App: telas novas no seu pedaço', app.includes("lazy(() => import('./screens/RecuperarSenha.jsx'))") && app.includes("lazy(() => import('./screens/RedefinirSenha.jsx'))"))
  confere('App: passa recuperacao e erroLink à decisão', /tokenPendente,\s*\n\s*recuperacao,\s*\n\s*erroLink,/.test(app))
  confere('App: redefinir e recuperar renderizados', app.includes("rota.tipo === 'redefinir'") && app.includes("rota.tipo === 'recuperar'"))
  confere('App: aviso vai no state da navegação', app.includes('state={rota.aviso ? { aviso: rota.aviso } : null}'))
  confere('App: erro do convite fica com o /aceitar-convite', app.includes("URL_INICIAL.pathname !== '/aceitar-convite'"))
  confere('App: endereço limpo com urlSemErro', app.includes('urlSemErro(window.location)'))
  const usoHooks = app.slice(app.indexOf('export default function App'))
  const primeiroDesvio = usoHooks.indexOf('if (ehDominioCurto()) {')
  const ultimoHook = Math.max(...['useEffect(', 'useState('].map(h => usoHooks.lastIndexOf(h)))
  confere('App: nenhum hook depois dos desvios', primeiroDesvio > 0 && ultimoHook < primeiroDesvio)

  // /aceitar-convite: só a troca do logo (scripts/testar_marca.mjs) pode mudar
  let semMudanca = true
  let linhas = []
  try {
    const git = (...a) => execFileSync('git', a, { cwd: raiz, encoding: 'utf8' })
    semMudanca = git('diff', '--name-only', 'HEAD', '--', 'supabase/migration_072_completar_cadastro.sql').trim() === ''
    linhas = git('diff', '-U0', 'HEAD', '--', 'src/screens/AceitarConvite.jsx').split(/\r?\n/)
      .filter(l => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l))
      .filter(l => !/import Logo from|<Logo variante=|className="logo-(mark|sub)"/.test(l))
  } catch { /* fora de um repositório git: não confere */ }
  confere('completar_cadastro sem alteração', semMudanca)
  confere('/aceitar-convite: só o logo mudou', linhas.length === 0, linhas)
}

// ── endereços reservados ──
{
  confere('slug: recuperar-senha e redefinir-senha reservados', slug.slugReservado('recuperar-senha') && slug.slugReservado('redefinir-senha') && slug.slugReservado('Redefinir-Senha'))
  confere('slug: lista sem repetição', new Set(slug.SLUGS_RESERVADOS).size === slug.SLUGS_RESERVADOS.length)
}

if (falhas) {
  console.log(`\n${falhas} de ${total} testes FALHARAM`)
  process.exit(1)
}
console.log(`OK — ${total} testes passaram`)
