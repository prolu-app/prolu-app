// Gestão de Projetos — lógica pura (sem React nem Supabase), testada em
// scripts/testar_projetos.mjs. As regras de acesso valem no servidor
// (supabase/migration_063_gestao_projetos_base.sql); aqui só decidem o que a
// tela mostra.

export const SITUACOES = {
  ativo: { rotulo: 'Ativo', cor: 'green' },
  pausado: { rotulo: 'Pausado', cor: 'orange' },
  concluido: { rotulo: 'Concluído', cor: 'blue' },
  arquivado: { rotulo: 'Arquivado', cor: 'gray' },
}

export const STATUS_ITEM = {
  a_fazer: { rotulo: 'A fazer', cor: 'gray' },
  fazendo: { rotulo: 'Fazendo', cor: 'blue' },
  concluido: { rotulo: 'Concluído', cor: 'green' },
}

export const NIVEL_ROTULO = { 1: 'Etapa', 2: 'Tarefa', 3: 'Subtarefa' }
export const NIVEL_MAX = 3

// Hoje no fuso do escritório (o banco usa America/Sao_Paulo), como 'AAAA-MM-DD'
// formatToParts, e não format('en-CA'): alguns navegadores antigos (tablets,
// WebViews) formatam en-CA como 12/18/2026, e o resto do app espera AAAA-MM-DD.
export function hojeSP(agora = new Date()) {
  const partes = {}
  for (const p of new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(agora)) partes[p.type] = p.value
  return `${String(partes.year).padStart(4, '0')}-${partes.month}-${partes.day}`
}

// 'AAAA-MM-DD' → 'DD/MM/AAAA'
export function fmtData(iso) {
  if (!iso) return ''
  const [a, m, d] = String(iso).slice(0, 10).split('-')
  return a && m && d ? `${d}/${m}/${a}` : ''
}

// "Atrasado" nunca é gravado: prazo antes de hoje e item não concluído
export function itemAtrasado(item, hoje = hojeSP()) {
  return !!item?.prazo && item.status !== 'concluido' && item.prazo < hoje
}

// Total, concluídos, % concluído (inteiro) e atrasados — todos os níveis contam
export function resumoItens(itens, hoje = hojeSP()) {
  const lista = itens || []
  const total = lista.length
  const concluidos = lista.filter(i => i.status === 'concluido').length
  return {
    total,
    concluidos,
    pct: total ? Math.round((concluidos / total) * 100) : 0,
    atrasados: lista.filter(i => itemAtrasado(i, hoje)).length,
  }
}

function porOrdem(a, b) {
  return (a.ordem ?? 0) - (b.ordem ?? 0)
    || String(a.created_at || '').localeCompare(String(b.created_at || ''))
    || String(a.id).localeCompare(String(b.id))
}

// Lista plana → árvore Etapas > Tarefas > Subtarefas, cada nível por `ordem`.
// Item cujo pai não está na lista fica de fora (não acontece com dado íntegro).
export function montarArvore(itens) {
  const nos = new Map((itens || []).map(i => [i.id, { ...i, filhos: [] }]))
  const raizes = []
  for (const no of nos.values()) {
    if (!no.parent_id) raizes.push(no)
    else nos.get(no.parent_id)?.filhos.push(no)
  }
  const ordenar = (lista) => { lista.sort(porOrdem); lista.forEach(n => ordenar(n.filhos)); return lista }
  return ordenar(raizes)
}

// Ids do item e de todos os descendentes (para tirar da tela ao excluir)
export function idsDaSubarvore(itens, id) {
  const ids = new Set([id])
  let cresceu = true
  while (cresceu) {
    cresceu = false
    for (const i of itens || []) {
      if (i.parent_id && ids.has(i.parent_id) && !ids.has(i.id)) { ids.add(i.id); cresceu = true }
    }
  }
  return ids
}

// Aviso visual: alguma data do filho cai depois do prazo do pai. Só avisa;
// status e datas do pai são manuais e independentes.
export function passaDoPrazo(item, prazoPai) {
  if (!prazoPai) return false
  return (!!item?.prazo && item.prazo > prazoPai) || (!!item?.data_inicio && item.data_inicio > prazoPai)
}

// Próxima posição no fim da lista de irmãos
export function proximaOrdem(irmaos) {
  return (irmaos || []).reduce((max, i) => Math.max(max, i.ordem ?? 0), -1) + 1
}

// Mover um item uma posição para cima (-1) ou para baixo (+1) entre os irmãos.
// Devolve as linhas que mudam de ordem ([{ id, ordem }]); vazio = não move.
export function moverItem(irmaos, id, direcao) {
  const lista = [...(irmaos || [])].sort(porOrdem)
  const i = lista.findIndex(x => x.id === id)
  const j = i + direcao
  if (i < 0 || j < 0 || j >= lista.length) return []
  ;[lista[i], lista[j]] = [lista[j], lista[i]]
  return lista
    .map((x, ordem) => ({ id: x.id, ordem, antes: x.ordem }))
    .filter(x => x.ordem !== x.antes)
    .map(({ id: idItem, ordem }) => ({ id: idItem, ordem }))
}

// Matriz de permissão por papel (espelho do servidor, só para a tela).
//   papel: usuarios.role; arquivado: projeto com situacao 'arquivado';
//   somenteLeitura: vitrine do plano; outroEscritorio: prolu_admin dentro de
//   outro escritório (lê, não grava).
//   master: tudo. gestor: cria/edita/exclui projeto, menos nome oficial,
//   arquivar e financeiro. comum: não grava projeto. Etapas, tarefas e
//   subtarefas: todos os papéis (fora de projeto arquivado, só do master).
export function permissoesProjeto({ papel, arquivado = false, somenteLeitura = false, outroEscritorio = false } = {}) {
  const master = papel === 'master' || papel === 'prolu_admin'
  const gestor = papel === 'gestor'
  const equipe = master || gestor || papel === 'comum'
  const grava = !somenteLeitura && !outroEscritorio
  const projeto = grava && (master || (gestor && !arquivado))
  const itens = grava && equipe && (master || !arquivado)
  return {
    verArquivados: master,
    verFinanceiro: master,
    criarProjeto: grava && (master || gestor),
    editarProjeto: projeto,
    excluirProjeto: projeto,
    editarNomeOficial: grava && master,
    arquivarProjeto: grava && master,
    editarFinanceiro: grava && master,
    // horas ESTIMADAS: só master/prolu_admin (gatilho projeto_itens_2_estimadas, migration_066)
    editarEstimadas: grava && master,
    // etapa (nível 1)
    criarEtapa: itens,
    renomearEtapa: itens,
    excluirEtapa: itens,
    reordenarEtapa: itens,
    editarHorasEtapa: itens,
    editarEtapa: itens, // status, datas e responsável
    // tarefa e subtarefa (níveis 2 e 3)
    criarItem: itens,
    editarItem: itens,
    excluirItem: itens,
    reordenarItem: itens,
  }
}

// O que o papel pode fazer com um item específico
export function permissoesItem(perm, nivel) {
  const etapa = nivel === 1
  return {
    renomear: etapa ? perm.renomearEtapa : perm.editarItem,
    editarCampos: etapa ? perm.editarEtapa : perm.editarItem,
    editarHoras: etapa ? perm.editarHorasEtapa : perm.editarItem, // horas trabalhadas
    editarEstimadas: !!perm.editarEstimadas,
    excluir: etapa ? perm.excluirEtapa : perm.excluirItem,
    reordenar: etapa ? perm.reordenarEtapa : perm.reordenarItem,
    criarFilho: nivel < NIVEL_MAX && perm.criarItem,
  }
}

// ── Projeto a partir do CRM (migration_064) ──

// O botão da gaveta do CRM só aparece em negócio Fechado
export const STATUS_FECHADO = 'Fechado'

// Valor de uma célula "money" do CRM: número ou texto numérico; vazio = null
export function valorDoCrm(v) {
  if (v == null || (typeof v === 'string' && !v.trim())) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// Aviso do master: o valor fechado do projeto difere do valor atual do CRM
// (comparação em centavos; vazio só bate com vazio)
export function valorDivergeDoCrm(valorProjeto, valorCrm) {
  const a = valorProjeto == null || valorProjeto === '' ? null : Math.round(Number(valorProjeto) * 100)
  const b = valorDoCrm(valorCrm)
  return a !== (b == null ? null : Math.round(b * 100))
}

// Precificações do negócio, da mais recente para a mais antiga (a mesma
// que o servidor usa quando nenhuma é escolhida)
export function ordenarPrecificacoes(lista) {
  return [...(lista || [])].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(b.id).localeCompare(String(a.id)))
}

// Parâmetros da RPC projeto_criar_da_precificacao a partir do modal.
// escolha: id da precificação, 'sem' (sem etapas) ou vazio (a mais recente)
// dataInicio: início do projeto ('AAAA-MM-DD' ou vazio); datasEtapas: as
// datas calculadas por calcularDatasEtapas (utils/prazosEtapas.js), só das
// etapas que receberam datas (migration_068). Os dois só vão quando têm
// valor: sem eles a chamada é a mesma da 064 (funciona antes e depois da 068).
export function paramsCriarDoCrm({ linhaId, escolha, nome, dataInicio, datasEtapas }) {
  const sem = escolha === 'sem'
  return {
    p_crm_linha_id: linhaId,
    p_precificacao_id: sem || !escolha ? null : escolha,
    p_sem_etapas: sem,
    p_nome: String(nome || '').trim() || null,
    ...(dataInicio ? { p_data_inicio: dataInicio } : {}),
    ...(dataInicio && !sem && datasEtapas?.length ? { p_datas_etapas: datasEtapas } : {}),
  }
}

export function rotuloCliente(projeto) {
  return projeto?.clientes?.nome || projeto?.cliente_nome || ''
}

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// filtro: 'abertos' (tudo menos arquivado), 'todos' ou uma situação
export function filtrarProjetos(projetos, { situacao = 'abertos', busca = '' } = {}) {
  const termo = semAcento(busca).trim()
  return (projetos || []).filter(p => {
    if (situacao === 'abertos' ? p.situacao === 'arquivado' : situacao !== 'todos' && p.situacao !== situacao) return false
    if (!termo) return true
    const texto = [p.nome, p.nome_oficial, rotuloCliente(p), p.cidade, ...(p.tags || [])].map(semAcento).join(' ')
    return texto.includes(termo)
  })
}

// "1.234,56" / "1234.56" / "R$ 1.234" → número; vazio → null; inválido → NaN
export function parseValorBR(texto) {
  const s = String(texto ?? '').replace(/[R$\s]/g, '')
  if (!s) return null
  const normal = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s
  const n = /^\d+(\.\d+)?$/.test(normal) ? Number(normal) : NaN
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN
}

export function fmtValorBR(n) {
  if (n == null || n === '') return ''
  return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

// "casa, reforma,  casa" → ['casa', 'reforma'] (o banco também normaliza)
export function parseTags(texto) {
  const vistos = new Set()
  return String(texto || '').split(',').map(t => t.trim()).filter(t => t && !vistos.has(t) && vistos.add(t))
}

// ── Tabela de itens e página do item (migration_065) ──

export const HORAS_MAX = 100000 // constraint projeto_itens_horas_validas / _realizadas_validas

// "1,5" / "1.5" / " 8 " → número (2 casas); vazio → null; inválido ou fora
// de 0…100000 → NaN
export function parseHoras(texto) {
  const s = String(texto ?? '').trim().replace(/\s+/g, '')
  if (!s) return null
  if (!/^\d{1,6}([.,]\d{0,2})?$/.test(s)) return NaN
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n <= HORAS_MAX ? Math.round(n * 100) / 100 : NaN
}

// 1.5 → "1,5"; 8 → "8"; null → ''
export function fmtHoras(n) {
  if (n == null || n === '' || !Number.isFinite(Number(n))) return ''
  return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2, useGrouping: false }) // sem ponto de milhar: o texto volta a ser lido por parseHoras
}

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0)
const arred = (n) => Math.round(n * 100) / 100

// Horas de cada item, por id: { estimadas, realizadas, temFilhos, editavel }.
//   Folha: o valor do próprio item (editável na linha).
//   Com itens dentro: própria + soma dos de dentro (somente leitura na linha).
//   A parte "própria" de quem tem filhos existe porque a precificação soma
//   tarefa = horas soltas + subtarefas, e a migration_064 copia as soltas para
//   a tarefa; contar só as subtarefas faria essas horas sumirem do total.
//   A etapa nunca é editável na linha (mostra a soma das tarefas), mesmo vazia.
//   realizadasProprias: horas trabalhadas lançadas no próprio item que tem
//   itens dentro (antes de ganhar filhos); entram no total e a página mostra
//   "inclui X h lançadas antes". Em folha é 0.
export function horasPorItem(itens) {
  const lista = itens || []
  const filhos = new Map()
  for (const i of lista) {
    if (!i.parent_id) continue
    if (!filhos.has(i.parent_id)) filhos.set(i.parent_id, [])
    filhos.get(i.parent_id).push(i)
  }
  const res = new Map()
  const calc = (item, profundidade = 0) => {
    if (res.has(item.id)) return res.get(item.id)
    const dentro = profundidade < 5 ? (filhos.get(item.id) || []) : []
    let estimadas = num(item.horas_estimadas)
    let realizadas = num(item.horas_realizadas)
    for (const f of dentro) {
      const h = calc(f, profundidade + 1)
      estimadas += h.estimadas
      realizadas += h.realizadas
    }
    const r = {
      estimadas: arred(estimadas),
      realizadas: arred(realizadas),
      temFilhos: dentro.length > 0,
      editavel: item.nivel !== 1 && dentro.length === 0,
      realizadasProprias: dentro.length ? arred(num(item.horas_realizadas)) : 0,
    }
    res.set(item.id, r)
    return r
  }
  lista.forEach(i => calc(i))
  return res
}

// Total do projeto: soma das etapas (cada etapa já soma tudo abaixo)
export function horasDoProjeto(itens) {
  const h = horasPorItem(itens)
  return (itens || []).filter(i => !i.parent_id).reduce((t, i) => ({
    estimadas: arred(t.estimadas + h.get(i.id).estimadas),
    realizadas: arred(t.realizadas + h.get(i.id).realizadas),
  }), { estimadas: 0, realizadas: 0 })
}

// Caminho do item até a etapa, de cima para baixo: [etapa, tarefa, item].
// Vazio se o item não existe; corta ciclos (dado inválido) sem travar.
export function caminhoDoItem(itens, itemId) {
  const porId = new Map((itens || []).map(i => [i.id, i]))
  const caminho = []
  const vistos = new Set()
  let atual = porId.get(itemId)
  while (atual && !vistos.has(atual.id) && caminho.length < 5) {
    vistos.add(atual.id)
    caminho.unshift(atual)
    atual = atual.parent_id ? porId.get(atual.parent_id) : null
  }
  return caminho
}

// Rótulo do botão de subir um nível na página do item
export function rotuloSubir(item, pai) {
  if (!item) return 'Voltar ao projeto'
  return pai ? `Subir para ${pai.nome}` : 'Voltar ao projeto'
}

// Quantos itens abaixo, por nível: { tarefas, subtarefas, total }
export function contarDescendentes(itens, itemId) {
  const ids = idsDaSubarvore(itens, itemId)
  let tarefas = 0
  let subtarefas = 0
  for (const i of itens || []) {
    if (i.id === itemId || !ids.has(i.id)) continue
    if (i.nivel === 2) tarefas++
    else if (i.nivel === 3) subtarefas++
  }
  return { tarefas, subtarefas, total: tarefas + subtarefas }
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

// Textos da confirmação de exclusão
export function textosExcluir(item, itens) {
  const rotulo = (NIVEL_ROTULO[item?.nivel] || 'Item').toLowerCase()
  const { tarefas, subtarefas, total } = contarDescendentes(itens, item?.id)
  const partes = []
  if (tarefas) partes.push(plural(tarefas, 'tarefa', 'tarefas'))
  if (subtarefas) partes.push(plural(subtarefas, 'subtarefa', 'subtarefas'))
  return {
    titulo: `Excluir ${rotulo} “${item?.nome || ''}”?`,
    botao: `Excluir ${rotulo}`,
    aviso: total
      ? `${partes.join(' e ')} ${total === 1 ? 'dentro dela também será apagada' : 'dentro dela também serão apagadas'}. Não dá para desfazer.`
      : 'Não dá para desfazer.',
  }
}

// Progresso de um grupo (etapa): itens abaixo dela, sem contar a própria
export function progressoDoGrupo(itens, itemId, hoje = hojeSP()) {
  const ids = idsDaSubarvore(itens, itemId)
  ids.delete(itemId)
  return resumoItens((itens || []).filter(i => ids.has(i.id)), hoje)
}

// Próximo status ao tocar no círculo
export function alternarConcluido(status) {
  return status === 'concluido' ? 'a_fazer' : 'concluido'
}

// Setas do campo de horas: soma/subtrai `passo` (0,5) ao texto digitado,
// sem sair de 0…100 000. Texto vazio ou inválido conta como 0.
export const HORAS_PASSO = 0.5
export function passoHoras(texto, direcao, passo = HORAS_PASSO) {
  const atual = parseHoras(texto)
  const base = atual == null || Number.isNaN(atual) ? 0 : atual
  const novo = Math.min(HORAS_MAX, Math.max(0, Math.round((base + direcao * passo) * 100) / 100))
  return fmtHoras(novo)
}

// ── Cartão "Resumo" da página do projeto ──

// Quem vê a seção Financeiro (e por isso quem busca projeto_financeiro):
// master e prolu_admin, este só dentro do próprio escritório (não ao ver
// outro escritório). Gestor e comum nunca: não pedem nem recebem.
export function podeVerFinanceiro({ papel, outroEscritorio = false } = {}) {
  return (papel === 'master' || papel === 'prolu_admin') && !outroEscritorio
}

// Concluído para o Resumo: situação 'concluido'; 'arquivado' (só o master vê)
// conta como concluído no cálculo, sem rótulo especial. Ativo e pausado =
// em andamento.
export function projetoConcluido(situacao) {
  return situacao === 'concluido' || situacao === 'arquivado'
}

// Horas do projeto: totais pela mesma regra da tabela (horasDoProjeto: soma
// das etapas, e cada etapa já soma própria + itens dentro; nada conta duas vezes).
//   restam: estimadas − trabalhadas, nunca negativo (em andamento)
//   acima: quanto passou do estimado (0 se não passou)
//   pct: trabalhadas ÷ estimadas em % inteiro (pode passar de 100); null sem estimativa
//   pctBarra: o mesmo limitado a 0…100 (largura da barra)
//   diferenca (concluído, com estimativa): { tipo: 'abaixo' | 'no' | 'acima', horas }
export function resumoHorasProjeto(itens, { concluido = false } = {}) {
  const { estimadas, realizadas } = horasDoProjeto(itens)
  const temEstimativa = estimadas > 0
  const pct = temEstimativa ? Math.round((realizadas / estimadas) * 100) : null
  const saldo = arred(estimadas - realizadas)
  return {
    concluido,
    estimadas,
    trabalhadas: realizadas,
    temEstimativa,
    restam: temEstimativa ? Math.max(0, saldo) : null,
    acima: temEstimativa ? Math.max(0, -saldo) : 0,
    pct,
    pctBarra: pct == null ? 0 : Math.min(100, Math.max(0, pct)),
    diferenca: concluido && temEstimativa
      ? { tipo: saldo > 0 ? 'abaixo' : saldo < 0 ? 'acima' : 'no', horas: Math.abs(saldo) }
      : null,
  }
}

// Margem do projeto, em % e em R$, pela mesma conta da Precificação
// (hooks/usePrecificacaoCalculo.js → calcularPrecificacao):
//   custo      = horas × valor-hora               (+ custos extras, que o projeto não guarda)
//   comMargem  = custo ÷ (1 − margem)             (margem reversa)
//   final      = comMargem ÷ (1 − nf)             (NF reversa; nf = 0 sem NF)
// Invertendo, com o valor fechado no lugar do "final":
//   receitaLiquida = valor_fechado × (1 − nf)
//   valor (R$)     = receitaLiquida − horasBase × valor_hora_ref
//   pct            = valor ÷ receitaLiquida
// horasBase:
//   em andamento (PROJEÇÃO) = a MAIOR entre trabalhadas e estimadas — no começo
//     do trabalho não fica mais otimista que o planejado;
//   concluído (FINAL)       = SOMENTE as trabalhadas lançadas.
// Margem vendida em R$ = receitaLiquida × margem_pct (o "valorMargem" da Precificação).
// nf limitada a 0…99,99% como na Precificação. pct com 2 casas (a tela mostra 1);
// a comparação com a vendida usa o valor de 1 casa, o mesmo que a tela mostra.
// Resultado: { estado: 'ok', tipo, pct, valor, horasBase, receitaLiquida, vendida,
//   vendidaValor, comparacao: 'acima' | 'igual' | 'abaixo' | null, abaixo }
//   ou { estado: 'faltaValor' | 'faltaValorHora' | 'semHoras' | 'semHorasTrabalhadas' }
//   — sem número inventado e sem divisão por zero. Pode sair negativa (prejuízo).
export function calcularMargem(fin, { estimadas = 0, trabalhadas = 0 } = {}, { concluido = false } = {}) {
  const valor = fin?.valor_fechado == null ? null : Number(fin.valor_fechado)
  const hora = fin?.valor_hora_ref == null ? null : Number(fin.valor_hora_ref)
  if (!(valor > 0)) return { estado: 'faltaValor' }
  if (!(hora > 0)) return { estado: 'faltaValorHora' }
  const horasBase = concluido ? num(trabalhadas) : Math.max(num(estimadas), num(trabalhadas))
  // concluído sem horas lançadas daria 100%: não mostra
  if (!(horasBase > 0)) return { estado: concluido ? 'semHorasTrabalhadas' : 'semHoras' }
  const nf = fin.nf_ativo ? Math.min(Math.max(num(fin.nf_pct), 0), 99.99) / 100 : 0
  const receitaLiquida = valor * (1 - nf)
  const margemValor = receitaLiquida - horasBase * hora
  const pct = Math.round((margemValor / receitaLiquida) * 10000) / 100
  const vendida = fin.margem_pct == null ? null : Number(fin.margem_pct)
  const pct1 = Math.round(pct * 10) / 10
  const comparacao = vendida == null ? null : pct1 < vendida ? 'abaixo' : pct1 > vendida ? 'acima' : 'igual'
  return {
    estado: 'ok',
    tipo: concluido ? 'final' : 'projecao',
    pct,
    valor: arred(margemValor),
    horasBase: arred(horasBase),
    receitaLiquida: arred(receitaLiquida),
    vendida,
    vendidaValor: vendida == null ? null : arred(receitaLiquida * vendida / 100),
    comparacao,
    abaixo: comparacao === 'abaixo',
  }
}

// Avisos de situação no topo do Resumo (nunca muda a situação sozinho):
//   'concluir': todas as etapas e tudo dentro delas concluídos, e a situação
//     ainda é ativo ou pausado → "Marcar como concluído";
//   'reabrir': situação concluído com algum item pendente → "Reabrir projeto".
// "Todas concluídas" olha TODOS os itens (não só as etapas): se olhasse só as
// etapas, uma tarefa aberta dentro de etapa concluída faria os dois avisos se
// alternarem (concluir → reabrir → concluir).
// Só para quem pode alterar a situação (perm.editarProjeto: master; gestor em
// projeto não arquivado); nunca o comum. Arquivado: nenhum aviso.
export function avisoSituacao({ itens, situacao, podeEditar }) {
  if (!podeEditar) return null
  const lista = itens || []
  const etapas = lista.filter(i => !i.parent_id)
  const pendente = lista.some(i => i.status !== 'concluido')
  if ((situacao === 'ativo' || situacao === 'pausado') && etapas.length > 0 && !pendente) return 'concluir'
  if (situacao === 'concluido' && pendente) return 'reabrir'
  return null
}

// O que o cartão mostra. financeiro só é montado para quem pode ver
// (podeVerFinanceiro); para os demais é sempre null, mesmo que algum dado
// financeiro chegue por engano.
export function montarResumoProjeto({ papel, outroEscritorio = false, itens, fin, situacao, podeEditarProjeto = false }) {
  const concluido = projetoConcluido(situacao)
  const horas = resumoHorasProjeto(itens, { concluido })
  const aviso = avisoSituacao({ itens, situacao, podeEditar: podeEditarProjeto })
  if (!podeVerFinanceiro({ papel, outroEscritorio })) return { horas, aviso, financeiro: null }
  return { horas, aviso, financeiro: { fin: fin || null, margem: calcularMargem(fin, horas, { concluido }) } }
}

// ── Listas de Controle e Alinhamento (/projetos/tarefas) ──
// Nada de R$ aqui: as listas leem só projetos (id, nome, situacao) e
// projeto_itens; nunca projeto_financeiro.

export const SELECT_PROJETO_LISTAS = 'id, nome, situacao'

// Só projetos ATIVOS entram nas listas (pausado, concluído e arquivado ficam
// de fora; gestor e comum nem recebem arquivados do servidor).
export const projetoNasListas = (p) => p?.situacao === 'ativo'

// Seletor de pessoa da aba "Por pessoa" (Controle): master, prolu_admin e
// gestor começam em "Todos"; comum em "Meus itens". Todos podem trocar.
export const PESSOA_TODOS = 'todos'
export const PESSOA_MEUS = 'meus'
export const PESSOA_SEM = 'sem'
export function pessoaPadraoControle(papel) {
  return papel === 'master' || papel === 'prolu_admin' || papel === 'gestor' ? PESSOA_TODOS : PESSOA_MEUS
}

// Dias de hoje até a data (AAAA-MM-DD), pelo calendário (sem fuso: as duas
// datas já são dias de São Paulo — hojeSP). Negativo = já passou.
export function diasAte(data, hoje = hojeSP()) {
  if (!data) return null
  const [a1, m1, d1] = hoje.split('-').map(Number)
  const [a2, m2, d2] = data.split('-').map(Number)
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000)
}

// Ordem dentro de um grupo: atrasados primeiro (o mais antigo antes), depois
// por prazo; sem prazo por último; empate pelo nome.
export function ordenarPorUrgencia(lista, hoje = hojeSP()) {
  return [...(lista || [])].sort((a, b) => {
    const aa = itemAtrasado(a, hoje) ? 0 : 1
    const ab = itemAtrasado(b, hoje) ? 0 : 1
    if (aa !== ab) return aa - ab
    if (!!a.prazo !== !!b.prazo) return a.prazo ? -1 : 1
    if (a.prazo && b.prazo && a.prazo !== b.prazo) return a.prazo < b.prazo ? -1 : 1
    return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')
  })
}

// Filtros comuns às duas listas.
//   projetosPorId: Map(id → projeto) só com os projetos carregados
//   incluirEtapas: false = só tarefas e subtarefas (padrão)
//   mostrarConcluidos: false = some o que está concluído (padrão)
//   status: 'abertos' (a fazer + fazendo) | 'a_fazer' | 'fazendo'
//   projetoId: '' = todos
//   pessoa: PESSOA_TODOS | PESSOA_MEUS | PESSOA_SEM | id da pessoa; usuarioId p/ "meus"
//   projetoPassa: quais projetos entram (padrão: só os ativos, projetoNasListas;
//     o Cronograma passa a regra do filtro de Situação)
export function filtrarItensLista(itens, projetosPorId, {
  incluirEtapas = false, mostrarConcluidos = false, status = 'abertos', projetoId = '', pessoa = PESSOA_TODOS, usuarioId = null,
  projetoPassa = projetoNasListas,
} = {}) {
  return (itens || []).filter((i) => {
    const p = projetosPorId.get(i.projeto_id)
    if (!p || !projetoPassa(p)) return false
    if (projetoId && i.projeto_id !== projetoId) return false
    if (!incluirEtapas && i.nivel === 1) return false
    if (i.status === 'concluido') { if (!mostrarConcluidos) return false }
    else if (status !== 'abertos' && i.status !== status) return false
    if (pessoa === PESSOA_MEUS) return !!usuarioId && i.responsavel_id === usuarioId
    if (pessoa === PESSOA_SEM) return !i.responsavel_id
    if (pessoa && pessoa !== PESSOA_TODOS) return i.responsavel_id === pessoa
    return true
  })
}

// Controle: grupos por responsável, em ordem de nome; "Sem responsável" é um
// grupo próprio, no fim. Quem saiu da equipe vira "Pessoa removida da equipe".
// [{ chave, pessoaId, nome, itens }]
export function agruparPorResponsavel(lista, pessoas, hoje = hojeSP()) {
  const nomes = new Map((pessoas || []).map(p => [p.id, p.nome || p.email || '']))
  const grupos = new Map()
  for (const i of lista || []) {
    const chave = i.responsavel_id || PESSOA_SEM
    if (!grupos.has(chave)) grupos.set(chave, [])
    grupos.get(chave).push(i)
  }
  const res = [...grupos.entries()].map(([chave, itens]) => ({
    chave,
    pessoaId: chave === PESSOA_SEM ? null : chave,
    nome: chave === PESSOA_SEM ? 'Sem responsável' : (nomes.get(chave) || 'Pessoa removida da equipe'),
    itens: ordenarPorUrgencia(itens, hoje),
  }))
  return res.sort((a, b) => {
    if ((a.chave === PESSOA_SEM) !== (b.chave === PESSOA_SEM)) return a.chave === PESSOA_SEM ? 1 : -1
    return a.nome.localeCompare(b.nome, 'pt-BR')
  })
}

// Alinhamento: cada item em UMA janela, a mais próxima.
//   atrasados: prazo antes de hoje
//   ate15: de hoje até hoje + 15 (inclui o dia 15)
//   ate30: dia 16 a 30 · ate60: dia 31 a 60 · além de 60: fora (null)
//   semPrazo: sem data
//   alerta: grupo com ícone vermelho; semData: grupo dos sem data (recolhido,
//   e não conta para o estado "nada vence")
export const JANELAS = [
  { chave: 'atrasados', rotulo: 'Atrasados', alerta: true },
  { chave: 'ate15', rotulo: 'Vence em até 15 dias' },
  { chave: 'ate30', rotulo: 'Em até 30 dias' },
  { chave: 'ate60', rotulo: 'Em até 60 dias' },
  { chave: 'semPrazo', rotulo: 'Sem prazo', recolhido: true, semData: true },
]
export function janelaVencimento(item, hoje = hojeSP()) {
  if (!item?.prazo) return 'semPrazo'
  if (itemAtrasado(item, hoje)) return 'atrasados' // mesma regra do "Atrasado"
  const d = diasAte(item.prazo, hoje)
  if (d < 0) return null // concluído com prazo passado: não é atraso
  if (d <= 15) return 'ate15'
  if (d <= 30) return 'ate30'
  if (d <= 60) return 'ate60'
  return null
}
// Aba "Por data de início": mesma ideia, pela data_inicio.
//   inicioAtrasado: início antes de hoje e item AINDA NÃO INICIADO, isto é,
//     status 'a_fazer' (no modelo a_fazer → fazendo → concluido, "fazendo"
//     já começou). Item 'fazendo' com início passado não entra em grupo nenhum.
//   ate15: de hoje até hoje + 15 · ate30: 16 a 30 · ate60: 31 a 60
//   depois60: mais de 60 dias · semInicio: sem data de início
export const JANELAS_INICIO = [
  { chave: 'inicioAtrasado', rotulo: 'Início atrasado', alerta: true },
  { chave: 'ate15', rotulo: 'Até 15 dias' },
  { chave: 'ate30', rotulo: 'Até 30 dias' },
  { chave: 'ate60', rotulo: 'Até 60 dias' },
  { chave: 'depois60', rotulo: 'Depois de 60 dias' },
  { chave: 'semInicio', rotulo: 'Sem data de início', recolhido: true, semData: true },
]
export function janelaInicio(item, hoje = hojeSP()) {
  if (!item?.data_inicio) return 'semInicio'
  const d = diasAte(item.data_inicio, hoje)
  if (d < 0) return item.status === 'a_fazer' ? 'inicioAtrasado' : null
  if (d <= 15) return 'ate15'
  if (d <= 30) return 'ate30'
  if (d <= 60) return 'ate60'
  return 'depois60'
}
// Ordem dentro do grupo: data de início mais próxima (ou mais antiga, no
// atrasado) primeiro; empate pelo nome.
export function ordenarPorInicio(lista) {
  return [...(lista || [])].sort((a, b) => {
    if (!!a.data_inicio !== !!b.data_inicio) return a.data_inicio ? -1 : 1
    if (a.data_inicio && b.data_inicio && a.data_inicio !== b.data_inicio) return a.data_inicio < b.data_inicio ? -1 : 1
    return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')
  })
}

// As duas abas por data diferem só no campo: janelas, regra de janela e ordem.
export const MODOS_DATA = {
  prazo: { campo: 'prazo', janelas: JANELAS, janela: janelaVencimento, ordenar: ordenarPorUrgencia },
  inicio: { campo: 'data_inicio', janelas: JANELAS_INICIO, janela: janelaInicio, ordenar: (l) => ordenarPorInicio(l) },
}

// Só itens NÃO concluídos; cada item em UMA janela; grupos vazios não aparecem.
export function agruparPorData(lista, hoje = hojeSP(), modo = 'prazo') {
  const m = MODOS_DATA[modo] || MODOS_DATA.prazo
  const porJanela = new Map(m.janelas.map(j => [j.chave, []]))
  for (const i of lista || []) {
    if (i.status === 'concluido') continue
    const j = m.janela(i, hoje)
    if (j) porJanela.get(j).push(i)
  }
  return m.janelas
    .map(j => ({ ...j, itens: m.ordenar(porJanela.get(j.chave), hoje) }))
    .filter(g => g.itens.length > 0)
}
export const agruparPorVencimento = (lista, hoje = hojeSP()) => agruparPorData(lista, hoje, 'prazo')
export const agruparPorInicio = (lista, hoje = hojeSP()) => agruparPorData(lista, hoje, 'inicio')

// "Projeto › Etapa" (e › Tarefa, numa subtarefa): o caminho acima do item.
export function contextoDoItem(item, itensPorId, projeto) {
  const partes = []
  let atual = item?.parent_id ? itensPorId.get(item.parent_id) : null
  const vistos = new Set()
  while (atual && !vistos.has(atual.id) && partes.length < 4) {
    vistos.add(atual.id)
    partes.unshift(atual.nome)
    atual = atual.parent_id ? itensPorId.get(atual.parent_id) : null
  }
  return [projeto?.nome || 'Projeto', ...partes].join(' › ')
}

// "Ver mais": corta os grupos para mostrar no máximo `limite` linhas no
// total, na ordem dos grupos. Devolve os grupos cortados e quantas sobraram.
// Grupo recolhido entra com itens: [] e total = a contagem real.
export function limitarGrupos(grupos, limite) {
  let resta = limite
  let ocultos = 0
  const res = grupos.map((g) => {
    const mostra = g.itens.slice(0, Math.max(0, resta))
    ocultos += g.itens.length - mostra.length
    resta -= mostra.length
    return { ...g, total: g.total ?? g.itens.length, itens: mostra }
  })
  return { grupos: res, ocultos }
}

// ── Listas: montagem ao vivo, saída adiada e gravação otimista ──
// As listas são remontadas a cada mudança dos itens (gravação, recarga,
// exclusão): mudar o prazo leva o item para o grupo certo na hora. Só a
// SAÍDA por mudança de status é adiada (criarSaidaAdiada): enquanto o item
// está "saindo", ele é agrupado e ordenado pelo status ANTERIOR, então fica
// no mesmo lugar, mas a linha mostra o estado novo (riscado, círculo marcado).

// Mapa id → { statusAnterior } (o que criarSaidaAdiada publica)
function comStatusAnterior(itens, saindo) {
  if (!saindo || saindo.size === 0) return itens || []
  return (itens || []).map(i => (saindo.has(i.id) ? { ...i, status: saindo.get(i.id).statusAnterior } : i))
}
function itensVivos(grupos, itens) {
  const vivo = new Map((itens || []).map(i => [i.id, i]))
  return grupos.map(g => ({ ...g, itens: g.itens.map(i => vivo.get(i.id)).filter(Boolean) }))
}

// Controle: filtros de filtrarItensLista; grupos por responsável
export function montarControle(itens, projetosPorId, filtros, pessoas, hoje = hojeSP(), saindo) {
  const lista = filtrarItensLista(comStatusAnterior(itens, saindo), projetosPorId, filtros)
  return itensVivos(agruparPorResponsavel(lista, pessoas, hoje), itens)
}
// Alinhamento ("Por prazo final", modo 'prazo') e "Por data de início" (modo
// 'inicio'): etapas entram (etapa com data também conta); concluídos não
export function montarAlinhamento(itens, projetosPorId, { projetoId = '', pessoa = PESSOA_TODOS } = {}, hoje = hojeSP(), saindo, modo = 'prazo') {
  const lista = filtrarItensLista(comStatusAnterior(itens, saindo), projetosPorId, { projetoId, pessoa, incluirEtapas: true })
  return itensVivos(agruparPorData(lista, hoje, modo), itens)
}

// O item (já com os campos novos) aparece nesta lista?
export function passaControle(item, projetosPorId, filtros) {
  return filtrarItensLista([item], projetosPorId, filtros).length === 1
}
export function passaAlinhamento(item, projetosPorId, { projetoId = '', pessoa = PESSOA_TODOS } = {}, hoje = hojeSP(), modo = 'prazo') {
  const m = MODOS_DATA[modo] || MODOS_DATA.prazo
  return filtrarItensLista([item], projetosPorId, { projetoId, pessoa, incluirEtapas: true }).length === 1
    && item.status !== 'concluido' && m.janela(item, hoje) !== null
}

// Grupo aberto? A escolha da pessoa (abertos: Map chave → bool) vale sobre o
// padrão; o padrão é aberto, menos os grupos marcados recolhido ("Sem prazo").
export function grupoAberto(grupo, abertos) {
  return abertos?.has(grupo.chave) ? abertos.get(grupo.chave) : !grupo.recolhido
}

// Texto do aviso na linha que vai sair
export function textoSaida(anterior, novo) {
  if (novo === 'concluido') return 'Concluído'
  if (anterior === 'concluido') return 'Reaberto'
  return novo === 'fazendo' ? 'Movido para Fazendo' : 'Movido para A fazer'
}

// Saída adiada: o item fica `espera` ms com o aviso ("aviso"), depois
// `fade` ms sumindo ("sumindo") e então sai. Cada item tem o seu tempo.
// agendar/cancelar são injetáveis (testes com relógio falso).
// aoMudar(Map id → { statusAnterior, texto, fase }) a cada mudança.
export const SAIDA_ESPERA_MS = 3000
export const SAIDA_FADE_MS = 250
export function criarSaidaAdiada({
  espera = SAIDA_ESPERA_MS, fade = SAIDA_FADE_MS, agendar = setTimeout, cancelar = clearTimeout, aoMudar = () => {},
} = {}) {
  const itens = new Map()
  const publicar = () => aoMudar(new Map([...itens].map(([id, s]) => [id, { statusAnterior: s.statusAnterior, texto: s.texto, fase: s.fase }])))
  function remover(id) {
    const s = itens.get(id)
    if (!s) return null
    cancelar(s.timer)
    itens.delete(id)
    publicar()
    return s
  }
  function iniciar(id, { statusAnterior, texto }) {
    const atual = itens.get(id)
    if (atual) cancelar(atual.timer)
    // já estava saindo: o "anterior" continua sendo o de antes da 1ª mudança
    const s = { statusAnterior: atual ? atual.statusAnterior : statusAnterior, texto, fase: 'aviso', timer: null }
    s.timer = agendar(() => {
      if (itens.get(id) !== s) return
      s.fase = 'sumindo'
      s.timer = agendar(() => { if (itens.get(id) === s) { itens.delete(id); publicar() } }, fade)
      publicar()
    }, espera)
    itens.set(id, s)
    publicar()
  }
  return {
    iniciar,
    remover,
    // devolve o status anterior (undefined se o item não estava saindo)
    desfazer: (id) => remover(id)?.statusAnterior,
    statusAnterior: (id) => itens.get(id)?.statusAnterior,
    tem: (id) => itens.has(id),
    // sair da tela ou mudar filtro: nada fica preso esperando timer
    limpar(silencioso = false) {
      for (const s of itens.values()) cancelar(s.timer)
      itens.clear()
      if (!silencioso) publicar()
    },
  }
}

// Gravação de um campo da lista, com a saída adiada:
//   passa(itemDepois) → o item com os campos novos continua nesta lista?
//   atualizar(id, campos) → Promise<bool> (otimista; reverte sozinho se falhar)
//   anunciar(texto) → leitor de tela
// Mudança de status que tira o item da lista → fica `espera` ms com
// "Concluído · Desfazer"; se a gravação falhar, a saída é cancelada.
export async function atualizarComSaida({ saida, passa, atualizar, anunciar = () => {} }, item, campos) {
  const mudaStatus = 'status' in campos && campos.status !== item.status
  if (mudaStatus) {
    const original = saida.statusAnterior(item.id) ?? item.status
    if (passa({ ...item, ...campos })) saida.remover(item.id)
    else {
      const texto = textoSaida(original, campos.status)
      saida.iniciar(item.id, { statusAnterior: original, texto })
      anunciar(`“${item.nome}”: ${texto.toLowerCase()}. Para desfazer, use o botão Desfazer na linha.`)
    }
  }
  const ok = await atualizar(item.id, campos)
  if (!ok && mudaStatus) saida.remover(item.id)
  return ok
}
// "Desfazer": cancela a saída e volta o status de antes
export async function desfazerSaida({ saida, atualizar, anunciar = () => {} }, item) {
  const anterior = saida.desfazer(item.id)
  if (anterior === undefined) return false
  anunciar(`“${item.nome}” voltou para a lista.`)
  return atualizar(item.id, { status: anterior })
}

// Gravação otimista de um item (usada por useGravacoesItens):
//   ler() → lista atual · escrever(fn) → atualiza a lista
//   salvar(id, campos) → Promise<{ data, error }> · avisar(error)
// A tela muda na hora; se o servidor recusar, só os campos enviados voltam.
export async function gravarItemOtimista({ ler, escrever, salvar, avisar = () => {} }, itemId, campos) {
  const antes = (ler() || []).find(i => i.id === itemId)
  if (!antes) return false
  const desfeito = Object.fromEntries(Object.keys(campos).map(k => [k, antes[k]]))
  escrever(lista => lista.map(i => (i.id === itemId ? { ...i, ...campos } : i)))
  let res
  try { res = await salvar(itemId, campos) } catch (e) { res = { error: e } }
  const { data, error } = res || {}
  if (error || !data) {
    escrever(lista => lista.map(i => (i.id === itemId ? { ...i, ...desfeito } : i)))
    avisar(error)
    return false
  }
  escrever(lista => lista.map(i => (i.id === itemId ? data : i)))
  return true
}

// ── Lista de projetos em linhas (/projetos) ──
// Nada de R$ aqui, para nenhum papel: a lista lê só projetos (sem financeiro)
// e projeto_itens (status, prazo e horas). Valor e margem ficam dentro do
// projeto, só para o master.

// Filtro "Situação": padrão Ativos. "Todos" = tudo menos arquivado; o master
// (verArquivados) tem também "Arquivados" (regra da 063: só ele os recebe).
export const SITUACAO_PADRAO_LISTA = 'ativo'
export function opcoesSituacaoLista(verArquivados = false) {
  return [
    { value: 'ativo', label: 'Ativos' },
    { value: 'pausado', label: 'Pausados' },
    { value: 'concluido', label: 'Concluídos' },
    { value: 'abertos', label: 'Todos' },
    ...(verArquivados ? [{ value: 'arquivado', label: 'Arquivados' }] : []),
  ]
}

// colunas lidas de projeto_itens para a lista (sem nenhum valor em R$)
export const SELECT_ITENS_LISTA_PROJETOS = 'id, projeto_id, parent_id, nivel, status, prazo, horas_estimadas, horas_realizadas'

// Uma linha por projeto, só com o que a lista mostra (lista fechada de campos).
export function linhasListaProjetos(projetos, itens, hoje = hojeSP()) {
  const porProjeto = new Map()
  for (const it of itens || []) {
    if (!porProjeto.has(it.projeto_id)) porProjeto.set(it.projeto_id, [])
    porProjeto.get(it.projeto_id).push(it)
  }
  return (projetos || []).map((p) => {
    const lista = porProjeto.get(p.id) || []
    const r = resumoItens(lista, hoje)
    const h = horasDoProjeto(lista)
    return {
      id: p.id,
      nome: p.nome,
      cliente: rotuloCliente(p),
      situacao: p.situacao,
      total: r.total,
      concluidos: r.concluidos,
      pct: r.pct,
      atrasados: r.atrasados,
      realizadas: h.realizadas,
      estimadas: h.estimadas,
      prazo: p.prazo_final || null,
      prazoVencido: !!p.prazo_final && p.prazo_final < hoje && !['concluido', 'arquivado'].includes(p.situacao),
    }
  })
}

// "40 h de 80 h"; sem estimativa: "12 h"; nada lançado: "—"
export function textoHorasLista({ realizadas = 0, estimadas = 0 } = {}) {
  if (!estimadas && !realizadas) return '—'
  if (!estimadas) return `${fmtHoras(realizadas)} h`
  return `${fmtHoras(realizadas)} h de ${fmtHoras(estimadas)} h`
}
