// Testes da regra única dos fechamentos (migration_071) e da criação
// idempotente dos indicadores padrão (migration_070), sem navegador e sem
// banco:
//
//   node scripts/testar_fechamentos.mjs
//
// Confere: valor = só o "Valor de fechamento" (vazio fica fora da soma e do
// ticket; R$ 0 soma 0 e fica fora do ticket); ticket = total ÷ fechados com
// valor > 0 ("—" sem nenhum); fechamentosLocais (modo demonstração) igual à
// regra; que as telas usam a regra única (nenhuma soma a proposta para
// fechados, nenhuma reserva na proposta em JS ou SQL) e que a criação dos
// padrão é idempotente (função SQL com on conflict + índice único; a tela não
// grava mais "tem 0, então grava").

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fe = await import(pathToFileURL(path.join(raiz, 'src/utils/fechamento.js')).href)
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8')

let falhas = 0
let total = 0
function confere(nome, ok, detalhe) {
  total++
  if (ok) return
  falhas++
  console.log(`FALHOU  ${nome}${detalhe !== undefined ? `\n        ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`)
}
const perto = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9

// ── valor de um fechado ──
confere('valor: o de fechamento', fe.valorEfetivoFechamento(900) === 900 && fe.valorEfetivoFechamento('1234.5') === 1234.5)
confere('valor: vazio = null (sem reserva na proposta)', [null, undefined, '', '  '].every(v => fe.valorEfetivoFechamento(v) === null))
confere('valor: R$ 0 é 0', fe.valorEfetivoFechamento(0) === 0 && fe.valorEfetivoFechamento('0') === 0)
confere('valor: a função não aceita mais a proposta como 2º argumento', fe.valorEfetivoFechamento(null, 700) === null)

// ── totais e ticket ──
{
  const t = fe.totaisFechamentos([{ valor: 1000 }, { valor: 500 }])
  confere('ticket: com valor (1000 + 500) ÷ 2', t.qtd === 2 && t.valor === 1500 && t.qtdComValor === 2 && t.ticket === 750, t)
}
{
  const t = fe.totaisFechamentos([{ valor: 1000 }, { valor: null }])
  confere('ticket: vazio conta como fechado, fica fora da soma e do ticket', t.qtd === 2 && t.valor === 1000 && t.qtdComValor === 1 && t.qtdSemValor === 1 && t.ticket === 1000, t)
}
{
  const t = fe.totaisFechamentos([{ valor: 1000 }, { valor: 0 }])
  confere('ticket: R$ 0 conta, soma 0, fica fora do ticket e NÃO é "sem valor"', t.qtd === 2 && t.valor === 1000 && t.qtdComValor === 1 && t.qtdSemValor === 0 && t.ticket === 1000, t)
}
{
  const t = fe.totaisFechamentos([{ valor: 0 }, { valor: null }, { valor: '' }])
  confere('ticket: nenhum fechado com valor > 0 → null ("—"), sem dividir por zero', t.qtd === 3 && t.valor === 0 && t.qtdComValor === 0 && t.qtdSemValor === 2 && t.ticket === null, t)
}
{
  const t = fe.totaisFechamentos([])
  confere('ticket: sem fechados → tudo 0 e ticket null', t.qtd === 0 && t.valor === 0 && t.ticket === null, t)
  confere('ticket: lista nula não quebra', fe.totaisFechamentos(null).qtd === 0)
}
confere('ticketMedio(valor, qtdComValor): 0 → null; senão divide', fe.ticketMedio(1000, 0) === null && fe.ticketMedio(900, 2) === 450)
{
  // Melina (15/12/2026): 23 fechados, R$ 319.580,00 — sem vazios, ticket = soma ÷ 23
  const lista = Array.from({ length: 23 }, (_, i) => ({ valor: i === 0 ? 319580 - 22 * 13000 : 13000 }))
  const t = fe.totaisFechamentos(lista)
  confere('soma de fechados: 23 itens somando 319.580,00', t.qtd === 23 && perto(t.valor, 319580) && perto(t.ticket, 319580 / 23), t)
}
{
  // texto vindo do banco (numeric chega como string em alguns caminhos)
  const t = fe.totaisFechamentos([{ valor: '1500.50' }, { valor: '0' }, { valor: null }])
  confere('soma de fechados: aceita texto numérico', perto(t.valor, 1500.5) && t.qtdComValor === 1 && t.qtdSemValor === 1, t)
}

// ── modo demonstração: mesma regra ──
{
  const ids = { status: 's', dataFechamento: 'd', valor: 'p', valorFechamento: 'f' }
  const rows = [
    { id: 'a', s: 'Fechado', d: '2026-03-10', p: 1000, f: 900 },
    { id: 'b', s: 'Fechado', d: '2026-03-10', p: 500, f: 0 },
    { id: 'c', s: 'Fechado', d: '2026-03-10', p: 700 },             // sem valor de fechamento
    { id: 'd', s: 'Aguardando', d: '2026-03-10', p: 300, f: 300 },  // não é fechado
    { id: 'e', s: 'Fechado', d: '2025-12-31', p: 100, f: 100 },     // fora do período
  ]
  const l = fe.fechamentosLocais(rows, ids, '2026-01-01', '2026-12-31')
  confere('fechamentosLocais: só fechados do período', l.map(x => x.linhaId).join() === 'a,b,c', l)
  confere('fechamentosLocais: valor = fechamento; vazio = null (proposta 700 ignorada)',
    l[0].valor === 900 && l[1].valor === 0 && l[2].valor === null && l[2].valorProposta === 700, l)
  const t = fe.totaisFechamentos(l)
  confere('fechamentosLocais + totais: 3 fechados, R$ 900, ticket 900, 1 sem valor', t.qtd === 3 && t.valor === 900 && t.ticket === 900 && t.qtdSemValor === 1, t)
  const semColuna = fe.fechamentosLocais(rows, { status: 's', dataFechamento: 'd', valor: 'p' }, '2026-01-01', '2026-12-31')
  confere('fechamentosLocais: escritório sem a coluna de fechamento → valores vazios, nunca a proposta', semColuna.every(x => x.valor === null), semColuna)
  const semProposta = fe.fechamentosLocais(rows, { status: 's', dataFechamento: 'd', valorFechamento: 'f' }, '2026-01-01', '2026-12-31')
  confere('fechamentosLocais: o fechado não depende da coluna de proposta', semProposta[0].valor === 900 && semProposta[0].valorProposta === null, semProposta)
}

// ── uma regra só: nenhuma tela soma a proposta para fechados ──
{
  const dash = ler('src/screens/Dashboard.jsx')
  confere('Dashboard: valor da fonte única em __valorFechado, sem sobrescrever a coluna da proposta',
    /__valorFechado: f\.valor/.test(dash) && !/\[vid\]: f\.valor/.test(dash))
  confere('Dashboard: valor fechado e ticket pela regra única', /valorFechado: totFech\.valor/.test(dash) && /ticketFechados: totFech\.ticket/.test(dash)
    && !/valorFechado: somaValor\(fechados\)/.test(dash) && !/mediaValor\(fechados\)/.test(dash))
  confere('Dashboard: por origem/segmento/tipo soma __valorFechado e usa ticketMedio', /r\.__valorFechado/.test(dash) && /ticketMedio\(g\.somaFechado, g\.fechadosComValor\)/.test(dash))
  const ind = ler('src/screens/Indicadores.jsx')
  confere('Indicadores: faturamento/ticket pela regra única', /somarFechamentos\(fechamentos\)/.test(ind) && /tot\.ticket/.test(ind)
    && !/valorFechado \/ fechamentos\.length/.test(ind))
  const crm = ler('src/screens/CRM.jsx')
  confere('CRM: ticket do ano = ticketMedio(valor, qtdComValor)', /ticketMedio\(fech\.valor, fech\.qtdComValor\)/.test(crm) && !/fech\.valor \/ fech\.qtd\b/.test(crm))
  const pd = ler('src/screens/ProjetoDetalhe.jsx')
  confere('ProjetoDetalhe: valor do CRM = valorEfetivoFechamento, sem cair na proposta',
    /valorEfetivoFechamento\(/.test(pd) && !/\['valor', 'valor_fechamento'\]/.test(pd) && !/id\('valor'\)/.test(pd))
  const adm = ler('src/screens/admin/AdminInicio.jsx')
  confere('AdminInicio (demonstração): passa a coluna de fechamento', /valorFechamento: 'valorFechamento'/.test(adm))
  const svc = ler('src/services/fechamentos.js')
  confere('serviço: valor da função passa pela regra (null continua null)', /valor: valorEfetivoFechamento\(r\.valor\)/.test(svc) && !/Number\(r\.valor\) \|\| 0/.test(svc))
  const ut = ler('src/utils/fechamento.js')
  confere('JS: nenhuma reserva na proposta', !/numeroOuNulo\(valorProposta\) \?\? 0/.test(ut))
  const sql = ler('supabase/migration_071_fechamentos_sem_reserva.sql')
  const base = sql.slice(sql.indexOf('create or replace function public._fechamentos_base'), sql.indexOf('-- ───────── 2.'))
  confere('SQL 071: _fechamentos_base sem coalesce com a proposta', base.length > 0 && !/coalesce\(crm_numeric_ou_nulo\(l\.valores -> k\.vf_id\)/.test(base))
  confere('SQL 071: periodo devolve qtd_com_valor (> 0) e qtd_sem_valor (null)',
    /count\(\*\) filter \(where f\.valor > 0\)/.test(sql) && /count\(\*\) filter \(where f\.valor is null\)/.test(sql))
  confere('SQL 071: criar projeto sem reserva na proposta', /v_valor := crm_numeric_ou_nulo\(v_linha\.valores -> \(v_cols->>'valor_fechamento'\)\);/.test(sql)
    && !/v_valor := coalesce/.test(sql))
}

// ── indicadores padrão: criação idempotente ──
{
  const sql = ler('supabase/migration_070_indicadores_padrao_unicos.sql')
  const ind = ler('src/screens/Indicadores.jsx')
  confere('070: índice único parcial (empresa_id, fonte_coluna)', /create unique index if not exists indicadores_padrao_unico\s+on indicadores \(empresa_id, fonte_coluna\)\s+where fonte_coluna is not null/.test(sql))
  confere('070: insert … on conflict do nothing no mesmo alvo do índice', /on conflict \(empresa_id, fonte_coluna\) where fonte_coluna is not null do nothing/.test(sql))
  confere('070: SECURITY INVOKER, search_path fixo, valida o escritório', /security invoker/.test(sql) && /set search_path = public/.test(sql)
    && /fin_pode_gravar\(p_empresa_id\)/.test(sql) && /empresa_libera\(p_empresa_id, 'indicadores'\)/.test(sql))
  const fontesSql = [...sql.matchAll(/\(\d, '[^']+',\s+'[^']+',\s+'[^']+',\s+'([a-z_]+)'\)/g)].map(m => m[1]).sort()
  const fontesJs = [...ind.matchAll(/fonte_coluna: '([a-z_]+)'/g)].map(m => m[1]).sort()
  confere('070 × Indicadores.jsx: mesma lista de padrão', fontesSql.length === 6 && fontesSql.join() === fontesJs.join(), { fontesSql, fontesJs })
  confere('Indicadores.jsx: chama a função e não grava mais os padrão',
    /rpc\('indicadores_garantir_padrao'/.test(ind) && !/seedIndicadoresPadrao|ensurePropostasEnviadas/.test(ind)
    && (ind.match(/from\('indicadores'\)\.insert/g) || []).length === 1) // só o "Novo indicador" do usuário

  // Simulação do que o índice + on conflict garantem: N chamadas, em qualquer
  // ordem (duas abas, StrictMode), deixam 1 linha por (escritório, fonte).
  const tabela = new Map()
  const garantir = (empresa) => {
    let criados = 0
    for (const f of fontesSql) {
      const k = `${empresa}|${f}`
      if (!tabela.has(k)) { tabela.set(k, { empresa, fonte: f }); criados++ }
    }
    return criados
  }
  const r = [garantir('t'), garantir('t'), garantir('t')]
  confere('idempotência (modelo): 1ª chamada cria 6, as seguintes 0; 6 linhas no fim', r.join() === '6,0,0' && tabela.size === 6, r)
}

console.log(falhas ? `\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
