// Cronograma da carteira (/projetos/cronograma) — lógica pura (sem React nem
// Supabase), testada em scripts/testar_cronograma.mjs.
//
// Uma linha por projeto; cada item com prazo vira um ponto no dia do prazo.
// As regras de "atrasado" e "sem prazo" NÃO são recriadas aqui: vêm de
// utils/projetos.js (itemAtrasado e janelaVencimento), as mesmas da tela
// "Todas as tarefas". Datas são texto AAAA-MM-DD; a conta de dias é feita
// sobre o calendário, sem objetos Date (nada de fuso).
//
// Nada de R$: o cronograma não lê projeto_financeiro nem colunas de valor.

import {
  STATUS_ITEM, NIVEL_ROTULO, PESSOA_TODOS, fmtData, hojeSP, itemAtrasado, janelaVencimento,
  filtrarItensLista, filtrarProjetos,
} from './projetos.js'

// colunas do projeto lidas pelo cronograma (sem nenhum valor em R$)
export const SELECT_PROJETO_CRONOGRAMA = 'id, nome, situacao, data_inicio, prazo_final'

// ── zoom e medidas ──
// pxDia é o mínimo: se o período couber na largura visível, ele estica (pxDiaPara)
export const ZOOMS = {
  meses: { rotulo: 'Meses', pxDia: 4 },
  semanas: { rotulo: 'Semanas', pxDia: 16 },
}
export const ZOOM_PADRAO = 'meses'
export const ALTURA_LINHA = 56
export const DISTANCIA_AGRUPAR = 28 // px: pontos mais próximos que isso viram um só

// cores dos pontos; os nomes dos status são os do resto do app (STATUS_ITEM)
export const CORES_STATUS = { a_fazer: '#C5CA8D', fazendo: '#6BD9E8', concluido: '#C9E81F' }
export const LEGENDA_STATUS = [
  { status: 'a_fazer', rotulo: STATUS_ITEM.a_fazer.rotulo },
  { status: 'fazendo', rotulo: STATUS_ITEM.fazendo.rotulo },
  { status: 'concluido', rotulo: STATUS_ITEM.concluido.rotulo },
]
const ORDEM_STATUS = ['a_fazer', 'fazendo', 'concluido']

// ── calendário sem Date ──
// Dias desde 1970-01-01 (algoritmo civil de Howard Hinnant), ida e volta.
const pad2 = (n) => String(n).padStart(2, '0')
export function diaDoIso(iso) {
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  const y = a - (m <= 2 ? 1 : 0)
  const era = Math.floor(y / 400)
  const yoe = y - era * 400
  const doy = Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}
export function isoDoDia(n) {
  const z = n + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp < 10 ? mp + 3 : mp - 9
  const a = yoe + era * 400 + (m <= 2 ? 1 : 0)
  return `${String(a).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`
}
export const somarDias = (iso, n) => isoDoDia(diaDoIso(iso) + n)
// 0 = segunda … 6 = domingo (1970-01-01 foi uma quinta)
export const diaDaSemana = (iso) => (((diaDoIso(iso) + 3) % 7) + 7) % 7
const primeiroDoMes = (iso) => `${iso.slice(0, 7)}-01`
function somarMeses(iso, n) {
  const [a, m] = iso.split('-').map(Number)
  const t = a * 12 + (m - 1) + n
  return `${String(Math.floor(t / 12)).padStart(4, '0')}-${pad2((t % 12) + 1)}-01`
}

// ── eixo do tempo ──
// Período mostrado: de todas as datas (barras e prazos) e de hoje, com folga
// de um mês (Meses) ou uma semana (Semanas) dos dois lados, alinhado ao início
// do mês ou à segunda-feira.
export function intervaloEixo(datas, zoom = ZOOM_PADRAO, hoje = hojeSP()) {
  const todas = [...(datas || []).filter(Boolean), hoje].sort()
  const min = todas[0]
  const max = todas[todas.length - 1]
  if (zoom === 'semanas') {
    const seg = (iso) => somarDias(iso, -diaDaSemana(iso))
    return { inicio: somarDias(seg(min), -7), fim: somarDias(seg(max), 13) }
  }
  return { inicio: somarMeses(primeiroDoMes(min), -1), fim: somarDias(somarMeses(primeiroDoMes(max), 2), -1) }
}
export const totalDias = (inicio, fim) => diaDoIso(fim) - diaDoIso(inicio) + 1

// px por dia: o do zoom, ou mais, para o período ocupar a largura visível
export function pxDiaPara(zoom, larguraVisivel, dias) {
  const base = (ZOOMS[zoom] || ZOOMS[ZOOM_PADRAO]).pxDia
  return dias > 0 && larguraVisivel > 0 ? Math.max(base, larguraVisivel / dias) : base
}
// centro do dia na linha do tempo, em px a partir do início do eixo
export const posicaoX = (iso, inicio, pxDia) => (diaDoIso(iso) - diaDoIso(inicio) + 0.5) * pxDia

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
// Marcas do topo: meses ('jan', com o ano em janeiro e na primeira marca) ou
// semanas (a segunda-feira, '14 dez'). x e largura em px.
export function marcasEixo(inicio, fim, zoom, pxDia) {
  const marcas = []
  const ultimo = diaDoIso(fim)
  if (zoom === 'semanas') {
    for (let d = diaDoIso(inicio); d <= ultimo; d += 7) {
      const iso = isoDoDia(d)
      const [a, m, dia] = iso.split('-').map(Number)
      const largura = Math.min(7, ultimo - d + 1) * pxDia
      marcas.push({ chave: iso, iso, rotulo: `${dia} ${MESES[m - 1]}`, longo: `Semana de ${fmtData(iso)}`, x: (d - diaDoIso(inicio)) * pxDia, largura, ano: a })
    }
    return marcas
  }
  for (let iso = primeiroDoMes(inicio); diaDoIso(iso) <= ultimo; iso = somarMeses(iso, 1)) {
    const [a, m] = iso.split('-').map(Number)
    const de = Math.max(diaDoIso(iso), diaDoIso(inicio))
    const ate = Math.min(diaDoIso(somarMeses(iso, 1)) - 1, ultimo)
    const comAno = m === 1 || marcas.length === 0
    marcas.push({ chave: iso, iso, rotulo: comAno ? `${MESES[m - 1]} ${a}` : MESES[m - 1], longo: `${MESES[m - 1]} de ${a}`, x: (de - diaDoIso(inicio)) * pxDia, largura: (ate - de + 1) * pxDia, ano: a })
  }
  return marcas
}

// ── o que entra ──
// Situação do filtro: 'ativo' (padrão), 'pausado', 'concluido', 'abertos'
// (Todos = tudo menos arquivado) ou 'arquivado'. Arquivado só para quem pode
// ver arquivados (master), em qualquer filtro; o servidor (RLS da 063) também
// não os manda para gestor e comum.
export const SITUACAO_PADRAO_CRONOGRAMA = 'ativo'
// "Ver todos em Todas as tarefas" só com o filtro em Ativos: aquela tela só
// mostra projetos ativos.
export const mostraLinkTodasAsTarefas = (situacao) => situacao === 'ativo'
export function situacaoPassa(projeto, situacao = SITUACAO_PADRAO_CRONOGRAMA, verArquivados = false) {
  if (!projeto) return false
  if (projeto.situacao === 'arquivado' && !verArquivados) return false
  if (situacao === 'abertos') return projeto.situacao !== 'arquivado'
  return projeto.situacao === situacao
}

// Nível mostrado: etapas sempre; tarefas com "Mostrar tarefas" (ligado por
// padrão); subtarefas nunca (aparecem pela página da tarefa).
export const MOSTRAR_TAREFAS_PADRAO = true
export const nivelNoCronograma = (item, mostrarTarefas = MOSTRAR_TAREFAS_PADRAO) => item?.nivel === 1 || (mostrarTarefas && item?.nivel === 2)

// "Sem prazo": a MESMA regra do grupo "Sem prazo" da aba "Por prazo final"
// (não concluído e janelaVencimento === 'semPrazo').
export const itemSemPrazo = (item, hoje = hojeSP()) => item?.status !== 'concluido' && janelaVencimento(item, hoje) === 'semPrazo'

// Itens no escopo do cronograma: projeto na situação do filtro, nível
// mostrado e responsável (filtrarItensLista, a mesma das listas). Todos os
// status entram (concluído também).
export function itensDoCronograma(itens, projetosPorId, {
  situacao = SITUACAO_PADRAO_CRONOGRAMA, verArquivados = false, mostrarTarefas = MOSTRAR_TAREFAS_PADRAO, pessoa = PESSOA_TODOS, usuarioId = null,
} = {}) {
  return filtrarItensLista(itens, projetosPorId, {
    incluirEtapas: true, mostrarConcluidos: true, pessoa, usuarioId,
    projetoPassa: (p) => situacaoPassa(p, situacao, verArquivados),
  }).filter(i => nivelNoCronograma(i, mostrarTarefas))
}

// Projetos (linhas): situação e busca pelo nome; com filtro de responsável,
// só os projetos que têm algum item dessa pessoa no escopo.
export function projetosDoCronograma(projetos, { situacao = SITUACAO_PADRAO_CRONOGRAMA, verArquivados = false, busca = '' } = {}) {
  return filtrarProjetos(projetos, { situacao: 'todos', busca }).filter(p => situacaoPassa(p, situacao, verArquivados))
}

const porPrazo = (a, b) => (a.prazo < b.prazo ? -1 : a.prazo > b.prazo ? 1 : (a.nivel - b.nivel) || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'))

// Barra cinza: do início ao fim do projeto, se os dois estiverem preenchidos;
// senão, do primeiro ao último prazo dos itens mostrados; sem nada, null.
export function barraDoProjeto(projeto, comPrazo) {
  if (projeto?.data_inicio && projeto?.prazo_final) {
    const [de, ate] = [projeto.data_inicio, projeto.prazo_final].sort()
    return { de, ate, origem: 'projeto' }
  }
  if (comPrazo?.length) {
    const datas = comPrazo.map(i => i.prazo).sort()
    return { de: datas[0], ate: datas[datas.length - 1], origem: 'itens' }
  }
  return null
}

// Uma linha por projeto: [{ projeto, pontos (itens com prazo, por data), semPrazo, barra }]
// Ordem: pelo início da barra (sem datas no fim), empate pelo nome.
export function linhasCronograma(projetos, itensEscopo, { hoje = hojeSP(), soComItens = false } = {}) {
  const porProjeto = new Map()
  for (const i of itensEscopo || []) {
    if (!porProjeto.has(i.projeto_id)) porProjeto.set(i.projeto_id, [])
    porProjeto.get(i.projeto_id).push(i)
  }
  return (projetos || [])
    .filter(p => !soComItens || porProjeto.has(p.id))
    .map((projeto) => {
      const lista = porProjeto.get(projeto.id) || []
      const pontos = lista.filter(i => i.prazo).sort(porPrazo)
      return { projeto, pontos, semPrazo: lista.filter(i => itemSemPrazo(i, hoje)), barra: barraDoProjeto(projeto, pontos) }
    })
    .sort((a, b) => {
      if (!!a.barra !== !!b.barra) return a.barra ? -1 : 1
      if (a.barra && b.barra && a.barra.de !== b.barra.de) return a.barra.de < b.barra.de ? -1 : 1
      return String(a.projeto.nome || '').localeCompare(String(b.projeto.nome || ''), 'pt-BR')
    })
}

// Pontos a menos de `distancia` px do primeiro ponto do grupo viram UM grupo,
// desenhado no meio deles. Recalculado sempre que pxDia muda (zoom ou largura).
// [{ chave, x, itens, porStatus: { a_fazer, fazendo, concluido }, atrasados, de, ate }]
export function agruparPontos(pontos, { inicio, pxDia, hoje = hojeSP(), distancia = DISTANCIA_AGRUPAR } = {}) {
  const comX = (pontos || []).filter(i => i.prazo).map(item => ({ item, x: posicaoX(item.prazo, inicio, pxDia) }))
    .sort((a, b) => a.x - b.x || porPrazo(a.item, b.item))
  const grupos = []
  for (const p of comX) {
    const g = grupos[grupos.length - 1]
    if (g && p.x - g.x0 < distancia) { g.membros.push(p); g.x1 = p.x } else grupos.push({ x0: p.x, x1: p.x, membros: [p] })
  }
  return grupos.map((g) => {
    const itens = g.membros.map(m => m.item)
    const porStatus = { a_fazer: 0, fazendo: 0, concluido: 0 }
    for (const i of itens) porStatus[ORDEM_STATUS.includes(i.status) ? i.status : 'a_fazer']++
    return {
      chave: itens.map(i => i.id).join('|'),
      x: (g.x0 + g.x1) / 2,
      itens,
      porStatus,
      atrasados: itens.filter(i => itemAtrasado(i, hoje)).length,
      de: itens[0].prazo,
      ate: itens[itens.length - 1].prazo,
    }
  })
}

// Fatias do ponto agrupado (conic-gradient), na ordem a fazer → fazendo → concluído
export function fatiasStatus(porStatus) {
  const total = ORDEM_STATUS.reduce((s, k) => s + (porStatus?.[k] || 0), 0)
  if (!total) return CORES_STATUS.a_fazer
  let acc = 0
  const partes = []
  for (const k of ORDEM_STATUS) {
    const n = porStatus[k] || 0
    if (!n) continue
    const de = (acc / total) * 360
    acc += n
    partes.push(`${CORES_STATUS[k]} ${de.toFixed(2)}deg ${((acc / total) * 360).toFixed(2)}deg`)
  }
  return `conic-gradient(${partes.join(', ')})`
}

// ── textos ──
export const rotuloStatus = (status) => (STATUS_ITEM[status] || STATUS_ITEM.a_fazer).rotulo
export const tipoDoItem = (item) => (NIVEL_ROTULO[item?.nivel] || 'Item')

// "Etapa Estudo, prazo 15/12/2026, A fazer, em atraso"
export function rotuloPonto(item, hoje = hojeSP()) {
  return `${tipoDoItem(item)} ${item.nome || 'sem nome'}, prazo ${fmtData(item.prazo)}, ${rotuloStatus(item.status)}${itemAtrasado(item, hoje) ? ', em atraso' : ''}`
}
// "3 itens com prazo de 10/12/2026 a 12/12/2026, 1 em atraso"
export function rotuloGrupo(grupo) {
  if (grupo.itens.length === 1) return null
  const quando = grupo.de === grupo.ate ? `em ${fmtData(grupo.de)}` : `de ${fmtData(grupo.de)} a ${fmtData(grupo.ate)}`
  return `${grupo.itens.length} itens com prazo ${quando}${grupo.atrasados ? `, ${grupo.atrasados} em atraso` : ''}`
}
// "Dentro de": a etapa ou tarefa pai; para a etapa, "Etapa do projeto"
export function dentroDe(item, itensPorId) {
  if (item?.nivel === 1) return 'Etapa do projeto'
  return itensPorId?.get(item?.parent_id)?.nome || '—'
}
// responsável: nome, "Sem responsável" ou "Pessoa removida da equipe"
export function nomeResponsavel(item, nomesPorId) {
  if (!item?.responsavel_id) return 'Sem responsável'
  return nomesPorId?.get(item.responsavel_id) || 'Pessoa removida da equipe'
}
