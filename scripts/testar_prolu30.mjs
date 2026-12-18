// Testes do Prolu 30 (tela /prolu-30, apresentação, vitrines, admin), sem
// navegador e sem dependência nova:
//
//   node scripts/testar_prolu30.mjs
//
// Confere: item de menu e rota por papel (master e gestor, comum não);
// /plano-pratico redireciona; apresentação sem ativação e lista com ativação
// (renderizando a tela de verdade com React no servidor, via esbuild, que já
// vem com o Vite); botão sem número e preço vazio ficam ocultos; chamada
// "Ou entre no Prolu 30" só para quem não tem o Prolu 30 e só nas vitrines
// do Painel Comercial e dos Indicadores; Plano Prático sem menu nem rota;
// apresentação da 076 (cabeçalho, parágrafo único, bloco de compra com a
// vitrine: preço, próxima turma e botão somem quando vazios); Admin → Vitrine
// do Prolu 30 só para o prolu_admin;
// matriz de planos inalterada (roda o testar_planos); textos sem travessão.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ler = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8').replace(/\r\n/g, '\n')
const existe = (arq) => fs.existsSync(path.join(raiz, arq))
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

const menu = ler('src/components/AppLayout.jsx')
const app = ler('src/App.jsx')
const auth = ler('src/contexts/AuthContext.jsx')
const conta = ler('src/contexts/ContaContext.jsx')
const c = await import(pathToFileURL(path.join(raiz, 'src/content/prolu30.js')).href)

// ── menu e rota por papel ──
{
  const metodo = menu.slice(menu.indexOf("key: 'metodo'"), menu.indexOf("key: 'escritorio'"))
  const itens = [...metodo.matchAll(/\{ to: '([^']+)'/g)].map(m => m[1])
  confere('menu: Prolu 30 na posição do Plano Prático (depois da Base, antes do Cliente Ideal)',
    JSON.stringify(itens) === JSON.stringify(['/base-conhecimento', '/prolu-30', '/cliente-ideal', '/agente-prolu']), itens)
  confere('menu: item "Prolu 30" com o papel prolu30 e sem recurso de plano (sem cadeado)',
    /\{ to: '\/prolu-30', label: 'Prolu 30', Icon: IconPlano, access: 'prolu30' \}/.test(metodo))
  confere('papel: prolu30 = isGestorOuSuperior (mesmo do Plano Prático)', /prolu30:\s+isGestorOuSuperior,/.test(auth))
  // master e gestor sim, comum não: a regra de isGestorOuSuperior
  const def = auth.match(/const isGestorOuSuperior = ([^\n]+)/)?.[1]?.trim()
  confere('papel: isGestorOuSuperior = gestor ou master (comum fica de fora)', def === 'isGestor || isEmpresaMaster', def)
  confere('papel: isGestor é só o gestor', /const isGestor = [^\n]*role === 'gestor'/.test(auth))
  confere('rota: /prolu-30 com RotaProtegida de prolu30 e sem BloqueioPlano',
    app.includes('<Route path="/prolu-30" element={<RotaProtegida temAcesso={acesso.prolu30}><Prolu30 /></RotaProtegida>} />'))
  confere('rota: /plano-pratico redireciona para /prolu-30',
    app.includes('<Route path="/plano-pratico" element={<Navigate to="/prolu-30" replace />} />'))
  confere('admin: /admin/plano-pratico-padrao redireciona para as Tarefas do Prolu 30',
    app.includes('<Route path="/admin/plano-pratico-padrao" element={<Navigate to="/admin/prolu30-tarefas" replace />} />')
    && app.includes('<Route path="/admin/prolu30-tarefas" element={<AdminProlu30Tarefas />} />'))
  confere('admin: rota /admin/prolu30-vitrine', app.includes('<Route path="/admin/prolu30-vitrine" element={<AdminProlu30Vitrine />} />'))
  const admNav = menu.slice(menu.indexOf('const ADMIN_NAV'), menu.indexOf(']', menu.indexOf('const ADMIN_NAV')))
  const admItens = [...admNav.matchAll(/\{ to: '([^']+)'/g)].map(m => m[1])
  confere('admin: "Vitrine do Prolu 30" logo depois de "Tarefas do Prolu 30", só no menu do admin',
    admItens.indexOf('/admin/prolu30-vitrine') === admItens.indexOf('/admin/prolu30-tarefas') + 1
    && admNav.includes("label: 'Vitrine do Prolu 30'")
    && !menu.slice(menu.indexOf('const NAV_SECTIONS'), menu.indexOf('const ADMIN_NAV')).includes('prolu30-vitrine'), admItens)
  confere('admin vitrine: tela some sem prolu_admin e grava só pela RPC', ler('src/screens/admin/AdminProlu30Vitrine.jsx').includes('if (!isProluAdmin) return null')
    && ler('src/screens/admin/AdminProlu30Vitrine.jsx').includes("supabase.rpc('salvar_prolu30_vitrine'"))
  confere('admin escritório: a turma do escritório explica que é interna e diferente da vitrine',
    ler('src/screens/admin/AdminProlu30Escritorio.jsx').includes('{T.turmaAjuda}') && /interna/.test(c.PROLU30_ADMIN.turmaAjuda) && /Vitrine do Prolu 30/.test(c.PROLU30_ADMIN.turmaAjuda))
  confere('admin: menu "Tarefas do Prolu 30" no lugar do "Plano Prático padrão"',
    menu.includes("{ to: '/admin/prolu30-tarefas', label: 'Tarefas do Prolu 30', Icon: IconPlano }") && !menu.includes('Plano Prático padrão'))
}

// ── Plano Prático desativado (backup intacto, sem menu nem rota ativa) ──
{
  const codigo = semComentarios(app) + semComentarios(menu)
  confere('Plano Prático: nenhum item de menu', !semComentarios(menu).includes("'/plano-pratico'") && !/label: 'Plano Prático'/.test(menu))
  confere('Plano Prático: nenhuma tela importada', !/PlanoPratico\.jsx|AdminPlanoPraticoPadrao\.jsx/.test(codigo))
  confere('Plano Prático: saiu de src/screens', !existe('src/screens/PlanoPratico.jsx') && !existe('src/screens/admin/AdminPlanoPraticoPadrao.jsx'))
  for (const arq of ['PlanoPratico.jsx', 'AdminPlanoPraticoPadrao.jsx', 'PlanoPratico.css', 'AdminPlanoPraticoPadrao.css', 'LEIAME.md']) {
    confere(`backup: src/desativado/plano-pratico/${arq} existe`, existe(`src/desativado/plano-pratico/${arq}`))
  }
  for (const arq of ['PlanoPratico.jsx', 'AdminPlanoPraticoPadrao.jsx']) {
    confere(`backup: ${arq} marcado como DESATIVADO no topo`, /^\/\/ [═]+\n\/\/ DESATIVADO desde a migration_075/.test(ler(`src/desativado/plano-pratico/${arq}`)))
  }
  confere('backup: a tela antiga continua usando plano_tags e plano_acoes',
    ler('src/desativado/plano-pratico/PlanoPratico.jsx').includes("supabase.from('plano_acoes')"))
  const usos = []
  for (const dir of ['src/screens', 'src/components', 'src/contexts']) {
    const andar = (d) => fs.readdirSync(path.join(raiz, d), { withFileTypes: true }).forEach(e => {
      const p = `${d}/${e.name}`
      if (e.isDirectory()) andar(p)
      else if (/\.jsx?$/.test(e.name) && /from\(['"]plano_(tags|acoes)['"]\)/.test(ler(p))) usos.push(p)
    })
    andar(dir)
  }
  confere('nenhuma tela em uso lê plano_tags ou plano_acoes', usos.length === 0, usos)
  confere('Início: resumo lê prolu30_acoes (não plano_acoes)', ler('src/screens/Inicio.jsx').includes("from('prolu30_acoes')"))
}

// ── ContaContext ──
{
  confere('conta: prolu30Ativo vem de conta_atual().prolu30_ativo', conta.includes('data?.prolu30_ativo === true'))
  confere('conta: entrando como escritório, lê empresa_prolu30 daquele escritório (sem forçar)',
    conta.includes(".from('empresa_prolu30').select('ativo').eq('empresa_id', impersonatedEmpresaId)")
    && conta.includes('p30?.data?.ativo === true'))
  confere('conta: expõe prolu30Ativo booleano', conta.includes('prolu30Ativo: conta?.prolu30Ativo === true,'))
}

// ── textos ──
{
  confere('constantes antigas PROLU30_WHATSAPP e PROLU30_PRECO_TEXTO não existem mais',
    !('PROLU30_WHATSAPP' in c) && !('PROLU30_PRECO_TEXTO' in c))
  const usosAntigos = []
  const andarSrc = (d) => fs.readdirSync(path.join(raiz, d), { withFileTypes: true }).forEach(e => {
    const p = `${d}/${e.name}`
    if (e.isDirectory()) andarSrc(p)
    else if (/\.(jsx?|css)$/.test(e.name) && /PROLU30_WHATSAPP|PROLU30_PRECO_TEXTO|Primeira turma de 15\/01/.test(ler(p))) usosAntigos.push(p)
  })
  andarSrc('src')
  confere('nenhum arquivo usa as constantes antigas nem "Primeira turma de 15/01 a 15/02"', usosAntigos.length === 0, usosAntigos)
  confere('link do WhatsApp: sem número = sem link', c.linkWhatsappProlu30({ escritorio: 'X' }) === null
    && c.linkWhatsappProlu30({ numero: ' ' }) === null && c.linkWhatsappProlu30({ numero: null }) === null)
  const l = c.linkWhatsappProlu30({ escritorio: 'Estúdio Teste', numero: '+55 (43) 99111-5017' })
  const msg = l && decodeURIComponent(l.split('?text=')[1])
  confere('link do WhatsApp: número limpo e a mensagem exata', !!l && l.startsWith('https://wa.me/5543991115017?text=')
    && msg === 'Olá! Quero participar do Prolu 30.\nEscritório: Estúdio Teste\nOrigem: tela prolu 30', msg)
  confere('link do WhatsApp: codificado com encodeURIComponent', l === 'https://wa.me/5543991115017?text='
    + encodeURIComponent('Olá! Quero participar do Prolu 30.\nEscritório: Estúdio Teste\nOrigem: tela prolu 30'))
  const A = c.PROLU30_APRESENTACAO
  confere('apresentação: título mantido', A.titulo === 'Mais pedidos de orçamento. Mais projetos fechados.')
  confere('apresentação: subtítulo novo', A.subtitulo === '30 dias para implementar uma estrutura comercial no seu escritório.')
  confere('apresentação: parágrafo com o texto exato', A.paragrafo === 'Em 30 dias você sai com o processo de atendimento, o roteiro de reunião, a proposta, a precificação, o perfil do Instagram e o conteúdo de atração prontos e funcionando.')
  confere('apresentação: "Próxima turma: <valor>" sem data de término', A.turma('15/01') === 'Próxima turma: 15/01')
  confere('apresentação: botão "Quero participar"', A.botao === 'Quero participar')
  confere('apresentação: sem as seções antigas no texto', !('paraQuem' in A) && !('frentes' in A) && !('comoFunciona' in A)
    && !/Para quem é|Como funciona|O que você faz em 30 dias/.test(ler('src/content/prolu30.js') + ler('src/screens/Prolu30.jsx')))

  const todos = []
  const juntar = (v) => {
    if (typeof v === 'string') todos.push(v)
    else if (typeof v === 'function') todos.push(String(v('Escritório X')))
    else if (v && typeof v === 'object') Object.values(v).forEach(juntar)
  }
  juntar(c)
  confere('textos do Prolu 30 sem travessão', !todos.some(t => /[—–]/.test(t)), todos.filter(t => /[—–]/.test(t)))
  confere('textos sem "não é X, é Y"', !todos.some(t => /não é [^.]*, é /i.test(t)))
  confere('textos sem garantia, vagas, depoimento ou promessa', !todos.some(t => /garant|vaga|depoimento|resultado garantido/i.test(t)))
  const apres = []
  const juntarA = (v) => { if (typeof v === 'string') apres.push(v); else if (typeof v === 'function') apres.push(String(v('15/01'))); else if (v && typeof v === 'object') Object.values(v).forEach(juntarA) }
  juntarA(c.PROLU30_APRESENTACAO)
  confere('apresentação: nenhum preço fixo no texto (o preço vem da vitrine)', !apres.some(t => /R\$/.test(t)))
  // telas novas sem travessão em texto visível (fora de comentários)
  for (const arq of ['src/screens/Prolu30.jsx', 'src/components/listaAcoes/ListaAcoes.jsx', 'src/screens/admin/AdminProlu30Escritorio.jsx', 'src/screens/admin/AdminProlu30Vitrine.jsx']) {
    confere(`${arq}: sem travessão fora de comentários`, !/[—–]/.test(semComentarios(ler(arq))))
  }
  confere('admin: confirmação nomeia o escritório', c.PROLU30_ADMIN.confirmarAtivarTitulo('Estúdio X').includes('Estúdio X')
    && c.PROLU30_ADMIN.confirmarDesativarTitulo('Estúdio X').includes('Estúdio X'))
}

// ── páginas públicas nunca falam de Prolu 30 ──
for (const arq of ['src/screens/FormularioPublico.jsx', 'src/screens/MinhaPaginaPublica.jsx']) {
  confere(`${arq}: sem Prolu 30`, !/prolu ?30|prolu30/i.test(ler(arq)))
}

// ── render de verdade (React no servidor) ──
const esbuild = await import('esbuild')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prolu30-'))
try {
  const stubs = {
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: /contexts\/ContaContext\.jsx$/ }, () => ({ path: 'conta', namespace: 'stub' }))
      b.onResolve({ filter: /contexts\/AuthContext\.jsx$/ }, () => ({ path: 'auth', namespace: 'stub' }))
      b.onResolve({ filter: /contexts\/ToastContext\.jsx$/ }, () => ({ path: 'toast', namespace: 'stub' }))
      b.onResolve({ filter: /services\/supabaseClient\.js$/ }, () => ({ path: 'supa', namespace: 'stub' }))
      b.onResolve({ filter: /listaAcoes\/ListaAcoes\.jsx$/ }, () => ({ path: 'lista', namespace: 'stub' }))
      b.onResolve({ filter: /\.css$/ }, () => ({ path: 'css', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({
        loader: 'jsx',
        contents: a.path === 'conta' ? 'export const useConta = () => globalThis.__conta'
          : a.path === 'auth' ? 'export const useAuth = () => globalThis.__auth || {}'
          : a.path === 'toast' ? 'export const useToast = () => () => {}'
          : a.path === 'supa' ? 'export const supabaseReady = false; export const supabase = {}'
          : a.path === 'lista' ? 'export default function ListaAcoes(p) { return <div data-lista={p.tabelas.acoes} data-titulo={p.textos.titulo} /> }'
            : '',
      }))
    },
  }
  const saida = path.join(tmp, 'telas.mjs')
  await esbuild.build({
    stdin: {
      contents: `export { default as Prolu30, Prolu30Apresentacao } from './src/screens/Prolu30.jsx'
                 export { default as AdminProlu30Vitrine } from './src/screens/admin/AdminProlu30Vitrine.jsx'
                 export { CartaoVitrine } from './src/components/BloqueioPlano.jsx'`,
      resolveDir: raiz, loader: 'jsx',
    },
    bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', outfile: saida, logLevel: 'silent',
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', 'react-router-dom/server.js'], plugins: [stubs],
  })
  // o bundle importa react do projeto
  fs.symlinkSync(path.join(raiz, 'node_modules'), path.join(tmp, 'node_modules'), 'junction')
  const t = await import(pathToFileURL(saida).href)
  const React = (await import('react')).default
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { StaticRouter } = await import('react-router-dom/server.js')
  const html = (el, contaFake) => {
    globalThis.__conta = contaFake
    return renderToStaticMarkup(React.createElement(StaticRouter, { location: '/' }, el))
  }
  const titulo = c.PROLU30_APRESENTACAO.titulo

  const P = c.PROLU30_APRESENTACAO
  const vit = { proxima_turma: '15/01', preco_texto: 'R$ 997,00', whatsapp: '5543991115017' }
  const ap = (vitrine) => html(React.createElement(t.Prolu30Apresentacao, { escritorio: 'Estúdio A', vitrine }), {})

  // sem ativação: a tela monta a apresentação (no servidor a vitrine ainda está "carregando")
  const naoAtivo = html(React.createElement(t.Prolu30), { prolu30Ativo: false, conta: { nome: 'Estúdio A' }, planoLibera: () => true })
  confere('sem ativação: mostra a apresentação', naoAtivo.includes(titulo) && naoAtivo.includes(P.paragrafo))
  confere('sem ativação: não mostra a lista', !naoAtivo.includes('data-lista'))
  confere('carregando a vitrine: sem preço, turma e botão, com espaço reservado', !naoAtivo.includes('wa.me') && !naoAtivo.includes('Próxima turma')
    && naoAtivo.includes('p30-reserva-cta') && naoAtivo.includes('p30-reserva-compra') && naoAtivo.includes('aria-busy="true"'))
  confere('apresentação: sem menção a plano ou upgrade', !/upgrade|Disponível no plano|Fale com o comercial/i.test(naoAtivo))

  const ativo = html(React.createElement(t.Prolu30), { prolu30Ativo: true, conta: { nome: 'Estúdio A' } })
  confere('ativo: mostra a lista com as tabelas do Prolu 30', ativo.includes('data-lista="prolu30_acoes"') && ativo.includes('data-titulo="Prolu 30"'))
  confere('ativo: não mostra a apresentação', !ativo.includes(titulo))

  // vitrine completa
  const cheia = ap(vit)
  const secoes = cheia.match(/<section\b/g) || []
  confere('estrutura: cabeçalho + parágrafo + bloco de compra (2 seções e 1 header)', secoes.length === 2 && (cheia.match(/<header\b/g) || []).length === 1, secoes.length)
  confere('estrutura: cabeçalho com selo, título e subtítulo', cheia.includes(`>${P.selo}</span>`) && cheia.includes(`>${P.titulo}</h1>`) && cheia.includes(`>${P.subtitulo}</p>`))
  confere('estrutura: parágrafo único com o texto exato', cheia.includes(`<p class="p30-paragrafo">${P.paragrafo}</p>`))
  confere('estrutura: nenhuma lista de itens', !/<(ul|ol|li)\b/.test(cheia))
  confere('estrutura: sem "Para quem é", "Como funciona", "O que você faz em 30 dias"', !/Para quem é|Como funciona|O que você faz em 30 dias/.test(cheia))
  confere('compra: preço, "Próxima turma: 15/01" e botão, nessa ordem', cheia.includes('<p class="p30-preco">R$ 997,00</p>')
    && cheia.includes('<p class="p30-turma">Próxima turma: 15/01</p>')
    && cheia.indexOf('p30-preco') < cheia.indexOf('p30-turma') && cheia.indexOf('p30-turma') < cheia.lastIndexOf('Quero participar'))
  const botoes = cheia.match(/<a [^>]*href="https:\/\/wa\.me\/5543991115017\?text=[^"]+"[^>]*>Quero participar<\/a>/g) || []
  confere('botão "Quero participar" no topo e no bloco de compra', botoes.length === 2, botoes.length)
  confere('botão: nova aba com a mensagem do escritório', botoes.every(b => b.includes('target="_blank"') && b.includes('rel="noopener noreferrer"')
    && b.includes('Quero%20participar%20do%20Prolu%2030') && b.includes('Est%C3%BAdio%20A') && b.includes('Origem%3A%20tela%20prolu%2030')))
  confere('sem garantia, depoimento, vagas ou "Primeira turma"', !/garant|depoimento|vaga|Primeira turma|15\/02/i.test(cheia))

  // vazios
  const nada = ap({ proxima_turma: null, preco_texto: '', whatsapp: null })
  confere('vitrine vazia: sem preço, turma, botão e sem bloco de compra', !nada.includes('p30-preco') && !nada.includes('Próxima turma')
    && !nada.includes('wa.me') && !nada.includes('p30-compra') && nada.includes(P.paragrafo))
  const semPreco = ap({ ...vit, preco_texto: '  ' })
  confere('preço vazio: esconde só o preço', !semPreco.includes('p30-preco') && semPreco.includes('Próxima turma: 15/01') && semPreco.includes('wa.me'))
  const semTurma = ap({ ...vit, proxima_turma: '' })
  confere('próxima turma vazia: esconde só a linha', !semTurma.includes('Próxima turma') && semTurma.includes('R$ 997,00') && semTurma.includes('wa.me'))
  const semWhats = ap({ ...vit, whatsapp: null })
  confere('WhatsApp vazio: esconde o botão (topo e fim), mostra o resto', !semWhats.includes('wa.me') && !semWhats.includes('Quero participar')
    && semWhats.includes('R$ 997,00') && semWhats.includes('Próxima turma: 15/01'))
  const erroVit = ap({})
  confere('erro ao ler a vitrine: página só com o texto', !erroVit.includes('p30-compra') && !erroVit.includes('wa.me') && erroVit.includes(P.paragrafo))

  // Admin → Vitrine: só prolu_admin
  globalThis.__auth = { isProluAdmin: false }
  const admNao = html(React.createElement(t.AdminProlu30Vitrine), {})
  globalThis.__auth = { isProluAdmin: true }
  const admSim = html(React.createElement(t.AdminProlu30Vitrine), {})
  delete globalThis.__auth
  confere('admin vitrine: não aparece para quem não é prolu_admin', admNao === '', admNao.slice(0, 120))
  confere('admin vitrine: aparece para o prolu_admin', admSim.includes(c.PROLU30_VITRINE_ADMIN.titulo), admSim.slice(0, 200))

  const contaV = (p30) => ({ prolu30Ativo: p30, planoLibera: () => false })
  for (const r of ['painel_comercial', 'indicadores']) {
    const sem = html(React.createElement(t.CartaoVitrine, { recurso: r }), contaV(false))
    confere(`vitrine ${r} sem Prolu 30: chamada secundária para /prolu-30`, sem.includes('href="/prolu-30"') && sem.includes('Ou entre no Prolu 30'))
    confere(`vitrine ${r}: chamada do plano Pro continua a principal (antes)`,
      sem.includes('Disponível no plano <em>Pro</em>') && sem.indexOf('Fazer upgrade') < sem.indexOf('Ou entre no Prolu 30'))
    const com = html(React.createElement(t.CartaoVitrine, { recurso: r }), contaV(true))
    confere(`vitrine ${r} com Prolu 30 ativo: sem chamada secundária`, !com.includes('Prolu 30') && com.includes('Fazer upgrade'))
  }
  for (const r of ['gestao_projetos', 'equipe_convites', 'base_propria', 'kb_painel', 'selo_removivel']) {
    const v = html(React.createElement(t.CartaoVitrine, { recurso: r }), contaV(false))
    confere(`vitrine ${r}: sem chamada do Prolu 30`, !v.includes('Prolu 30'))
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
  delete globalThis.__conta
}

// ── matriz de planos inalterada ──
{
  const r = spawnSync(process.execPath, [path.join(raiz, 'scripts/testar_planos.mjs')], { encoding: 'utf8' })
  confere('testar_planos continua passando', r.status === 0, (r.stdout || '') + (r.stderr || ''))
  const pl = await import(pathToFileURL(path.join(raiz, 'src/utils/planos.js')).href)
  confere('Prolu 30 não virou recurso nem plano', !Object.keys(pl.RECURSOS).some(k => /prolu30/.test(k)) && !pl.PLANOS.some(p => /prolu/.test(p)))
}

// ── migration 075 (texto) ──
{
  const m = ler('supabase/migration_075_prolu30.sql')
  confere('075: transação única e recarrega o esquema', /^begin;$/m.test(m) && /notify pgrst, 'reload schema';\s*commit;\s*$/.test(m))
  confere('075: conta_atual ganha prolu30_ativo', m.includes('returns table (empresa_id uuid, nome text, plano text, status_conta text, prolu30_ativo boolean)'))
  confere('075: não altera nada do Plano Prático', !/(alter|drop|create|delete from|update|insert into)\s+[^;\n]*\bplano_(tags|acoes|modelo_\w+)\b/i.test(m.replace(/^--.*$/gm, '')))
  confere('075: não copia dados do Plano Prático', !/from\s+plano_(tags|acoes)/i.test(m.replace(/^--.*$/gm, '')))
  // modelo vazio: sai ANTES de gravar a marca de cópia
  const copiar = m.slice(m.indexOf('create or replace function copiar_prolu30_modelo'), m.indexOf('revoke all on function copiar_prolu30_modelo'))
  const iVazio = copiar.indexOf('if not exists (select 1 from prolu30_modelo_tags) and not exists (select 1 from prolu30_modelo_acoes) then')
  const iMarca = copiar.indexOf('update empresa_prolu30 set acoes_copiadas_em = now()')
  confere('075: modelo vazio não grava a marca de cópia', iVazio > 0 && iMarca > iVazio
    && /prolu30_modelo_acoes\) then\s+return 0;\s+end if;/.test(copiar))
}

// ── migration 076 (texto) ──
{
  const m = ler('supabase/migration_076_prolu30_vitrine.sql')
  const sql = m.replace(/^--.*$/gm, '')
  confere('076: transação única e recarrega o esquema', /^begin;$/m.test(m) && /notify pgrst, 'reload schema';\s*commit;\s*$/.test(m))
  confere('076: uma linha só (id boolean, padrão true, check (id))', /id boolean primary key default true check \(id\)/.test(m))
  confere('076: valores iniciais sem sobrescrever o que o Admin salvou',
    m.includes("values (true, '15/01', 'R$ 997,00', '5543991115017')\non conflict (id) do nothing;"))
  confere('076: não mexe em nada da 075', !/(alter|drop|create|delete from|update|insert into|grant|revoke)\s+[^;\n]*\b(empresa_prolu30|prolu30_(tags|acoes|modelo_\w+)|conta_atual|ativar_prolu30|desativar_prolu30|copiar_prolu30_modelo|empresa_tem_prolu30)\b/i.test(sql))
  confere('076: sem gravação direta e sem anon', /revoke all on prolu30_vitrine from anon;/.test(m)
    && /revoke insert, update, delete, truncate on prolu30_vitrine from authenticated;/.test(m))
}

// ── admin: escritório ativado com o modelo vazio pode receber as tarefas depois ──
{
  const adm = ler('src/screens/admin/AdminProlu30Escritorio.jsx')
  const T = c.PROLU30_ADMIN
  confere('admin: "sem tarefas" = ativo e sem a marca de cópia', adm.includes('const semTarefas = ativo && primeira'))
  confere('admin: botão "Copiar as tarefas" só com semTarefas e chama ativar_prolu30',
    adm.includes("{semTarefas && <button className=\"btn-confirm\" onClick={() => abrir('ativar')}>{T.copiar}</button>}")
    && adm.includes("supabase.rpc('ativar_prolu30'"))
  confere('admin: copiar não pede turma (não muda a turma)', adm.includes("{confirmar === 'ativar' && !semTarefas && ("))
  confere('admin: aviso quando a ativação não copiou (modelo vazio)', adm.includes('if (!data?.acoes_copiadas_em) toast(T.modeloVazio(escritorio.nome))'))
  confere('admin: textos de copiar nomeiam o escritório', T.confirmarCopiarTitulo('Estúdio X').includes('Estúdio X')
    && T.modeloVazio('Estúdio X').includes('Estúdio X') && T.copiar === 'Copiar as tarefas')
}

console.log(falhas ? `\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
