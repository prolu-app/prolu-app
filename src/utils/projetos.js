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
export function hojeSP(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(agora)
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
export function paramsCriarDoCrm({ linhaId, escolha, nome }) {
  const sem = escolha === 'sem'
  return {
    p_crm_linha_id: linhaId,
    p_precificacao_id: sem || !escolha ? null : escolha,
    p_sem_etapas: sem,
    p_nome: String(nome || '').trim() || null,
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
