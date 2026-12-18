// Testes da matriz plano x recurso (src/utils/planos.js) e do espelho no
// banco (empresa_libera, versão atual: migration_074), sem navegador e sem
// dependência nova:
//
//   node scripts/testar_planos.mjs
//
// Confere: o Método Prolu (Cliente Ideal, Agente Prolu e Base de
// Conhecimento; o Plano Prático foi desativado na migration_075) é do
// Starter; todos os outros recursos ficam com o plano mínimo de antes; o
// CASE de empresa_libera() na migration_074 é igual a RECURSOS; o comparativo de /planos mostra o método no Starter; menu e rotas
// continuam com a mesma regra de papel.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pl = await import(pathToFileURL(path.join(raiz, 'src/utils/planos.js')).href)
const ler = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8')

let falhas = 0
let total = 0
function confere(nome, ok, detalhe) {
  total++
  if (ok) return
  falhas++
  console.log(`FALHOU  ${nome}${detalhe !== undefined ? `\n        ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`)
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ── matriz ──
// plano mínimo de cada recurso ANTES da migration_074 (para provar que só o
// método mudou)
const ANTES = {
  crm_precificacao: 'starter', minha_pagina: 'starter', formularios_whatsapp: 'starter', base_conhecimento: 'starter',
  selo_removivel: 'pro', painel_comercial: 'pro', indicadores: 'pro',
  equipe_convites: 'business', base_propria: 'business', kb_painel: 'business', gestao_projetos: 'business',
  ferramentas_mentoria: 'mentoria',
}
const METODO = ['ferramentas_mentoria', 'base_conhecimento']
{
  confere('recursos: mesma lista de antes', igual(Object.keys(pl.RECURSOS).sort(), Object.keys(ANTES).sort()), Object.keys(pl.RECURSOS))
  for (const r of METODO) {
    confere(`método: ${r} no Starter`, pl.planoMinimo(r) === 'starter')
    confere(`método: ${r} liberado em todos os planos`, pl.PLANOS.every(p => pl.planoLibera(p, r)))
  }
  const mudaram = Object.keys(ANTES).filter(r => pl.planoMinimo(r) !== ANTES[r])
  confere('só ferramentas_mentoria mudou de plano', igual(mudaram, ['ferramentas_mentoria']), mudaram)
  for (const r of Object.keys(ANTES).filter(x => !METODO.includes(x))) {
    const linha = pl.PLANOS.map(p => pl.planoLibera(p, r))
    const esperado = pl.PLANOS.map(p => pl.nivelPlano(p) >= pl.nivelPlano(ANTES[r]))
    confere(`sem mudança: ${r}`, igual(linha, esperado), linha)
  }
  confere('recurso desconhecido continua fechado', !pl.planoLibera('consultoria', 'recurso_inexistente') && !pl.planoLibera('starter', undefined))
  confere('plano inválido continua fechado', !pl.planoLibera('gratis', 'ferramentas_mentoria') && !pl.planoLibera(undefined, 'ferramentas_mentoria'))
}

// ── espelho no banco ──
{
  const sql = ler('supabase/migration_074_metodo_prolu_starter.sql')
  const corpo = sql.slice(sql.indexOf('create or replace function empresa_libera'))
  const banco = Object.fromEntries([...corpo.matchAll(/when '([a-z_]+)'\s+then '([a-z]+)'/g)].map(m => [m[1], m[2]]))
  // no banco só ficam os recursos que bloqueiam algo; os do Starter "de
  // sempre" ficam de fora (empresa_libera nunca é chamada para eles)
  const doApp = Object.fromEntries(Object.entries(pl.RECURSOS)
    .filter(([r]) => !['crm_precificacao', 'minha_pagina', 'formularios_whatsapp', 'base_conhecimento'].includes(r))
    .map(([r, v]) => [r, v.plano]))
  confere('banco (074) = app, recurso a recurso', igual(Object.keys(banco).sort().map(k => [k, banco[k]]), Object.keys(doApp).sort().map(k => [k, doApp[k]])), { banco, doApp })
  confere('banco: conta precisa estar ativa', /e\.status_conta = 'ativa'/.test(corpo))
  confere('banco: termina recarregando o esquema', /notify pgrst, 'reload schema';\s*$/.test(sql))
  confere('planos.js aponta para a versão atual da função', ler('src/utils/planos.js').includes('supabase/migration_074_metodo_prolu_starter.sql'))
}

// ── comparativo de /planos ──
{
  const metodo = pl.COMPARATIVO.find(g => g.grupo === 'Método Prolu')
  const linha = (rotulo) => metodo?.itens.find(i => i.rotulo === rotulo)
  // Plano Prático saiu do comparativo na migration_075 (desativado; Prolu 30 não é plano)
  confere('comparativo: sem a linha "Plano Prático"', !linha('Plano Prático'))
  for (const r of ['Base de Conhecimento', 'Cliente Ideal', 'Agente Prolu']) {
    confere(`comparativo: "${r}" disponível no Starter`, !!linha(r) && pl.planoDaLinha(linha(r)) === 'starter')
  }
  confere('comparativo: base do escritório e painel da equipe continuam no Business',
    pl.planoDaLinha(linha('Base de conhecimento do escritório')) === 'business' && pl.planoDaLinha(linha('Painel de progresso da equipe')) === 'business')
  confere('comparativo: grupos e linhas iguais', igual(pl.COMPARATIVO.map(g => [g.grupo, g.itens.length]), [['Comercial', 6], ['Projetos', 3], ['Método Prolu', 5], ['Escritório', 1]]))
}

// ── menu e rotas: mesma regra de papel ──
{
  const menu = ler('src/components/AppLayout.jsx')
  const app = ler('src/App.jsx')
  const auth = ler('src/contexts/AuthContext.jsx')
  for (const [rota, acesso] of [['cliente-ideal', 'clienteIdeal'], ['agente-prolu', 'agenteProlu']]) {
    confere(`menu: /${rota} com o mesmo papel e recurso`, new RegExp(`to: '/${rota}'[^}]*access: '${acesso}', recurso: 'ferramentas_mentoria'`).test(menu))
    confere(`rota: /${rota} com RotaProtegida de papel`, app.includes(`<RotaProtegida temAcesso={acesso.${acesso}}><BloqueioPlano recurso="ferramentas_mentoria">`))
  }
  // Plano Prático desativado (migration_075): sem menu, rota só redireciona
  confere('Plano Prático: sem item de menu e /plano-pratico só redireciona',
    !menu.includes("to: '/plano-pratico'") && app.includes('<Route path="/plano-pratico" element={<Navigate to="/prolu-30" replace />} />'))
  confere('papéis: Cliente Ideal e Agente Prolu para gestor ou superior',
    /clienteIdeal:\s+isGestorOuSuperior/.test(auth) && /agenteProlu:\s+isGestorOuSuperior/.test(auth))
}

console.log(falhas ? `\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
