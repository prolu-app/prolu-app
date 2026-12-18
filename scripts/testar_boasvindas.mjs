// Testes da ativação dos bônus do cadastro (migration_077): boas-vindas,
// cartão de ativação nas telas, menu, Início e Admin. Sem navegador e sem
// dependência nova:
//
//   node scripts/testar_boasvindas.mjs
//
// Confere: mapeamento rota → bônus (e as rotas sempre abertas); ordem papel,
// plano, ativação; páginas públicas sem bônus; master ativa, gestor e comum
// pedem ao responsável, prolu_admin vai pelo Admin (renderizando os
// componentes de verdade com React no servidor, via esbuild, que já vem com o
// Vite); /boas-vindas só para escritório novo depois do perfil (convite não);
// cartões "Seus bônus" e Prolu 30 no Início; front aguenta conta_atual sem a
// coluna bonus_ativos; textos sem travessão.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ler = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8').replace(/\r\n/g, '\n')
const semComentarios = (txt) => txt
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')

let falhas = 0
let total = 0
function confere(nome, ok, detalhe) {
  total++
  if (ok) return
  falhas++
  console.log(`FALHOU  ${nome}${detalhe !== undefined ? `\n        ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`)
}

const b = await import(pathToFileURL(path.join(raiz, 'src/utils/bonus.js')).href)
const c = await import(pathToFileURL(path.join(raiz, 'src/content/boasvindas.js')).href)
const cad = await import(pathToFileURL(path.join(raiz, 'src/utils/cadastro.js')).href)
const app = ler('src/App.jsx')
const menu = ler('src/components/AppLayout.jsx')
const TODOS = ['pagina_formulario', 'crm_precificacao', 'treinamentos']

// ── mapeamento rota → bônus ──
{
  const esperado = {
    '/minha-pagina': 'pagina_formulario',
    '/formularios': 'pagina_formulario',
    '/formularios/:id': 'pagina_formulario',
    '/crm': 'crm_precificacao',
    '/precificacao': 'crm_precificacao',
    '/precificacao/modelos': 'crm_precificacao',
    '/precificacao/etiquetas': 'crm_precificacao',
    '/precificacao/valor-hora': 'crm_precificacao',
    '/precificacao/valor-hora/:id': 'crm_precificacao',
    '/precificacao/:id': 'crm_precificacao',
    '/base-conhecimento': 'treinamentos',
  }
  const sempreAbertas = ['/', '/configuracoes', '/planos', '/prolu-30', '/cliente-ideal', '/agente-prolu', '/dashboard',
    '/indicadores', '/projetos', '/projetos/tarefas', '/projetos/cronograma', '/projetos/:id', '/projetos/:id/itens/:itemId',
    '/clientes', '/avisos', '/boas-vindas', '/admin', '/admin/escritorios', '/admin/cursos', '/admin/prolu30-vitrine', '/admin/prolu30-tarefas']
  const amostra = (p) => p.replace(/:\w+/g, 'abc123')

  for (const [rota, bonus] of Object.entries(esperado)) {
    confere(`bonusDaRota(${rota}) = ${bonus}`, b.bonusDaRota(amostra(rota)) === bonus, b.bonusDaRota(amostra(rota)))
  }
  for (const rota of sempreAbertas) {
    confere(`rota sempre aberta: ${rota}`, b.bonusDaRota(amostra(rota)) === null, b.bonusDaRota(amostra(rota)))
  }
  confere('prefixo não pega rota parecida (/crm-x, /formularios-velhos)', b.bonusDaRota('/crm-x') === null && b.bonusDaRota('/formularios-velhos') === null)
  confere('barra no fim não muda o bônus', b.bonusDaRota('/crm/') === 'crm_precificacao')

  // App.jsx: cada rota de bônus tem o BloqueioAtivacao certo; as outras nenhum
  const rotas = [...app.matchAll(/<Route path="([^"]+)" element=\{(.*)\} \/>/g)].map((m) => ({ path: m[1], el: m[2] }))
  const comBonus = rotas.filter((r) => r.el.includes('<BloqueioAtivacao'))
  confere('App.jsx: 11 rotas com BloqueioAtivacao', comBonus.length === 11, comBonus.map((r) => r.path))
  for (const r of rotas) {
    const m = r.el.match(/<BloqueioAtivacao bonus="(\w+)">/)
    const naApp = m ? m[1] : null
    confere(`App.jsx: ${r.path} → ${esperado[r.path] || 'sem ativação'}`, naApp === (esperado[r.path] || null), naApp)
  }
  // ordem: papel, plano, ativação
  for (const r of comBonus) {
    const iPapel = r.el.indexOf('<RotaProtegida')
    const iPlano = r.el.indexOf('<BloqueioPlano')
    const iAtiv = r.el.indexOf('<BloqueioAtivacao')
    confere(`ordem papel → plano → ativação em ${r.path}`, iPapel === 0 && iAtiv > iPapel && (iPlano === -1 || iPlano < iAtiv)
      && r.el.endsWith('</BloqueioAtivacao></RotaProtegida>'))
  }
  confere('/boas-vindas dentro do AppLayout (autenticada)', /<Route element=\{<AppLayout \/>\}>[\s\S]*<Route path="\/boas-vindas" element=\{<BoasVindas \/>\} \/>/.test(app))
}

// ── páginas públicas: sem bônus, nem para o visitante ──
{
  const publicas = ['src/screens/MinhaPaginaPublica.jsx', 'src/screens/FormularioPublico.jsx', 'src/components/minhapagina/PaginaView.jsx']
  for (const arq of publicas) {
    const src = ler(arq)
    confere(`${arq}: sem ativação nem menção a bônus`, !/BloqueioAtivacao|useConta|bonusAtivos|b[ôo]nus/i.test(src))
  }
  const blocosPublicos = app.slice(app.indexOf('if (ehDominioCurto())'), app.indexOf("if (location.pathname === '/aceitar-convite')"))
    + app.slice(app.indexOf("if (location.pathname.startsWith('/e/'))"), app.indexOf("if (location.pathname.startsWith('/e/'))") + 500)
  confere('rotas públicas (prolu.link e /e/) sem BloqueioAtivacao', blocosPublicos.includes('MinhaPaginaPublica') && !blocosPublicos.includes('BloqueioAtivacao'))
  confere('edge function do formulário público não conhece bônus', !/empresa_bonus|bonus/i.test(ler('supabase/functions/formulario-publico/index.ts')))
}

// ── regras puras: quem vê o quê ──
{
  const s = (bonus, ativos, role) => b.situacaoAtivacao({ bonus, ativos, role })
  confere('master com bônus não ativado: ativar', s('treinamentos', [], 'master') === 'ativar')
  confere('gestor: pedir (sem botão)', s('treinamentos', [], 'gestor') === 'pedir')
  confere('comum: pedir (sem botão)', s('treinamentos', [], 'comum') === 'pedir')
  confere('prolu_admin: caminho do Admin', s('treinamentos', [], 'prolu_admin') === 'admin')
  confere('bônus ativo: livre para todos', ['master', 'gestor', 'comum', 'prolu_admin'].every((r) => s('treinamentos', ['treinamentos'], r) === 'livre'))
  confere('rota sem bônus: livre', s(null, [], 'master') === 'livre')
  confere('conta não lida (null): livre, como o plano', s('crm_precificacao', null, 'master') === 'livre')
  confere('menu: marca "ativar" só para o master', b.marcaAtivarNoMenu({ bonus: 'crm_precificacao', ativos: [], role: 'master' })
    && !b.marcaAtivarNoMenu({ bonus: 'crm_precificacao', ativos: [], role: 'gestor' })
    && !b.marcaAtivarNoMenu({ bonus: 'crm_precificacao', ativos: [], role: 'prolu_admin' })
    && !b.marcaAtivarNoMenu({ bonus: 'crm_precificacao', ativos: ['crm_precificacao'], role: 'master' })
    && !b.marcaAtivarNoMenu({ bonus: undefined, ativos: [], role: 'master' }))
}

// ── front aguenta conta_atual sem a coluna bonus_ativos ──
{
  confere('sem a coluna: lista vazia', Array.isArray(b.bonusDaConta({ empresa_id: 'x', nome: 'A', plano: 'starter', status_conta: 'ativa', prolu30_ativo: false }))
    && b.bonusDaConta({ empresa_id: 'x' }).length === 0)
  confere('coluna nula ou estranha: lista vazia', b.bonusDaConta({ bonus_ativos: null }).length === 0 && b.bonusDaConta({ bonus_ativos: 'treinamentos' }).length === 0
    && b.bonusDaConta(null).length === 0)
  confere('lista na ordem fixa, sem chave desconhecida nem repetida',
    JSON.stringify(b.bonusDaConta({ bonus_ativos: ['treinamentos', 'xyz', 'crm_precificacao', 'treinamentos'] })) === '["crm_precificacao","treinamentos"]')
  const ctx = ler('src/contexts/ContaContext.jsx')
  confere('ContaContext lê bonus_ativos pela bonusDaConta (com padrão vazio)', ctx.includes(': bonusDaConta(data)'))
  confere('ContaContext: prolu_admin dentro de um escritório lê empresa_bonus direto',
    ctx.includes(".from('empresa_bonus').select('bonus').eq('empresa_id', impersonatedEmpresaId)"))
  confere('ContaContext: o resto da conta continua (prolu30Ativo, plano, status)', ctx.includes('prolu30Ativo: conta?.prolu30Ativo === true')
    && ctx.includes("plano: conta?.plano || null") && ctx.includes('statusConta: conta?.statusConta || null'))
  confere('ContaContext: ativarBonus chama a RPC e atualiza na hora', ctx.includes("supabase.rpc('ativar_bonus', { p_bonus: chave })")
    && ctx.includes('setConta((c) => (c ? { ...c, bonusAtivos: lista } : c))'))
  confere('ContaContext expõe moduloAtivo, bonusAtivos e ativarBonus', /bonusAtivos,\s*moduloAtivo,\s*ativarBonus,/.test(ctx))
}

// ── depois do perfil: boas-vindas só para escritório novo ──
{
  confere('escritório novo → /boas-vindas', b.destinoPosPerfil({ convite: false, jaExistia: false }) === '/boas-vindas')
  confere('convite → início (sem desvio)', b.destinoPosPerfil({ convite: true, jaExistia: false }) === null)
  confere('cadastro já feito → sem desvio', b.destinoPosPerfil({ convite: false, jaExistia: true }) === null)
  confere('resposta desconhecida → sem desvio', b.destinoPosPerfil({ convite: null, jaExistia: null }) === null && b.destinoPosPerfil(null) === null)
  confere('lê a resposta da RPC (json)', JSON.stringify(cad.resultadoCompletarCadastro({ empresa_id: 'x', convite: false, ja_existia: false }))
    === '{"convite":false,"jaExistia":false}')
  confere('lê a resposta da RPC (texto)', cad.resultadoCompletarCadastro('{"convite":true,"ja_existia":false}').convite === true)
  confere('resposta sem os campos vira null', JSON.stringify(cad.resultadoCompletarCadastro({})) === '{"convite":null,"jaExistia":null}'
    && cad.resultadoCompletarCadastro('lixo').convite === null)
  const auth = ler('src/contexts/AuthContext.jsx')
  const iAntes = auth.indexOf('antesDeEntrar(resultado)')
  const iHidrata = auth.indexOf('await hydrateUser(authUser)\n    return { error: null, ...resultado }')
  confere('completeOnboarding devolve convite e jaExistia', iHidrata > 0 && auth.includes("const { data: rpcData, error: rpcErr } = await supabase.rpc('completar_cadastro'"))
  confere('destino escolhido antes de recarregar o perfil', iAntes > 0 && iAntes < iHidrata)
  const onb = ler('src/screens/Onboarding.jsx')
  confere('Onboarding navega para o destino de destinoPosPerfil', onb.includes('const destino = destinoPosPerfil(resultado)')
    && onb.includes('if (destino) navigate(destino, { replace: true })'))
  confere('aceite de convite (AceitarConvite) continua indo ao início', ler('src/screens/AceitarConvite.jsx').includes("navigate('/', { replace: true })")
    && !ler('src/screens/AceitarConvite.jsx').includes('boas-vindas'))
}

// ── Início: regras dos cartões ──
{
  confere('"Seus bônus": master com 0, 1 ou 2 ativos', [[], ['treinamentos'], ['treinamentos', 'crm_precificacao']]
    .every((a) => b.mostrarCartaoBonus({ role: 'master', ativos: a })))
  confere('"Seus bônus": some com os 3 ativos', !b.mostrarCartaoBonus({ role: 'master', ativos: TODOS }))
  confere('"Seus bônus": só master', ['gestor', 'comum', 'prolu_admin'].every((r) => !b.mostrarCartaoBonus({ role: r, ativos: [] })))
  confere('"Seus bônus": conta não lida, sem cartão', !b.mostrarCartaoBonus({ role: 'master', ativos: null }))
  const p = (o) => b.mostrarCartaoProlu30({ acessoProlu30: true, plano: 'starter', prolu30Ativo: false, ...o })
  confere('Prolu 30: starter e pro sem o Prolu 30', p({}) && p({ plano: 'pro' }))
  confere('Prolu 30: business e consultoria não', !p({ plano: 'business' }) && !p({ plano: 'consultoria' }) && !p({ plano: null }))
  confere('Prolu 30: com o Prolu 30 ativo não', !p({ prolu30Ativo: true }))
  confere('Prolu 30: sem acesso à rota (comum) não', !p({ acessoProlu30: false }))
}

// ── textos ──
{
  const todos = []
  const juntar = (v) => {
    if (typeof v === 'string') todos.push(v)
    else if (typeof v === 'function') todos.push(String(v('Estúdio X', 'Minha Página e formulário')), String(v(1, 3)))
    else if (v && typeof v === 'object') Object.values(v).forEach(juntar)
  }
  Object.values(c).forEach(juntar)
  confere('textos sem travessão', !todos.some((t) => /[—–]/.test(t)), todos.filter((t) => /[—–]/.test(t)))
  confere('textos sem "não é X, é Y"', !todos.some((t) => /não é .*, é /i.test(t)))
  confere('textos sem preço, WhatsApp ou número', !todos.some((t) => /R\$|wa\.me|whatsapp|\d{10,}/i.test(t)))
  confere('descrições exatas dos bônus', c.BONUS.pagina_formulario.descricao === 'Uma página sua para receber pedidos de orçamento, com formulário que chega direto no seu CRM.'
    && c.BONUS.crm_precificacao.descricao === 'Organize seus contatos e calcule quanto cobrar pelo seu projeto.'
    && c.BONUS.treinamentos.descricao === 'Aulas para precificar, receber mais pedidos e fechar mais projetos.')
  confere('títulos dos bônus', c.BONUS.pagina_formulario.titulo === 'Minha Página e formulário' && c.BONUS.crm_precificacao.titulo === 'CRM e Precificação'
    && c.BONUS.treinamentos.titulo === 'Treinamentos gratuitos')
  confere('mensagens fixas', c.BLOQUEIO_ATIVACAO.pedir === 'Peça ao responsável pelo escritório para ativar.'
    && c.BLOQUEIO_ATIVACAO.admin === 'Ative em Admin, no escritório, com Ativar tudo.'
    && c.BLOQUEIO_ATIVACAO.botao === 'Ativar este bônus' && c.BLOQUEIO_ATIVACAO.titulo === 'Ative este bônus para usar')
  confere('Início: textos do Prolu 30', c.INICIO_PROLU30.titulo === 'Prolu 30' && c.INICIO_PROLU30.botao === 'Conhecer o Prolu 30'
    && c.INICIO_PROLU30.texto === 'Programa de 30 dias em grupo para implementar uma estrutura comercial no seu escritório.')
  confere('boas-vindas: progresso "1 de 3"', c.BOAS_VINDAS.progresso(1, 3) === '1 de 3 ativados' && c.BOAS_VINDAS.irInicio === 'Ir para o início')
  confere('admin: confirmação nomeia o escritório e lista o que falta',
    c.ADMIN_BONUS.confirmar('Estúdio X', 'CRM e Precificação').includes('Estúdio X') && c.ADMIN_BONUS.confirmar('Estúdio X', 'CRM e Precificação').includes('CRM e Precificação'))
  for (const arq of ['src/components/BloqueioAtivacao.jsx', 'src/screens/BoasVindas.jsx', 'src/screens/admin/AdminBonusEscritorio.jsx',
    'src/content/boasvindas.js', 'src/utils/bonus.js']) {
    confere(`${arq}: sem travessão fora de comentários`, !/[—–]/.test(semComentarios(ler(arq))))
  }
}

// ── menu ──
{
  const navApp = menu.slice(menu.indexOf('const NAV_SECTIONS'), menu.indexOf('const ADMIN_NAV'))
  const navAdmin = menu.slice(menu.indexOf('const ADMIN_NAV'), menu.indexOf(']', menu.indexOf('const ADMIN_NAV')))
  confere('menu do Admin sem marca de bônus', !navAdmin.includes('bonus:'))
  const itens = navApp.split('\n').map((l) => l.match(/\{ to: '([^']+)', label: '[^']+'.*$/)).filter(Boolean)
    .map((m) => ({ to: m[1], bonus: (m[0].match(/bonus: '(\w+)'/) || [])[1] || null }))
  const porTo = Object.fromEntries(itens.map((i) => [i.to, i.bonus]))
  confere('menu: itens de bônus', porTo['/crm'] === 'crm_precificacao' && porTo['/precificacao'] === 'crm_precificacao'
    && porTo['/minha-pagina'] === 'pagina_formulario' && porTo['/formularios'] === 'pagina_formulario'
    && porTo['/base-conhecimento'] === 'treinamentos', porTo)
  confere('menu: os outros itens sem bônus', Object.entries(porTo).filter(([, v]) => v).length === 5, porTo)
  confere('menu: marca "ativar" pela marcaAtivarNoMenu, sem cadeado nem estrela',
    menu.includes("marcaAtivarNoMenu({ bonus: item.bonus, ativos: bonusAtivos, role: user?.role })")
    && menu.includes('{ativar && <span className="nav-ativar" aria-label={MENU_ATIVAR.dica}>{MENU_ATIVAR.marca}</span>}')
    && !/IconLock|cadeado/i.test(semComentarios(menu)))
  confere('menu: item com marca continua clicável (NavLink)', /const ativar = [\s\S]{0,1500}<NavLink/.test(menu))
  confere('menu: marca "ativar" é a palavra ativar', c.MENU_ATIVAR.marca === 'ativar')
}

// ── admin ──
{
  const adm = ler('src/screens/admin/AdminBonusEscritorio.jsx')
  confere('admin: "Ativar tudo" chama ativar_todos_bonus', adm.includes("supabase.rpc('ativar_todos_bonus', { p_empresa_id: escritorio.id })"))
  confere('admin: confirmação com o nome do escritório e os bônus que faltam',
    adm.includes("T.confirmar(escritorio.nome, faltam.map((k) => BONUS[k].titulo).join(', '))"))
  confere('admin: mostra data e origem de cada bônus', adm.includes('T.ativadoEm(fmtDate(l.ativado_em), T.origem[l.origem] || l.origem)')
    && Object.keys(c.ADMIN_BONUS.origem).sort().join() === 'admin,backfill,usuario')
  confere('admin: botão só quando falta algum', adm.includes('faltam.length > 0'))
  confere('admin: seção no detalhe do escritório', ler('src/screens/admin/AdminEscritorioDetalhe.jsx').includes('<AdminBonusEscritorio escritorio={e} />'))
}

// ── migration 077 (texto) ──
{
  const m = ler('supabase/migration_077_ativacao_bonus.sql')
  const sql = m.replace(/^--.*$/gm, '')
  confere('077: transação única e recarrega o esquema', /^begin;$/m.test(m) && /notify pgrst, 'reload schema';\s*commit;\s*$/.test(m))
  confere('077: backfill só quando a tabela é criada', /if to_regclass\('public\.empresa_bonus'\) is null then[\s\S]*'backfill'[\s\S]*end if;/.test(m))
  confere('077: não toca em completar_cadastro nem cria gatilho', !/completar_cadastro|create trigger/i.test(sql))
  confere('077: conta_atual preserva as colunas e os grants',
    m.includes('returns table (empresa_id uuid, nome text, plano text, status_conta text, prolu30_ativo boolean, bonus_ativos text[])')
    && m.includes('empresa_tem_prolu30(e.id), empresa_bonus_ativos(e.id)')
    && /revoke all on function conta_atual\(\) from public, anon;\ngrant execute on function conta_atual\(\) to authenticated;/.test(m))
  confere('077: não mexe no Prolu 30', !/(alter|drop|create|delete from|update|insert into|grant|revoke)\s+[^;\n]*\b(empresa_prolu30|prolu30_\w+|ativar_prolu30|desativar_prolu30|salvar_prolu30_vitrine)\b/i.test(sql))
}

// ── render de verdade (React no servidor) ──
const esbuild = await import('esbuild')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boasvindas-'))
try {
  const stubs = {
    name: 'stubs',
    setup(bd) {
      bd.onResolve({ filter: /contexts\/ContaContext\.jsx$/ }, () => ({ path: 'conta', namespace: 'stub' }))
      bd.onResolve({ filter: /contexts\/AuthContext\.jsx$/ }, () => ({ path: 'auth', namespace: 'stub' }))
      bd.onResolve({ filter: /contexts\/ToastContext\.jsx$/ }, () => ({ path: 'toast', namespace: 'stub' }))
      bd.onResolve({ filter: /(^|\/)supabaseClient(\.js)?$/ }, () => ({ path: 'supa', namespace: 'stub' }))
      bd.onResolve({ filter: /\.css$/ }, () => ({ path: 'css', namespace: 'stub' }))
      bd.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({
        loader: 'jsx',
        contents: a.path === 'conta' ? 'export const useConta = () => globalThis.__conta'
          : a.path === 'auth' ? 'export const useAuth = () => globalThis.__auth || {}'
          : a.path === 'toast' ? 'export const useToast = () => () => {}'
          : a.path === 'supa' ? 'export const supabaseReady = false; export const supabase = {}; export const fetchAllRows = async () => []; export const URL_INICIAL = ""'
            : '',
      }))
    },
  }
  const saida = path.join(tmp, 'telas.mjs')
  await esbuild.build({
    stdin: {
      contents: `export { default as BloqueioAtivacao } from './src/components/BloqueioAtivacao.jsx'
                 export { default as BoasVindas } from './src/screens/BoasVindas.jsx'
                 export { default as Inicio } from './src/screens/Inicio.jsx'`,
      resolveDir: raiz, loader: 'jsx',
    },
    bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', outfile: saida, logLevel: 'silent',
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', 'react-router-dom/server.js'], plugins: [stubs],
  })
  fs.symlinkSync(path.join(raiz, 'node_modules'), path.join(tmp, 'node_modules'), 'junction')
  const t = await import(pathToFileURL(saida).href)
  const React = (await import('react')).default
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { StaticRouter } = await import('react-router-dom/server.js')
  const html = (el, { role = 'master', ativos = [], conta = {}, acesso = {} } = {}) => {
    globalThis.__auth = {
      user: { id: 'u', nome: 'Ana Souza', role, empresa: 'Estúdio A' }, activeEmpresaId: 'e', isEmpresaMaster: role === 'master' || role === 'prolu_admin',
      isProluAdmin: role === 'prolu_admin',
      acesso: { crm: true, minhaPagina: true, baseConhecimento: true, prolu30: role !== 'comum', agenteProlu: role !== 'comum', ...acesso },
    }
    globalThis.__conta = { bonusAtivos: ativos, ativarBonus: async () => ({ error: null }), plano: 'starter', prolu30Ativo: false, ...conta }
    return renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, el))
  }
  const tela = React.createElement('p', { 'data-tela': 'real' }, 'tela real')
  const bloq = (bonus, opts) => html(React.createElement(t.BloqueioAtivacao, { bonus }, tela), opts)

  // cartão de ativação
  const master = bloq('crm_precificacao', { role: 'master' })
  confere('cartão: master vê o botão "Ativar este bônus"', /<button[^>]*>Ativar este bônus<\/button>/.test(master) && !master.includes('data-tela'))
  confere('cartão: nome e descrição do bônus', master.includes('CRM e Precificação') && master.includes(c.BONUS.crm_precificacao.descricao)
    && master.includes(c.BLOQUEIO_ATIVACAO.titulo))
  for (const role of ['gestor', 'comum']) {
    const h = bloq('treinamentos', { role })
    confere(`cartão: ${role} sem botão, com o pedido ao responsável`, !h.includes('<button') && h.includes(c.BLOQUEIO_ATIVACAO.pedir) && !h.includes('data-tela'))
  }
  const adm = bloq('pagina_formulario', { role: 'prolu_admin' })
  confere('cartão: prolu_admin sem botão, com o caminho do Admin', !adm.includes('<button') && adm.includes(c.BLOQUEIO_ATIVACAO.admin))
  confere('bônus ativo: mostra a tela real', bloq('treinamentos', { role: 'comum', ativos: ['treinamentos'] }).includes('data-tela="real"'))
  confere('conta não lida: mostra a tela real', bloq('treinamentos', { role: 'master', ativos: null }).includes('data-tela="real"'))
  confere('cartão sem cadeado nem plano', !/cadeado|upgrade|Disponível no plano/i.test(master))

  // /boas-vindas
  const bv0 = html(React.createElement(t.BoasVindas), { role: 'master', ativos: [] })
  confere('boas-vindas: 3 cartões com "Ativar" para o master', (bv0.match(/<button[^>]*>Ativar<\/button>/g) || []).length === 3)
  confere('boas-vindas: títulos e descrições dos 3 bônus', TODOS.every((k) => bv0.includes(c.BONUS[k].titulo) && bv0.includes(c.BONUS[k].descricao)))
  confere('boas-vindas: progresso "0 de 3"', bv0.includes('0 de 3 ativados') && bv0.includes('aria-valuenow="0"'))
  confere('boas-vindas: "Ir para o início" leva a /', /<a[^>]*href="\/"[^>]*>Ir para o início<\/a>/.test(bv0))
  const bv1 = html(React.createElement(t.BoasVindas), { role: 'master', ativos: ['crm_precificacao'] })
  confere('boas-vindas: "1 de 3" e o ativado sem botão', bv1.includes('1 de 3 ativados') && (bv1.match(/>Ativar<\/button>/g) || []).length === 2
    && bv1.includes('>Ativado<') && bv1.includes('href="/crm"'))
  const bv3 = html(React.createElement(t.BoasVindas), { role: 'master', ativos: TODOS })
  confere('boas-vindas: 3 de 3, nenhum botão Ativar, início disponível', bv3.includes('3 de 3 ativados') && !bv3.includes('>Ativar</button>')
    && bv3.includes('Ir para o início'))
  for (const role of ['gestor', 'comum']) {
    const h = html(React.createElement(t.BoasVindas), { role, ativos: ['treinamentos'] })
    confere(`boas-vindas: ${role} vê o estado e o pedido, sem botão`, !h.includes('<button') && h.includes(c.BOAS_VINDAS.pedir)
      && h.includes('1 de 3 ativados') && h.includes('>Ativado<'))
  }
  const bvA = html(React.createElement(t.BoasVindas), { role: 'prolu_admin', ativos: [] })
  confere('boas-vindas: prolu_admin sem botão, com o caminho do Admin', !bvA.includes('<button') && bvA.includes(c.BOAS_VINDAS.admin))
  confere('boas-vindas: "Abrir" respeita o papel (sem acesso, sem link)',
    !html(React.createElement(t.BoasVindas), { role: 'gestor', ativos: TODOS, acesso: { crm: false, minhaPagina: false } }).includes('href="/crm"'))

  // Início
  const ini = (opts) => html(React.createElement(t.Inicio), opts)
  const i1 = ini({ role: 'master', ativos: ['treinamentos'] })
  confere('Início: "Seus bônus" para o master com 1 de 3, link para /boas-vindas', i1.includes(c.INICIO_BONUS.titulo)
    && i1.includes(c.INICIO_BONUS.texto(1, 3)) && /href="\/boas-vindas"/.test(i1))
  confere('Início: "Seus bônus" logo depois das boas-vindas', i1.indexOf('welcome-title') < i1.indexOf(c.INICIO_BONUS.titulo)
    && i1.indexOf(c.INICIO_BONUS.titulo) < i1.indexOf('Resumo do escritório'))
  confere('Início: "Seus bônus" some com os 3 ativos', !ini({ role: 'master', ativos: TODOS }).includes(c.INICIO_BONUS.titulo))
  confere('Início: "Seus bônus" não aparece para gestor e comum', !ini({ role: 'gestor', ativos: [] }).includes(c.INICIO_BONUS.titulo)
    && !ini({ role: 'comum', ativos: [] }).includes(c.INICIO_BONUS.titulo))
  confere('Início: cartão do Prolu 30 (master, starter) leva a /prolu-30, entre boas-vindas e Resumo',
    i1.includes(c.INICIO_PROLU30.texto) && /<a[^>]*href="\/prolu-30"[^>]*>Conhecer o Prolu 30/.test(i1)
    && i1.indexOf('welcome-title') < i1.indexOf(c.INICIO_PROLU30.texto) && i1.indexOf(c.INICIO_PROLU30.texto) < i1.indexOf('Resumo do escritório'))
  confere('Início: cartão do Prolu 30 sem WhatsApp, número nem preço', !/wa\.me|R\$ 997|5543/.test(i1.slice(i1.indexOf('ini-p30'), i1.indexOf('ini-p30') + 800)))
  confere('Início: Prolu 30 para o gestor no plano pro', ini({ role: 'gestor', conta: { plano: 'pro' } }).includes(c.INICIO_PROLU30.botao))
  confere('Início: sem Prolu 30 no business', !ini({ role: 'master', conta: { plano: 'business' } }).includes(c.INICIO_PROLU30.botao))
  confere('Início: sem Prolu 30 com o Prolu 30 ativo', !ini({ role: 'master', conta: { prolu30Ativo: true } }).includes(c.INICIO_PROLU30.botao))
  confere('Início: sem Prolu 30 para o comum', !ini({ role: 'comum', acesso: { prolu30: false } }).includes(c.INICIO_PROLU30.botao))
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
  delete globalThis.__auth
  delete globalThis.__conta
}

console.log(falhas ? `\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
