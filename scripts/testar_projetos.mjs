// Testes da lógica pura da Gestão de Projetos (src/utils/projetos.js), sem
// navegador e sem dependência nova:
//
//   node scripts/testar_projetos.mjs
//
// Confere: "Atrasado" calculado no fuso de São Paulo, % concluído e
// atrasados, montagem da árvore (ordem, níveis, órfãos), subárvore para
// excluir, aviso de prazo do pai, reordenação, matriz de permissão por papel
// (espelho da migration_063), filtro/busca da lista e leitura de valor e tags;
// da migration_065: horas (leitura, somas por nível), caminho do breadcrumb,
// textos de exclusão, permissões por papel e a limpeza das anotações (XSS);
// da migration_067: texto do histórico, data e hora, fusão de registros,
// comentário (limpeza e vazio) e permissões de comentário.
//
// As listas (fase 3: /projetos/tarefas) e a lista de projetos em linhas
// ficam em scripts/testar_listas.mjs.

import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const p = await import(pathToFileURL(path.join(raiz, 'src/utils/projetos.js')).href)
const a = await import(pathToFileURL(path.join(raiz, 'src/utils/anotacoes.js')).href)
const at = await import(pathToFileURL(path.join(raiz, 'src/utils/atividades.js')).href)

let falhas = 0
let total = 0
function confere(nome, ok, detalhe) {
  total++
  if (ok) return
  falhas++
  console.log(`FALHOU  ${nome}${detalhe !== undefined ? `\n        ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`)
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ── hoje em São Paulo ──
// 02:30 UTC de 10/03 ainda é 09/03 em São Paulo (UTC-3)
confere('hojeSP vira o dia no fuso de São Paulo', p.hojeSP(new Date('2026-03-10T02:30:00Z')) === '2026-03-09', p.hojeSP(new Date('2026-03-10T02:30:00Z')))
confere('hojeSP de dia', p.hojeSP(new Date('2026-03-10T15:00:00Z')) === '2026-03-10')
confere('fmtData', p.fmtData('2026-03-09') === '09/03/2026' && p.fmtData(null) === '')

// ── atrasado ──
const hoje = '2026-03-10'
confere('prazo ontem, aberto = atrasado', p.itemAtrasado({ prazo: '2026-03-09', status: 'a_fazer' }, hoje))
confere('prazo ontem, fazendo = atrasado', p.itemAtrasado({ prazo: '2026-03-09', status: 'fazendo' }, hoje))
confere('prazo hoje não é atrasado', !p.itemAtrasado({ prazo: hoje, status: 'a_fazer' }, hoje))
confere('concluído nunca é atrasado', !p.itemAtrasado({ prazo: '2020-01-01', status: 'concluido' }, hoje))
confere('sem prazo nunca é atrasado', !p.itemAtrasado({ prazo: null, status: 'a_fazer' }, hoje))

// ── % concluído ──
const itensResumo = [
  { status: 'concluido', prazo: '2026-01-01' },
  { status: 'concluido' },
  { status: 'fazendo', prazo: '2026-03-01' },
  { status: 'a_fazer', prazo: '2026-12-01' },
  { status: 'a_fazer', prazo: '2026-02-01' },
  { status: 'a_fazer' },
]
const resumo = p.resumoItens(itensResumo, hoje)
confere('resumo: 2 de 6 = 33%', resumo.total === 6 && resumo.concluidos === 2 && resumo.pct === 33, resumo)
confere('resumo: 2 atrasados', resumo.atrasados === 2, resumo)
confere('resumo vazio = 0%', igual(p.resumoItens([], hoje), { total: 0, concluidos: 0, pct: 0, atrasados: 0 }))
confere('tudo concluído = 100%', p.resumoItens([{ status: 'concluido' }, { status: 'concluido' }], hoje).pct === 100)

// ── árvore ──
const planos = [
  { id: 'e2', parent_id: null, nivel: 1, ordem: 1, nome: 'Etapa 2' },
  { id: 'e1', parent_id: null, nivel: 1, ordem: 0, nome: 'Etapa 1' },
  { id: 't12', parent_id: 'e1', nivel: 2, ordem: 1, nome: 'Tarefa 1.2' },
  { id: 't11', parent_id: 'e1', nivel: 2, ordem: 0, nome: 'Tarefa 1.1' },
  { id: 's111', parent_id: 't11', nivel: 3, ordem: 0, nome: 'Sub 1.1.1' },
  { id: 'orfa', parent_id: 'nao-existe', nivel: 2, ordem: 0, nome: 'Órfã' },
]
const arvore = p.montarArvore(planos)
confere('árvore: etapas na ordem', igual(arvore.map(n => n.id), ['e1', 'e2']))
confere('árvore: tarefas na ordem', igual(arvore[0].filhos.map(n => n.id), ['t11', 't12']))
confere('árvore: subtarefa no lugar', igual(arvore[0].filhos[0].filhos.map(n => n.id), ['s111']))
confere('árvore: órfã fica de fora', !JSON.stringify(arvore).includes('orfa'))
confere('árvore: não altera a lista original', !('filhos' in planos[0]))
const empate = p.montarArvore([
  { id: 'b', parent_id: null, ordem: 0, created_at: '2026-01-02' },
  { id: 'a', parent_id: null, ordem: 0, created_at: '2026-01-01' },
])
confere('árvore: empate de ordem desempata pela criação', igual(empate.map(n => n.id), ['a', 'b']))
confere('subárvore da etapa inclui tarefas e subtarefas', igual([...p.idsDaSubarvore(planos, 'e1')].sort(), ['e1', 's111', 't11', 't12']))
confere('subárvore da subtarefa é só ela', igual([...p.idsDaSubarvore(planos, 's111')], ['s111']))

// ── aviso de prazo do pai ──
confere('filho termina depois do pai', p.passaDoPrazo({ prazo: '2026-04-02' }, '2026-04-01'))
confere('filho começa depois do prazo do pai', p.passaDoPrazo({ data_inicio: '2026-04-05' }, '2026-04-01'))
confere('filho dentro do prazo', !p.passaDoPrazo({ data_inicio: '2026-03-01', prazo: '2026-04-01' }, '2026-04-01'))
confere('pai sem prazo não avisa', !p.passaDoPrazo({ prazo: '2030-01-01' }, null))

// ── ordem ──
const irmaos = [{ id: 'a', ordem: 0 }, { id: 'b', ordem: 1 }, { id: 'c', ordem: 2 }]
confere('próxima ordem', p.proximaOrdem(irmaos) === 3 && p.proximaOrdem([]) === 0)
confere('mover b para cima', igual(p.moverItem(irmaos, 'b', -1), [{ id: 'b', ordem: 0 }, { id: 'a', ordem: 1 }]))
confere('mover b para baixo', igual(p.moverItem(irmaos, 'b', 1), [{ id: 'c', ordem: 1 }, { id: 'b', ordem: 2 }]))
confere('primeiro não sobe', igual(p.moverItem(irmaos, 'a', -1), []))
confere('último não desce', igual(p.moverItem(irmaos, 'c', 1), []))
confere('ordens repetidas viram sequência', igual(
  p.moverItem([{ id: 'x', ordem: 0 }, { id: 'y', ordem: 0 }, { id: 'z', ordem: 0 }], 'z', -1),
  [{ id: 'z', ordem: 1 }, { id: 'y', ordem: 2 }],
), p.moverItem([{ id: 'x', ordem: 0 }, { id: 'y', ordem: 0 }, { id: 'z', ordem: 0 }], 'z', -1))

// ── matriz de permissão (espelho da migration_063, regra revisada) ──
const CHAVES = ['verArquivados', 'verFinanceiro', 'criarProjeto', 'editarProjeto', 'excluirProjeto',
  'editarNomeOficial', 'arquivarProjeto', 'editarFinanceiro', 'editarEstimadas',
  'criarEtapa', 'renomearEtapa', 'excluirEtapa', 'reordenarEtapa', 'editarHorasEtapa', 'editarEtapa',
  'criarItem', 'editarItem', 'excluirItem', 'reordenarItem']
const ITENS = ['criarEtapa', 'renomearEtapa', 'excluirEtapa', 'reordenarEtapa', 'editarHorasEtapa', 'editarEtapa',
  'criarItem', 'editarItem', 'excluirItem', 'reordenarItem']
const com = (chaves) => Object.fromEntries(CHAVES.map(k => [k, chaves.includes(k)]))
// compara sem depender da ordem das chaves
const mesma = (a, b) => igual(Object.keys(a).sort().map(k => [k, a[k]]), Object.keys(b).sort().map(k => [k, b[k]]))
const tudo = com(CHAVES)
const nada = com([])
const comumAtivo = com(ITENS)
const gestorAtivo = com([...ITENS, 'criarProjeto', 'editarProjeto', 'excluirProjeto'])

confere('master pode tudo', mesma(p.permissoesProjeto({ papel: 'master' }), tudo), p.permissoesProjeto({ papel: 'master' }))
confere('prolu_admin no próprio escritório = master', mesma(p.permissoesProjeto({ papel: 'prolu_admin' }), tudo))
confere('master também mexe em arquivado', mesma(p.permissoesProjeto({ papel: 'master', arquivado: true }), tudo))
confere('gestor: cria/edita/exclui projeto e todos os itens; sem nome oficial, arquivar e financeiro',
  mesma(p.permissoesProjeto({ papel: 'gestor' }), gestorAtivo), p.permissoesProjeto({ papel: 'gestor' }))
confere('comum: não grava projeto; cria/renomeia/reordena/exclui etapas, tarefas e subtarefas',
  mesma(p.permissoesProjeto({ papel: 'comum' }), comumAtivo), p.permissoesProjeto({ papel: 'comum' }))
confere('gestor cria projeto, comum não',
  p.permissoesProjeto({ papel: 'gestor' }).criarProjeto && !p.permissoesProjeto({ papel: 'comum' }).criarProjeto)
for (const papel of ['gestor', 'comum']) {
  confere(`${papel}: nunca vê financeiro nem arquivados`,
    !p.permissoesProjeto({ papel }).verFinanceiro && !p.permissoesProjeto({ papel }).verArquivados)
  // criarProjeto não depende do projeto aberto: o gestor segue criando outros
  confere(`${papel}: nada em arquivado`,
    mesma(p.permissoesProjeto({ papel, arquivado: true }), papel === 'gestor' ? com(['criarProjeto']) : nada))
}
confere('estimadas: só master e prolu_admin (migration_066)',
  p.permissoesProjeto({ papel: 'master' }).editarEstimadas && p.permissoesProjeto({ papel: 'prolu_admin' }).editarEstimadas
  && p.permissoesProjeto({ papel: 'master', arquivado: true }).editarEstimadas
  && !p.permissoesProjeto({ papel: 'gestor' }).editarEstimadas && !p.permissoesProjeto({ papel: 'comum' }).editarEstimadas)
confere('vitrine: master só lê (vê arquivados e financeiro)',
  mesma(p.permissoesProjeto({ papel: 'master', somenteLeitura: true }), com(['verArquivados', 'verFinanceiro'])))
confere('vitrine: gestor não cria projeto', !p.permissoesProjeto({ papel: 'gestor', somenteLeitura: true }).criarProjeto)
confere('prolu_admin em outro escritório só lê',
  mesma(p.permissoesProjeto({ papel: 'prolu_admin', outroEscritorio: true }), com(['verArquivados', 'verFinanceiro'])))
confere('papel desconhecido não faz nada', mesma(p.permissoesProjeto({ papel: 'x' }), nada))
confere('sem argumentos não faz nada', mesma(p.permissoesProjeto(), nada))

const permComum = p.permissoesProjeto({ papel: 'comum' })
const itemTudo = { renomear: true, editarCampos: true, editarHoras: true, editarEstimadas: false, excluir: true, reordenar: true, criarFilho: true }
confere('comum na etapa: renomeia, edita, horas trabalhadas, reordena, exclui e cria tarefa; estimadas não',
  igual(p.permissoesItem(permComum, 1), itemTudo), p.permissoesItem(permComum, 1))
confere('comum na tarefa: tudo menos estimadas', igual(p.permissoesItem(permComum, 2), itemTudo))
confere('comum em arquivado: nada no item',
  !Object.values(p.permissoesItem(p.permissoesProjeto({ papel: 'comum', arquivado: true }), 1)).some(Boolean))
confere('subtarefa não tem filhos', p.permissoesItem(p.permissoesProjeto({ papel: 'master' }), 3).criarFilho === false)

// ── lista ──
const projetos = [
  { id: 1, nome: 'Casa Açaí', situacao: 'ativo', clientes: { nome: 'Joana' }, tags: ['reforma'] },
  { id: 2, nome: 'Loja', situacao: 'pausado', cliente_nome: 'Pedro', cidade: 'Londrina', tags: [] },
  { id: 3, nome: 'Antigo', situacao: 'arquivado', tags: [] },
  { id: 4, nome: 'Feito', nome_oficial: 'PRJ-004', situacao: 'concluido', tags: [] },
]
const ids = (lista) => lista.map(x => x.id)
confere('padrão esconde arquivados', igual(ids(p.filtrarProjetos(projetos)), [1, 2, 4]))
confere('todos', igual(ids(p.filtrarProjetos(projetos, { situacao: 'todos' })), [1, 2, 3, 4]))
confere('só arquivados', igual(ids(p.filtrarProjetos(projetos, { situacao: 'arquivado' })), [3]))
confere('busca sem acento no nome', igual(ids(p.filtrarProjetos(projetos, { busca: 'acai' })), [1]))
confere('busca no cliente cadastrado', igual(ids(p.filtrarProjetos(projetos, { busca: 'joana' })), [1]))
confere('busca no cliente digitado e na cidade', igual(ids(p.filtrarProjetos(projetos, { busca: 'londri' })), [2]))
confere('busca no nome oficial', igual(ids(p.filtrarProjetos(projetos, { busca: 'prj-004' })), [4]))
confere('busca nas tags', igual(ids(p.filtrarProjetos(projetos, { busca: 'REFORMA' })), [1]))
confere('rotuloCliente prefere o cadastrado', p.rotuloCliente({ clientes: { nome: 'A' }, cliente_nome: 'B' }) === 'A' && p.rotuloCliente({ cliente_nome: 'B' }) === 'B')

// ── valor e tags ──
confere('valor BR com milhar e centavos', p.parseValorBR('R$ 12.500,50') === 12500.5)
confere('valor com ponto decimal', p.parseValorBR('1234.5') === 1234.5)
confere('valor vazio = null', p.parseValorBR('  ') === null)
confere('valor inválido = NaN', Number.isNaN(p.parseValorBR('12a')))
confere('tags limpas e sem repetição', igual(p.parseTags(' casa, reforma,, casa '), ['casa', 'reforma']))

// ── projeto a partir do CRM (migration_064) ──
confere('valor do CRM: número e texto', p.valorDoCrm(15000) === 15000 && p.valorDoCrm('2500.5') === 2500.5)
confere('valor do CRM: vazio = null', p.valorDoCrm('') === null && p.valorDoCrm('  ') === null && p.valorDoCrm(null) === null && p.valorDoCrm(undefined) === null)
confere('valor do CRM: lixo = null', p.valorDoCrm('abc') === null)
confere('diverge: iguais não avisam', !p.valorDivergeDoCrm(15000, 15000) && !p.valorDivergeDoCrm('15000.00', '15000'))
confere('diverge: centavos de arredondamento não avisam', !p.valorDivergeDoCrm(0.1 + 0.2, 0.3))
confere('diverge: valor mudou no CRM', p.valorDivergeDoCrm(15000, 16000))
confere('diverge: vazio x preenchido', p.valorDivergeDoCrm(null, 1000) && p.valorDivergeDoCrm(1000, ''))
confere('diverge: vazio x vazio não avisa', !p.valorDivergeDoCrm(null, '') && !p.valorDivergeDoCrm(null, undefined))
const precs = [
  { id: 'a', created_at: '2026-10-01T10:00:00Z' },
  { id: 'b', created_at: '2026-10-03T10:00:00Z' },
  { id: 'c', created_at: '2026-10-02T10:00:00Z' },
]
confere('precificações: mais recente primeiro', igual(p.ordenarPrecificacoes(precs).map(x => x.id), ['b', 'c', 'a']))
confere('precificações: não altera a lista original', precs[0].id === 'a')
confere('params: precificação escolhida', igual(p.paramsCriarDoCrm({ linhaId: 'L', escolha: 'b', nome: ' Casa ' }),
  { p_crm_linha_id: 'L', p_precificacao_id: 'b', p_sem_etapas: false, p_nome: 'Casa' }))
confere('params: sem etapas', igual(p.paramsCriarDoCrm({ linhaId: 'L', escolha: 'sem', nome: '' }),
  { p_crm_linha_id: 'L', p_precificacao_id: null, p_sem_etapas: true, p_nome: null }))
confere('params: nenhuma escolhida = a mais recente no servidor', igual(p.paramsCriarDoCrm({ linhaId: 'L', escolha: '', nome: 'X' }),
  { p_crm_linha_id: 'L', p_precificacao_id: null, p_sem_etapas: false, p_nome: 'X' }))

// ── horas (migration_065) ──
confere('parseHoras: vírgula e ponto', p.parseHoras('1,5') === 1.5 && p.parseHoras('1.5') === 1.5 && p.parseHoras(' 8 ') === 8)
confere('parseHoras: vazio = null', p.parseHoras('') === null && p.parseHoras('  ') === null && p.parseHoras(null) === null)
const horasInvalidas = ['abc', '-1', '1,2,3', '1e3', '100001', '1,555', '0x10']
confere('parseHoras: inválidos = NaN', horasInvalidas.every(t => Number.isNaN(p.parseHoras(t))), horasInvalidas.map(t => [t, p.parseHoras(t)]))
confere('parseHoras: limites', p.parseHoras('0') === 0 && p.parseHoras('100000') === 100000 && p.parseHoras('2,') === 2)
confere('fmtHoras', p.fmtHoras(1.5) === '1,5' && p.fmtHoras(8) === '8' && p.fmtHoras(null) === '' && p.fmtHoras('2.25') === '2,25')

const comHoras = [
  { id: 'e1', parent_id: null, nivel: 1, horas_estimadas: null, horas_realizadas: 0 },
  { id: 't1', parent_id: 'e1', nivel: 2, horas_estimadas: 2, horas_realizadas: 1 },     // horas soltas (064)
  { id: 's1', parent_id: 't1', nivel: 3, horas_estimadas: 4, horas_realizadas: 1.5 },
  { id: 's2', parent_id: 't1', nivel: 3, horas_estimadas: 3, horas_realizadas: null },
  { id: 't2', parent_id: 'e1', nivel: 2, horas_estimadas: 5, horas_realizadas: 2.25 },  // folha
  { id: 't3', parent_id: 'e1', nivel: 2, horas_estimadas: null, horas_realizadas: 0 },  // folha sem estimativa
  { id: 'e2', parent_id: null, nivel: 1, horas_estimadas: 1.5, horas_realizadas: 0 },   // etapa vazia com horas próprias
  { id: 'e3', parent_id: null, nivel: 1 },                                              // etapa vazia
]
const hs = p.horasPorItem(comHoras)
const h = (id) => hs.get(id)
confere('horas: subtarefa é folha editável', igual(h('s1'), { estimadas: 4, realizadas: 1.5, temFilhos: false, editavel: true, realizadasProprias: 0 }), h('s1'))
confere('horas: tarefa com subtarefas = próprias + subtarefas, só leitura',
  igual(h('t1'), { estimadas: 9, realizadas: 2.5, temFilhos: true, editavel: false, realizadasProprias: 1 }), h('t1'))
confere('horas: tarefa folha editável', h('t2').editavel && h('t2').estimadas === 5 && h('t2').realizadas === 2.25)
confere('horas: etapa soma as tarefas (2+4+3 + 5 + 0 = 14; 1+1,5+2,25 = 4,75)',
  igual(h('e1'), { estimadas: 14, realizadas: 4.75, temFilhos: true, editavel: false, realizadasProprias: 0 }), h('e1'))
confere('horas: etapa vazia nunca é editável na linha', h('e2').editavel === false && h('e3').editavel === false)
confere('horas: etapa vazia mostra as próprias', h('e2').estimadas === 1.5 && h('e3').estimadas === 0)
confere('horas: total do projeto', igual(p.horasDoProjeto(comHoras), { estimadas: 15.5, realizadas: 4.75 }), p.horasDoProjeto(comHoras))
confere('horas: sem erro de ponto flutuante',
  p.horasPorItem([{ id: 'x', nivel: 1 }, { id: 'y', parent_id: 'x', nivel: 2, horas_estimadas: 0.1 }, { id: 'z', parent_id: 'x', nivel: 2, horas_estimadas: 0.2 }]).get('x').estimadas === 0.3)
confere('horas: ciclo inválido não trava',
  p.horasPorItem([{ id: 'a', parent_id: 'b', nivel: 2 }, { id: 'b', parent_id: 'a', nivel: 2 }]).size === 2)

// ── caminho (breadcrumb) e subir ──
confere('caminho da subtarefa', igual(p.caminhoDoItem(planos, 's111').map(i => i.id), ['e1', 't11', 's111']))
confere('caminho da tarefa', igual(p.caminhoDoItem(planos, 't12').map(i => i.id), ['e1', 't12']))
confere('caminho da etapa', igual(p.caminhoDoItem(planos, 'e2').map(i => i.id), ['e2']))
confere('caminho de item inexistente = vazio', igual(p.caminhoDoItem(planos, 'nada'), []))
confere('caminho com ciclo não trava',
  p.caminhoDoItem([{ id: 'a', parent_id: 'b' }, { id: 'b', parent_id: 'a' }], 'a').length === 2)
confere('subir: etapa volta ao projeto', p.rotuloSubir({ nivel: 1 }, null) === 'Voltar ao projeto')
confere('subir: tarefa sobe para a etapa', p.rotuloSubir({ nivel: 2 }, { nome: 'Estudo' }) === 'Subir para Estudo')

// ── exclusão ──
const ex = p.textosExcluir({ id: 'e1', nivel: 1, nome: 'Etapa 1' }, planos)
confere('excluir etapa: conta tarefas e subtarefas', ex.titulo === 'Excluir etapa “Etapa 1”?' && ex.botao === 'Excluir etapa'
  && ex.aviso.startsWith('2 tarefas e 1 subtarefa dentro dela também serão apagadas'), ex)
const ext = p.textosExcluir({ id: 't11', nivel: 2, nome: 'Briefing' }, planos)
confere('excluir tarefa: 1 subtarefa', ext.titulo === 'Excluir tarefa “Briefing”?' && ext.aviso.startsWith('1 subtarefa dentro dela também será apagada'), ext)
confere('excluir folha: só o aviso de não desfazer', p.textosExcluir({ id: 's111', nivel: 3, nome: 'x' }, planos).aviso === 'Não dá para desfazer.')
confere('progresso do grupo não conta a própria etapa',
  p.progressoDoGrupo([{ id: 'e', status: 'concluido' }, { id: 't', parent_id: 'e', status: 'a_fazer' }, { id: 'u', parent_id: 'e', status: 'concluido' }], 'e', hoje).pct === 50)
confere('círculo alterna', p.alternarConcluido('concluido') === 'a_fazer' && p.alternarConcluido('fazendo') === 'concluido')

// ── permissões na tabela e na página do item: mesma matriz, por papel ──
for (const papel of ['master', 'gestor', 'comum']) {
  for (const nivel of [1, 2, 3]) {
    const pi = p.permissoesItem(p.permissoesProjeto({ papel }), nivel)
    confere(`${papel} edita ${p.NIVEL_ROTULO[nivel].toLowerCase()} (nome, campos, horas, excluir)`, pi.renomear && pi.editarCampos && pi.editarHoras && pi.excluir)
    const arq = p.permissoesItem(p.permissoesProjeto({ papel, arquivado: true }), nivel)
    confere(`${papel} em projeto arquivado: ${papel === 'master' ? 'edita' : 'só lê'} (nível ${nivel})`,
      papel === 'master' ? arq.editarCampos : !Object.values(arq).some(Boolean))
  }
}
for (const nivel of [1, 2, 3]) {
  confere(`estimadas no item (nível ${nivel}): master sim, gestor e comum não`,
    p.permissoesItem(p.permissoesProjeto({ papel: 'master' }), nivel).editarEstimadas
    && !p.permissoesItem(p.permissoesProjeto({ papel: 'gestor' }), nivel).editarEstimadas
    && !p.permissoesItem(p.permissoesProjeto({ papel: 'comum' }), nivel).editarEstimadas)
}
confere('horas trabalhadas: gestor e comum seguem editando', p.permissoesItem(p.permissoesProjeto({ papel: 'gestor' }), 2).editarHoras && p.permissoesItem(p.permissoesProjeto({ papel: 'comum' }), 3).editarHoras)
confere('horas: própria trabalhada em item com filhos entra no total e é informada', h('t1').realizadasProprias === 1 && h('t1').realizadas === 2.5)
confere('vitrine: ninguém edita item', !Object.values(p.permissoesItem(p.permissoesProjeto({ papel: 'master', somenteLeitura: true }), 2)).some(Boolean))
confere('prolu_admin em outro escritório não edita item', !Object.values(p.permissoesItem(p.permissoesProjeto({ papel: 'prolu_admin', outroEscritorio: true }), 2)).some(Boolean))

// ── anotações: limpeza (XSS) ──
const doc = (...content) => ({ type: 'doc', content })
const par = (...content) => ({ type: 'paragraph', content })
const txt = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text })
const link = (href) => [{ type: 'link', attrs: { href } }]
const hrefs = (d) => JSON.stringify(d || {}).match(/"href":"[^"]*"/g) || []

const bom = doc(
  { type: 'heading', attrs: { level: 2 }, content: [txt('Título')] },
  par(txt('negrito', [{ type: 'bold' }]), txt(' e '), txt('site', link('https://exemplo.com/a?b=1'))),
  { type: 'paragraph', attrs: { tamanho: 'pequeno' }, content: [txt('nota')] },
  { type: 'bulletList', content: [{ type: 'listItem', content: [par(txt('um'))] }] },
  { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [par(txt('dois'))] }] },
)
confere('anotação válida passa igual', igual(a.sanitizarAnotacao(bom), bom), a.sanitizarAnotacao(bom))
confere('limpar não altera a entrada', bom.content.length === 5)

const xssLinks = [
  'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)',
  '\u0001javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==', 'vbscript:msgbox(1)',
  'file:///etc/passwd', '//evil.com', '/relativo', 'https://user:senha@evil.com', 'https:alert(1)', 'http://', '#topo',
  'https://exemplo.com/\u2028x', 'blob:https://exemplo.com/x', 'mailto:a@b.com', `https://${'a'.repeat(2100)}.com`,
]
for (const href of xssLinks) {
  const r = a.sanitizarAnotacao(doc(par(txt('clique', link(href)))))
  confere(`link recusado: ${JSON.stringify(href).slice(0, 40)}`, hrefs(r).length === 0 && r?.content?.[0]?.content?.[0]?.text === 'clique', r)
}
confere('link http aceito e normalizado', hrefs(a.sanitizarAnotacao(doc(par(txt('x', link('HTTP://Exemplo.com')))))).join() === '"href":"http://exemplo.com/"')
confere('urlSegura', a.urlSegura('https://a.com') === 'https://a.com/' && a.urlSegura('javascript:x') === null && a.urlSegura(42) === null)
confere('urlDigitada completa https', a.urlDigitada('exemplo.com/x') === 'https://exemplo.com/x' && a.urlDigitada('site.com:8080') === 'https://site.com:8080/')
confere('urlDigitada recusa outros protocolos', a.urlDigitada('javascript:alert(1)') === null && a.urlDigitada('data:text/html,x') === null && a.urlDigitada('') === null)

const atributosSoltos = a.sanitizarAnotacao(doc({
  type: 'paragraph', attrs: { style: 'background:url(javascript:x)', class: 'x', onclick: 'alert(1)', tamanho: 'enorme' },
  content: [txt('a', [{ type: 'link', attrs: { href: 'https://ok.com', target: '_self', rel: 'opener', onclick: 'x' } }, { type: 'bold', attrs: { style: 'x' } }])],
}))
confere('atributos soltos caem (style, class, on*, target, rel)', igual(atributosSoltos, doc({
  type: 'paragraph', content: [txt('a', [{ type: 'link', attrs: { href: 'https://ok.com/' } }, { type: 'bold' }])],
})), atributosSoltos)

const nosProibidos = a.sanitizarAnotacao(doc(
  { type: 'image', attrs: { src: 'https://x/a.png', onerror: 'alert(1)' } },
  { type: 'iframe', attrs: { src: 'javascript:alert(1)' } },
  { type: 'script', content: [txt('alert(1)')] },
  { type: 'codeBlock', content: [txt('x')] },
  par(txt('fica')),
))
confere('nós fora da lista caem (imagem, iframe, script, código)', igual(nosProibidos, doc(par(txt('fica')))), nosProibidos)

const tagEmTexto = a.sanitizarAnotacao(doc(par(txt('<script>alert(1)</script><img src=x onerror=alert(1)>'))))
confere('HTML dentro do texto continua texto (React escapa ao exibir)', tagEmTexto.content[0].content[0].text.includes('<script>'))
confere('marcas desconhecidas e repetidas caem', igual(
  a.sanitizarAnotacao(doc(par(txt('a', [{ type: 'bold' }, { type: 'bold' }, { type: 'code' }, { type: 'textStyle', attrs: { color: 'red' } }, null])))),
  doc(par(txt('a', [{ type: 'bold' }])))))
confere('heading só nível 2', a.sanitizarAnotacao(doc({ type: 'heading', attrs: { level: 1 }, content: [txt('x')] })).content[0].attrs.level === 2)
confere('texto solto vira parágrafo', igual(a.sanitizarAnotacao(doc(txt('solto'))), doc(par(txt('solto')))))
confere('item de lista sem parágrafo ganha um', igual(
  a.sanitizarAnotacao(doc({ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [par(txt('x'))] }] }] }] })).content[0].content[0].content[0],
  { type: 'paragraph' }))
confere('listItem fora de lista cai; lista sem itens cai',
  a.sanitizarAnotacao(doc({ type: 'listItem', content: [par(txt('x'))] }, { type: 'bulletList', content: [par(txt('y'))] })) === null)
confere('texto não-string cai', a.sanitizarAnotacao(doc(par({ type: 'text', text: { toString: 'x' } }))) === null)
confere('entradas inválidas = null', [null, undefined, 42, 'texto', '<p>x</p>', [], { type: 'paragraph' }, { type: 'doc', content: 'x' }]
  .every(v => a.sanitizarAnotacao(v) === null))
confere('JSON em texto também é limpo', igual(a.sanitizarAnotacao(JSON.stringify(doc(par(txt('ok', link('javascript:x')))))), doc(par(txt('ok')))))
confere('__proto__ não contamina', (() => {
  const r = a.sanitizarAnotacao(JSON.parse('{"type":"doc","__proto__":{"polu":1},"content":[{"type":"paragraph","__proto__":{"polu":1},"content":[{"type":"text","text":"x"}]}]}'))
  return ({}).polu === undefined && !('polu' in r) && !('polu' in r.content[0])
})())
let fundo = par(txt('fundo'))
for (let i = 0; i < 50; i++) fundo = { type: 'bulletList', content: [{ type: 'listItem', content: [par(txt(`n${i}`)), fundo] }] }
confere('aninhamento profundo é cortado sem travar', JSON.stringify(a.sanitizarAnotacao(doc(fundo))).split('bulletList').length - 1 <= 8)
confere('vazia: só parágrafos vazios = null', a.sanitizarAnotacao(doc(par(), par(txt('   ')))) === null && a.anotacaoVazia(doc(par())))
const grande = doc(...Array.from({ length: 2000 }, () => par(txt('x'.repeat(60)))))
confere('acima do limite: erro e não grava', !!a.anotacaoParaGravar(grande).erro && a.tamanhoAnotacao(grande) > a.ANOTACAO_MAX)
confere('dentro do limite: grava limpo', igual(a.anotacaoParaGravar(bom), { valor: bom }))
confere('vazia grava null', igual(a.anotacaoParaGravar(doc(par())), { valor: null }))
// o banco mede jsonb::text (põe espaço depois de ":" e ","); 120 000 lá cobre 100 000 aqui
confere('folga do limite do banco cobre o pior caso', (() => {
  const d = doc(...Array.from({ length: 900 }, () => par(txt('a', [{ type: 'bold' }, { type: 'italic' }, { type: 'underline' }]))))
  const js = JSON.stringify(d)
  const pg = js.replace(/":/g, '": ').replace(/,(?=["{\[])/g, ', ')
  return pg.length / js.length < 1.2
})())

// ── setas do campo de horas (0,5 em 0,5) ──
confere('passo: soma e subtrai 0,5', p.passoHoras('1', 1) === '1,5' && p.passoHoras('1,5', -1) === '1' && p.passoHoras('2,25', 1) === '2,75')
confere('passo: vazio ou inválido parte de 0', p.passoHoras('', 1) === '0,5' && p.passoHoras('abc', 1) === '0,5' && p.passoHoras('', -1) === '0')
confere('passo: nunca negativo', p.passoHoras('0', -1) === '0' && p.passoHoras('0,3', -1) === '0')
confere('fmtHoras volta a ser lido por parseHoras (sem milhar)', p.fmtHoras(1234.5) === '1234,5' && p.parseHoras(p.fmtHoras(1234.5)) === 1234.5)
confere('passo: nunca passa de 100 000', p.passoHoras('100000', 1) === '100000' && p.passoHoras('99999,8', 1) === '100000')
confere('passo: 2,5 + 0,5 = 3 e 2 - 0,5 = 1,5', p.passoHoras('2,5', 1) === '3' && p.passoHoras('2', -1) === '1,5')
// cliques seguidos (o campo encadeia o texto do passo anterior): 2 → 2,5 → 3 → 3,5, sem pular nem voltar
{
  const seq = ['2']
  for (let i = 0; i < 3; i++) seq.push(p.passoHoras(seq[seq.length - 1], 1))
  confere('passo: cliques seguidos somam de forma contínua', igual(seq, ['2', '2,5', '3', '3,5']), seq)
}
// sem erro de ponto flutuante: 0,1 + 0,2 não vira 0,30000000000000004
confere('passo: arredonda sem erro de ponto flutuante',
  p.passoHoras('0,1', 1, 0.2) === '0,3' && p.passoHoras('0,1', 1) === '0,6' && p.passoHoras('0,7', -1) === '0,2')
{
  // 200 passos para cima e 200 para baixo voltam exatamente ao início
  let t = '0,1'
  for (let i = 0; i < 200; i++) t = p.passoHoras(t, 1)
  const topo = t
  for (let i = 0; i < 200; i++) t = p.passoHoras(t, -1)
  confere('passo: ida e volta sem acumular erro', topo === '100,1' && t === '0,1', [topo, t])
}
confere('passo: limites ao segurar (não passa de 0 nem de 100 000)',
  p.passoHoras(p.passoHoras('0,5', -1), -1) === '0' && p.passoHoras(p.passoHoras('99999,5', 1), 1) === '100000')

// ── Atividade (migration_067) ──
const log = (acao, dados, extra = {}) => ({ tipo: 'log', acao, dados, autor_id: 'u1', created_at: '2026-11-26T19:00:00Z', ...extra })
confere('histórico: status em português', at.textoLog(log('status_alterado', { campo: 'status', de: 'fazendo', para: 'concluido' }), 2)
  === 'alterou o status de Fazendo para Concluído')
confere('histórico: responsável vazio vira "sem responsável"', at.textoLog(log('responsavel_alterado', { campo: 'responsavel', para: 'Ana' }), 2)
  === 'alterou o responsável de sem responsável para Ana')
confere('histórico: prazo em dd/mm/aaaa, sem mudar de dia', at.textoLog(log('prazo_alterado', { campo: 'prazo', de: '2026-11-30', para: '2026-12-01' }), 2)
  === 'alterou o prazo de 30/11/2026 para 01/12/2026')
confere('histórico: início removido vira "sem data"', at.textoLog(log('inicio_alterado', { campo: 'inicio', de: '2026-11-02' }), 2)
  === 'alterou o início de 02/11/2026 para sem data')
confere('histórico: horas com vírgula e "h"', at.textoLog(log('horas_trabalhadas_alteradas', { campo: 'horas_realizadas', de: '0', para: '2.5' }), 3)
  === 'alterou as horas trabalhadas de 0 h para 2,5 h')
confere('histórico: estimadas vazias = "sem estimativa"', at.textoLog(log('horas_estimadas_alteradas', { campo: 'horas_estimadas', para: '8' }), 2)
  === 'alterou as horas estimadas de sem estimativa para 8 h')
confere('histórico: renomeou com aspas', at.textoLog(log('nome_alterado', { campo: 'nome', de: 'A', para: 'B' }), 1) === 'renomeou de “A” para “B”')
confere('histórico: criação e subitens pelo nível', at.textoLog(log('item_criado', {}), 2) === 'criou a tarefa'
  && at.textoLog(log('subitem_criado', { nome: 'Medição' }), 2) === 'adicionou a subtarefa “Medição”'
  && at.textoLog(log('subitem_excluido', { nome: 'Planta' }), 1) === 'excluiu a tarefa “Planta”')
confere('histórico: ação desconhecida não quebra', at.textoLog(log('outra', {}), 2) === 'fez uma alteração')

confere('data e hora em São Paulo ("26/11/2026 às 16:02")', at.fmtDataHora('2026-11-26T19:02:00Z') === '26/11/2026 às 16:02')
confere('data e hora: virada do dia pelo fuso', at.fmtDataHora('2026-12-01T02:30:00Z') === '30/11/2026 às 23:30')
confere('data completa no tooltip', at.fmtDataHoraCompleta('2026-11-26T19:02:05Z') === 'quinta-feira, 26 de novembro de 2026 às 16:02:05')
confere('data inválida vira texto vazio', at.fmtDataHora('x') === '')

const pessoas = [{ id: 'u1', nome: 'André' }, { id: 'u2', email: 'b@x.com' }]
confere('autor: nome, e-mail, Sistema, anotação anterior, removido',
  at.nomeAutor({ tipo: 'log', autor_id: 'u1' }, pessoas) === 'André'
  && at.nomeAutor({ tipo: 'comentario', autor_id: 'u2' }, pessoas) === 'b@x.com'
  && at.nomeAutor({ tipo: 'log', autor_id: null }, pessoas) === 'Sistema'
  && at.nomeAutor({ tipo: 'comentario', autor_id: null, dados: { anotacao_anterior: true } }, pessoas) === 'Anotação anterior'
  && at.nomeAutor({ tipo: 'comentario', autor_id: null, dados: {} }, pessoas) === 'Autor desconhecido'
  && at.nomeAutor({ tipo: 'comentario', autor_id: 'u9' }, pessoas) === 'Pessoa removida da equipe')

// fusão para exibir (lista do mais novo para o mais antigo)
const h1 = log('horas_trabalhadas_alteradas', { campo: 'horas_realizadas', de: '1', para: '2' }, { id: 'n', created_at: '2026-11-26T19:05:00Z' })
const h0 = log('horas_trabalhadas_alteradas', { campo: 'horas_realizadas', de: '0', para: '1' }, { id: 'v', created_at: '2026-11-26T19:00:00Z' })
const fundido = at.agruparLogs([h1, h0])
confere('fusão: mesmo autor e campo em até 10 min vira uma linha (de 0 para 2)',
  fundido.length === 1 && fundido[0].id === 'n' && fundido[0].dados.de === '0' && fundido[0].dados.para === '2', fundido)
confere('fusão: mais de 10 min não funde',
  at.agruparLogs([h1, { ...h0, created_at: '2026-11-26T18:50:00Z' }]).length === 2)
confere('fusão: outro autor não funde', at.agruparLogs([h1, { ...h0, autor_id: 'u2' }]).length === 2)
confere('fusão: Sistema (sem autor) não funde', at.agruparLogs([{ ...h1, autor_id: null }, { ...h0, autor_id: null }]).length === 2)
confere('fusão: comentário no meio separa',
  at.agruparLogs([h1, { tipo: 'comentario', id: 'c', autor_id: 'u1', created_at: '2026-11-26T19:03:00Z' }, h0]).length === 3)
confere('fusão: voltar ao valor inicial some',
  at.agruparLogs([log('horas_trabalhadas_alteradas', { campo: 'horas_realizadas', de: '3', para: '0' }, { created_at: '2026-11-26T19:05:00Z' }), h0.dados.de === '0' && h0]).length === 0)
confere('fusão: "subitem criado" seguidos não se juntam',
  at.agruparLogs([log('subitem_criado', { nome: 'A' }), log('subitem_criado', { nome: 'B' })]).length === 2)

// comentário: limpeza e vazio
const docTexto = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })
confere('comentário vazio é recusado', at.comentarioParaGravar({ type: 'doc', content: [{ type: 'paragraph' }] }).erro === 'Escreva um comentário.')
confere('comentário com texto passa', igual(at.comentarioParaGravar(docTexto('oi')).valor, docTexto('oi')))
const comXss = at.comentarioParaGravar({ type: 'doc', content: [{ type: 'paragraph', content: [
  { type: 'text', text: 'clique', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
  { type: 'image', attrs: { src: 'x' } },
] }] })
confere('comentário: link javascript: e imagem saem', !JSON.stringify(comXss.valor).includes('javascript') && !JSON.stringify(comXss.valor).includes('image'), comXss)
const docGrande = { type: 'doc', content: Array.from({ length: 6 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(19000) }] })) }
confere('comentário: mesmo limite das anotações (100 000)', !!at.comentarioParaGravar(docGrande).erro)

// permissões de comentário
const pm = p.permissoesProjeto({ papel: 'master' })
const pg = p.permissoesProjeto({ papel: 'gestor' })
const pc = p.permissoesProjeto({ papel: 'comum' })
const pv = p.permissoesProjeto({ papel: 'master', somenteLeitura: true })
const pa = p.permissoesProjeto({ papel: 'prolu_admin', outroEscritorio: true })
const cDo = (autor, dados = {}) => ({ tipo: 'comentario', autor_id: autor, dados })
confere('comentário: autor edita e exclui o próprio', igual(at.permissoesAtividade(pc, 'comum', 'c', cDo('c')), { editar: true, excluir: true }))
confere('comentário: comum não mexe no de outra pessoa', igual(at.permissoesAtividade(pc, 'comum', 'c', cDo('g')), { editar: false, excluir: false }))
confere('comentário: gestor não exclui o de outra pessoa', igual(at.permissoesAtividade(pg, 'gestor', 'g', cDo('c')), { editar: false, excluir: false }))
confere('comentário: master exclui o alheio, mas não edita', igual(at.permissoesAtividade(pm, 'master', 'm', cDo('g')), { editar: false, excluir: true }))
confere('comentário: anotação anterior (sem autor) só o master edita e exclui',
  igual(at.permissoesAtividade(pm, 'master', 'm', cDo(null, { anotacao_anterior: true })), { editar: true, excluir: true })
  && igual(at.permissoesAtividade(pg, 'gestor', 'g', cDo(null, { anotacao_anterior: true })), { editar: false, excluir: false }))
confere('comentário: vitrine e prolu_admin de fora não mexem',
  igual(at.permissoesAtividade(pv, 'master', 'm', cDo('m')), { editar: false, excluir: false })
  && igual(at.permissoesAtividade(pa, 'prolu_admin', 'a', cDo('a')), { editar: false, excluir: false }))
confere('histórico: ninguém edita nem exclui', igual(at.permissoesAtividade(pm, 'master', 'm', { tipo: 'log', autor_id: 'm' }), { editar: false, excluir: false }))
confere('comentar = editar item (comum sim; vitrine e outro escritório não)', pc.editarItem && pg.editarItem && pm.editarItem && !pv.editarItem && !pa.editarItem)

// ── cartão Resumo: horas do projeto ──
const itR = (id, parent_id, nivel, est, real, status = 'a_fazer') => ({ id, parent_id, nivel, horas_estimadas: est, horas_realizadas: real, status })
{
  // etapa E1 (própria 1 h est.) > tarefa T1 (própria 2 h est., 1 h trab.) > subtarefas S1/S2; tarefa folha T2; etapa E2 vazia
  const itensR = [
    itR('E1', null, 1, 1, 0),
    itR('T1', 'E1', 2, 2, 1),
    itR('S1', 'T1', 3, 3, 2),
    itR('S2', 'T1', 3, 4, 0.5),
    itR('T2', 'E1', 2, 0.5, 0.5),
    itR('E2', null, 1, null, null),
  ]
  const r = p.resumoHorasProjeto(itensR)
  confere('resumo: totais = própria + itens dentro, sem contar duas vezes', r.estimadas === 10.5 && r.trabalhadas === 4, r)
  confere('resumo: restam e % usado', r.restam === 6.5 && r.acima === 0 && r.pct === 38 && r.pctBarra === 38 && r.diferenca === null, r)
  const estouro = p.resumoHorasProjeto([itR('E', null, 1, null, null), itR('T', 'E', 2, 4, 6)])
  confere('resumo: estouro → restam 0, acima 2 h, barra limitada a 100', estouro.restam === 0 && estouro.acima === 2 && estouro.pct === 150 && estouro.pctBarra === 100, estouro)
  const semEst = p.resumoHorasProjeto([itR('E', null, 1, null, null), itR('T', 'E', 2, null, 3)])
  confere('resumo: sem estimativa → só trabalhadas', !semEst.temEstimativa && semEst.trabalhadas === 3 && semEst.restam === null && semEst.pct === null && semEst.pctBarra === 0, semEst)
  confere('resumo: projeto vazio', igual(p.resumoHorasProjeto([]), { concluido: false, estimadas: 0, trabalhadas: 0, temEstimativa: false, restam: null, acima: 0, pct: null, pctBarra: 0, diferenca: null }))
  confere('resumo: exatamente no estimado → restam 0, sem estouro', (() => { const x = p.resumoHorasProjeto([itR('T', null, 2, 5, 5)]); return x.restam === 0 && x.acima === 0 && x.pct === 100 })())

  // concluído: "Diferença" nos três casos
  const dif = (est, real) => p.resumoHorasProjeto([itR('T', null, 2, est, real)], { concluido: true }).diferenca
  confere('diferença: abaixo do estimado (8 est., 5 trab. → 3 h abaixo)', igual(dif(8, 5), { tipo: 'abaixo', horas: 3 }), dif(8, 5))
  confere('diferença: no estimado', igual(dif(8, 8), { tipo: 'no', horas: 0 }), dif(8, 8))
  confere('diferença: acima do estimado (8 est., 10 trab. → 2 h acima)', igual(dif(8, 10), { tipo: 'acima', horas: 2 }), dif(8, 10))
  confere('diferença: sem estimativa não calcula; em andamento também não', dif(null, 5) === null && p.resumoHorasProjeto([itR('T', null, 2, 8, 5)]).diferenca === null)
  confere('diferença: decimais sem erro (8 − 5,3 = 2,7)', igual(dif(8, 5.3), { tipo: 'abaixo', horas: 2.7 }), dif(8, 5.3))
}

// ── estado do projeto ──
confere('concluído: só concluido e arquivado; ativo e pausado em andamento',
  p.projetoConcluido('concluido') && p.projetoConcluido('arquivado') && !p.projetoConcluido('ativo') && !p.projetoConcluido('pausado') && !p.projetoConcluido(undefined))

// ── cartão Resumo: margem (calcularMargem, % e R$) ──
{
  const cm = p.calcularMargem
  // calcularPrecificacao real, tirada do arquivo (o módulo importa o cliente do
  // Supabase, que não carrega no Node; a função em si é pura)
  const fonte = (await import('node:fs')).readFileSync(path.join(raiz, 'src/hooks/usePrecificacaoCalculo.js'), 'utf8')
  const trecho = fonte.match(/export function calcularPrecificacao[\s\S]*?\r?\n}\r?\n/)?.[0]
  confere('margem: achou calcularPrecificacao para comparar', !!trecho)
  const calcularPrecificacao = trecho ? new Function(`${trecho.replace('export ', '')}; return calcularPrecificacao`)() : null

  // Precificação: 100 h × R$ 100 = 10 000; margem 20% → 12 500; NF 10% → 13 888,89
  const finPrec = { valor_fechado: 13888.89, valor_hora_ref: 100, margem_pct: 20, nf_ativo: true, nf_pct: 10 }
  const noPlano = cm(finPrec, { estimadas: 100, trabalhadas: 0 })
  confere('margem: no estimado devolve a margem vendida (mesma conta da Precificação)', noPlano.estado === 'ok' && noPlano.pct === 20 && noPlano.comparacao === 'igual', noPlano)
  if (calcularPrecificacao) {
    const pr = calcularPrecificacao({ etapas: [{ tarefas: [{ horas_estimadas_soltas: 100, subtarefas: [] }] }], custos_extras: [], valor_hora: 100, margem_pct: 20, nf_pct: 10, nf_ativo: true })
    const volta = cm({ ...finPrec, valor_fechado: pr.valorFinal }, { estimadas: 100 })
    confere('margem: inversa exata de calcularPrecificacao (% e R$ = valorMargem)',
      volta.pct === 20 && Math.abs(volta.valor - pr.valorMargem) < 0.01 && Math.abs(volta.vendidaValor - pr.valorMargem) < 0.01, [pr, volta])
  }

  // exemplo do pedido: 5 h × R$ 50 em R$ 800 (sem NF) = R$ 550 e 68,75%
  const fin800 = { valor_fechado: 800, valor_hora_ref: 50, margem_pct: 60, nf_ativo: false }
  const final800 = cm(fin800, { estimadas: 8, trabalhadas: 5 }, { concluido: true })
  confere('margem final: 5 h × R$ 50 em R$ 800 = R$ 550 e 68,75%', final800.estado === 'ok' && final800.tipo === 'final' && final800.valor === 550 && final800.pct === 68.75 && final800.horasBase === 5, final800)
  const proj800 = cm(fin800, { estimadas: 8, trabalhadas: 5 })
  // em andamento a base é a maior (8 h): 800 − 400 = R$ 400, 50%
  confere('margem em andamento: mesma conta com base = maior (8 h) → R$ 400 e 50%', proj800.tipo === 'projecao' && proj800.valor === 400 && proj800.pct === 50 && proj800.horasBase === 8, proj800)
  confere('margem: vendida em R$ = receita líquida × margem_pct', final800.vendidaValor === 480 && proj800.vendidaValor === 480)

  // comparação com a vendida (no valor de 1 casa que a tela mostra)
  confere('comparação: acima / igual / abaixo da vendida',
    final800.comparacao === 'acima' && proj800.comparacao === 'abaixo' && cm({ ...fin800, margem_pct: 68.8 }, { trabalhadas: 5 }, { concluido: true }).comparacao === 'igual')
  confere('comparação: sem margem vendida não compara', cm({ ...fin800, margem_pct: null }, { trabalhadas: 5 }, { concluido: true }).comparacao === null)

  const comeco = cm(finPrec, { estimadas: 100, trabalhadas: 10 })
  confere('projeção: trabalhadas < estimadas → base = estimadas (não fica otimista)', comeco.pct === 20 && comeco.horasBase === 100, comeco)
  const estourou = cm(finPrec, { estimadas: 100, trabalhadas: 120 })
  // 1 − 12 000 ÷ (13 888,89 × 0,9) = 1 − 12 000 ÷ 12 500 = 4%
  confere('projeção: trabalhadas > estimadas → base = trabalhadas e alerta', Math.abs(estourou.pct - 4) < 0.01 && estourou.horasBase === 120 && estourou.abaixo, estourou)
  const finalCedo = cm(finPrec, { estimadas: 100, trabalhadas: 10 }, { concluido: true })
  confere('final: usa SÓ as trabalhadas (10 h), mesmo abaixo das estimadas', finalCedo.horasBase === 10 && finalCedo.pct === 92 && finalCedo.comparacao === 'acima', finalCedo)
  const semNf = cm({ valor_fechado: 10000, valor_hora_ref: 50, margem_pct: 30, nf_ativo: false, nf_pct: 15 }, { estimadas: 140, trabalhadas: 100 })
  confere('margem: NF desligada ignora nf_pct', semNf.pct === 30 && semNf.valor === 3000, semNf)
  const prejuizo = cm({ valor_fechado: 1000, valor_hora_ref: 100, margem_pct: 20 }, { estimadas: 5, trabalhadas: 30 })
  confere('margem: pode sair negativa (prejuízo)', prejuizo.pct === -200 && prejuizo.valor === -2000 && prejuizo.abaixo, prejuizo)
  const duas = cm({ valor_fechado: 3000, valor_hora_ref: 70, margem_pct: null }, { estimadas: 10 })
  confere('margem: pct com 2 casas', duas.pct === 76.67 && duas.valor === 2300, duas)

  // pré-requisitos e proteções
  confere('margem: sem valor-hora → pede o valor-hora (nos dois estados)',
    cm({ valor_fechado: 5000, valor_hora_ref: null }, { estimadas: 10 }).estado === 'faltaValorHora'
    && cm({ valor_fechado: 5000, valor_hora_ref: 0 }, { trabalhadas: 10 }, { concluido: true }).estado === 'faltaValorHora')
  confere('margem: valor fechado vazio ou zero → sem número (sem divisão por zero)', cm({ valor_fechado: null, valor_hora_ref: 100 }, { estimadas: 10 }).estado === 'faltaValor'
    && cm({ valor_fechado: 0, valor_hora_ref: 100 }, { estimadas: 10 }).estado === 'faltaValor' && cm(null, { estimadas: 10 }).estado === 'faltaValor')
  confere('margem: em andamento sem horas → não inventa 100%', cm({ valor_fechado: 5000, valor_hora_ref: 100 }, { estimadas: 0, trabalhadas: 0 }).estado === 'semHoras')
  confere('margem final: concluído sem horas trabalhadas → não mostra 100% (mesmo com estimadas)',
    cm({ valor_fechado: 5000, valor_hora_ref: 100 }, { estimadas: 40, trabalhadas: 0 }, { concluido: true }).estado === 'semHorasTrabalhadas')
  confere('margem final: falta de valor-hora vem antes de "sem horas"',
    cm({ valor_fechado: 5000, valor_hora_ref: null }, { trabalhadas: 0 }, { concluido: true }).estado === 'faltaValorHora')
  const nf100 = cm({ valor_fechado: 5000, valor_hora_ref: 100, nf_ativo: true, nf_pct: 100 }, { estimadas: 10 })
  confere('margem: NF 100% limitada a 99,99% (número finito)', nf100.estado === 'ok' && Number.isFinite(nf100.pct) && Number.isFinite(nf100.valor), nf100)
}

// ── avisos de situação (concluir / reabrir) ──
{
  const feitos = [itR('E1', null, 1, 1, 1, 'concluido'), itR('T1', 'E1', 2, 1, 1, 'concluido'), itR('E2', null, 1, 1, 1, 'concluido')]
  const comPendente = [...feitos.slice(0, 2), itR('E2', null, 1, 1, 1, 'concluido'), itR('T2', 'E2', 2, 1, 1, 'fazendo')]
  const av = (itens, situacao, podeEditar = true) => p.avisoSituacao({ itens, situacao, podeEditar })
  confere('aviso: tudo concluído com situação ativa ou pausada → concluir', av(feitos, 'ativo') === 'concluir' && av(feitos, 'pausado') === 'concluir')
  confere('aviso: item pendente com situação concluída → reabrir', av(comPendente, 'concluido') === 'reabrir')
  confere('aviso: nada quando já está coerente', av(feitos, 'concluido') === null && av(comPendente, 'ativo') === null)
  confere('aviso: etapas concluídas mas tarefa aberta dentro → não oferece concluir (evita concluir ↔ reabrir)', av(comPendente, 'ativo') === null)
  confere('aviso: projeto sem itens não oferece concluir', av([], 'ativo') === null)
  confere('aviso: arquivado nunca mostra aviso', av(feitos, 'arquivado') === null && av(comPendente, 'arquivado') === null)
  confere('aviso: sem permissão de editar o projeto, nenhum aviso', av(feitos, 'ativo', false) === null && av(comPendente, 'concluido', false) === null)

  // quem vê, por papel (perm.editarProjeto da matriz atual)
  const pode = (papel, arquivado = false, extra = {}) => p.permissoesProjeto({ papel, arquivado, ...extra }).editarProjeto
  const viaResumo = (papel, situacao, itens, extra = {}) => p.montarResumoProjeto({
    papel, itens, fin: null, situacao, podeEditarProjeto: pode(papel, situacao === 'arquivado', extra),
  }).aviso
  confere('aviso por papel: master e gestor veem; comum não',
    viaResumo('master', 'ativo', feitos) === 'concluir' && viaResumo('gestor', 'ativo', feitos) === 'concluir' && viaResumo('comum', 'ativo', feitos) === null
    && viaResumo('master', 'concluido', comPendente) === 'reabrir' && viaResumo('gestor', 'concluido', comPendente) === 'reabrir' && viaResumo('comum', 'concluido', comPendente) === null)
  confere('aviso por papel: vitrine (somente leitura) e prolu_admin em outro escritório não veem',
    viaResumo('master', 'ativo', feitos, { somenteLeitura: true }) === null && viaResumo('prolu_admin', 'ativo', feitos, { outroEscritorio: true }) === null)
}

// ── cartão Resumo: Financeiro só para master/prolu_admin no próprio escritório ──
{
  const fin = { valor_fechado: 10000, valor_hora_ref: 50, margem_pct: 20, nf_ativo: false }
  const itensF = [itR('T', null, 2, 10, 2)]
  const r = (papel, outroEscritorio = false, situacao = 'ativo') => p.montarResumoProjeto({ papel, outroEscritorio, itens: itensF, fin, situacao })
  confere('resumo: gestor e comum nunca recebem a seção Financeiro (mesmo com dados)',
    r('gestor').financeiro === null && r('comum').financeiro === null && r(undefined).financeiro === null && r('cliente').financeiro === null
    && r('gestor', false, 'concluido').financeiro === null)
  confere('resumo: prolu_admin em outro escritório não recebe Financeiro', r('prolu_admin', true).financeiro === null && r('master', true).financeiro === null)
  confere('resumo: master e prolu_admin (próprio escritório) recebem Financeiro com a margem',
    r('master').financeiro?.margem.estado === 'ok' && r('prolu_admin').financeiro?.margem.pct === 95)
  confere('resumo: concluído usa a margem final (só trabalhadas: 2 h × 50 em 10 000 = 99%)',
    r('master', false, 'concluido').financeiro.margem.tipo === 'final' && r('master', false, 'concluido').financeiro.margem.pct === 99
    && r('master', false, 'arquivado').financeiro.margem.tipo === 'final' && r('master', false, 'pausado').financeiro.margem.tipo === 'projecao')
  confere('resumo: Horas aparecem para todos os papéis', ['master', 'gestor', 'comum', 'prolu_admin'].every(pp => r(pp).horas.estimadas === 10 && r(pp).horas.trabalhadas === 2))
  confere('resumo: quem busca projeto_financeiro', p.podeVerFinanceiro({ papel: 'master' }) && p.podeVerFinanceiro({ papel: 'prolu_admin' })
    && !p.podeVerFinanceiro({ papel: 'prolu_admin', outroEscritorio: true }) && !p.podeVerFinanceiro({ papel: 'gestor' }) && !p.podeVerFinanceiro({ papel: 'comum' }) && !p.podeVerFinanceiro())
}

// ── prazos das etapas da precificação (src/utils/prazosEtapas.js) ──
{
  const pz = await import(pathToFileURL(path.join(raiz, 'src/utils/prazosEtapas.js')).href)

  // calendário próprio confere com o calendário do JavaScript em ~40 anos
  let calendarioOk = true
  for (let t = Date.UTC(1999, 0, 1); t <= Date.UTC(2040, 11, 31); t += 86400000 * 7) {
    const d = new Date(t)
    const iso = d.toISOString().slice(0, 10)
    if (pz.diaDaSemana(iso) !== d.getUTCDay() || pz.somarDias(iso, 1) !== new Date(t + 86400000).toISOString().slice(0, 10)
      || pz.somarDias(iso, -400) !== new Date(t - 400 * 86400000).toISOString().slice(0, 10)) { calendarioOk = false; break }
  }
  confere('prazos: calendário (dia da semana e soma de dias) bate com o do JavaScript de 1999 a 2040', calendarioOk)
  confere('prazos: data inválida é recusada', !pz.dataValida('2026-02-30') && !pz.dataValida('2026-13-01') && !pz.dataValida('') && pz.dataValida('2028-02-29'))

  // Páscoa e Sexta-feira Santa em anos diferentes (sem lista fixa)
  confere('Páscoa calculada: 2019, 2024, 2025, 2026, 2027, 2038',
    igual(['2019', '2024', '2025', '2026', '2027', '2038'].map(a => pz.pascoa(Number(a))), ['2019-04-21', '2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25']))
  confere('Sexta-feira Santa é feriado: 18/04/2025, 03/04/2026, 26/03/2027; a quinta antes não',
    pz.ehFeriado('2025-04-18') && pz.ehFeriado('2026-04-03') && pz.ehFeriado('2027-03-26') && !pz.ehFeriado('2026-04-02') && pz.ehDiaUtil('2026-04-02'))
  confere('feriados fixos (01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12)',
    ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].every(d => pz.ehFeriado(`2026-${d}`)))
  confere('Carnaval e Corpus Christi NÃO são feriado (pontos facultativos)',
    pz.ehDiaUtil('2026-02-16') && pz.ehDiaUtil('2026-02-17') && pz.ehDiaUtil('2026-06-04'))

  const E = (id, prazo_dias, prazo_tipo = 'uteis', prazo_apos_etapa_id = null) => ({ id, nome: `Etapa ${id}`, prazo_dias, prazo_tipo, prazo_apos_etapa_id })
  const datas = (etapas, inicio) => pz.calcularDatasEtapas(etapas, inicio).map(r => [r.id, r.inicio, r.prazo, r.motivo])

  // exemplo da regra: 7 dias úteis + 30 dias úteis após a Etapa 1
  confere('exemplo: início segunda 02/03/2026, 7 úteis → terça 10/03; 30 úteis após → 11/03 a 23/04 (Sexta Santa e Tiradentes no meio)',
    igual(datas([E('1', 7), E('2', 30, 'uteis', '1')], '2026-03-02'), [['1', '2026-03-02', '2026-03-10', null], ['2', '2026-03-11', '2026-04-23', null]]),
    datas([E('1', 7), E('2', 30, 'uteis', '1')], '2026-03-02'))
  // início em sábado/domingo
  confere('início no sábado: úteis começam na segunda; corridos começam no sábado',
    igual(datas([E('1', 5)], '2026-03-07'), [['1', '2026-03-09', '2026-03-13', null]])
    && igual(datas([E('1', 5, 'corridos')], '2026-03-07'), [['1', '2026-03-07', '2026-03-11', null]]))
  confere('início no domingo, 1 dia útil → segunda', igual(datas([E('1', 1)], '2026-03-08'), [['1', '2026-03-09', '2026-03-09', null]]))
  // feriado no meio
  confere('feriado no meio: 20/04/2026 (segunda) + 2 úteis pula Tiradentes → 22/04', igual(datas([E('1', 2)], '2026-04-20'), [['1', '2026-04-20', '2026-04-22', null]]))
  confere('início num feriado (dias úteis) vai para o próximo dia útil', igual(datas([E('1', 1)], '2026-04-21'), [['1', '2026-04-22', '2026-04-22', null]]))
  // virada de ano
  confere('virada de ano: 30/12/2026 + 3 úteis pula 01/01 e o fim de semana → 04/01/2027', igual(datas([E('1', 3)], '2026-12-30'), [['1', '2026-12-30', '2027-01-04', null]]))
  confere('virada de ano em dias corridos: 30/12/2026 + 5 → 03/01/2027', igual(datas([E('1', 5, 'corridos')], '2026-12-30'), [['1', '2026-12-30', '2027-01-03', null]]))
  // "após" em dias úteis quando o dia seguinte não é útil
  confere('após etapa que termina na sexta: a próxima (úteis) começa na segunda; (corridos) no sábado',
    igual(datas([E('1', 5), E('2', 2, 'uteis', '1'), E('3', 2, 'corridos', '1')], '2026-03-02'),
      [['1', '2026-03-02', '2026-03-06', null], ['2', '2026-03-09', '2026-03-10', null], ['3', '2026-03-07', '2026-03-08', null]]))
  // N = 1
  confere('N = 1: o prazo é o próprio dia de início', igual(datas([E('1', 1), E('2', 1, 'corridos', '1')], '2026-03-04'), [['1', '2026-03-04', '2026-03-04', null], ['2', '2026-03-05', '2026-03-05', null]]))
  // etapa sem prazo no meio da cadeia
  confere('etapa sem prazo no meio: ela e quem depende dela ficam sem datas; quem depende de outra segue',
    igual(datas([E('1', 7), E('2', null), E('3', 3, 'uteis', '2'), E('4', 2, 'uteis', '1')], '2026-03-02'),
      [['1', '2026-03-02', '2026-03-10', null], ['2', null, null, 'semDias'], ['3', null, null, 'refSemDatas'], ['4', '2026-03-11', '2026-03-12', null]]))
  // referência removida ou que passou para depois
  const lista = [E('1', 7), E('2', 3, 'uteis', 'apagada'), E('3', 2, 'uteis', '4'), E('4', 2)]
  confere('referência removida / que passou para depois: sem datas e com aviso (nunca usa o início do projeto em silêncio)',
    igual(datas(lista, '2026-03-02').map(r => r[3]), [null, 'refRemovida', 'refDepois', null])
    && pz.situacaoReferencia(lista, lista[1]) === 'removida' && pz.situacaoReferencia(lista, lista[2]) === 'depois'
    && !!pz.AVISO_REFERENCIA.removida && !!pz.AVISO_REFERENCIA.depois)
  confere('referência a si mesma é inválida', pz.situacaoReferencia([E('1', 2, 'uteis', '1')], E('1', 2, 'uteis', '1')) === 'depois')
  // sem data de início
  confere('sem data de início do projeto: nenhuma etapa recebe datas', datas([E('1', 7), E('2', 30, 'uteis', '1')], null).every(r => r[1] === null && r[2] === null && r[3] === 'semInicioProjeto')
    && datas([E('1', 7)], '2026-02-30')[0][3] === 'semInicioProjeto')
  confere('aviso da data de início só aparece se alguma etapa tem prazo', pz.temPrazoEmEtapas([E('1', null), E('2', 3)]) && !pz.temPrazoEmEtapas([E('1', null), E('2', '')]))
  // quantidade de dias
  confere('dias: inteiro de 1 a 1000; o resto vira "sem prazo"',
    pz.diasValidos(1) === 1 && pz.diasValidos('30') === 30 && pz.diasValidos(1000) === 1000
    && [0, -1, 1001, 1.5, '', null, 'abc'].every(v => pz.diasValidos(v) === null))
  // envio para o servidor: só etapas com as duas datas
  confere('RPC recebe só as etapas com datas', igual(pz.datasParaCriarProjeto(pz.calcularDatasEtapas([E('1', 2), E('2', null)], '2026-03-02')), [{ etapa_id: '1', inicio: '2026-03-02', prazo: '2026-03-03' }]))
  confere('texto curto da data', pz.fmtDiaMes('2026-03-09', 2026) === '09/03' && pz.fmtDiaMes('2027-01-04', 2026) === '04/01/27')
  confere('parâmetros da RPC: data de início e datas das etapas só quando têm valor (chamada sem datas = a da 064)',
    igual(p.paramsCriarDoCrm({ linhaId: 'l', escolha: 'x', nome: 'N', dataInicio: '2026-03-02', datasEtapas: [{ etapa_id: '1', inicio: '2026-03-02', prazo: '2026-03-03' }] }),
      { p_crm_linha_id: 'l', p_precificacao_id: 'x', p_sem_etapas: false, p_nome: 'N', p_data_inicio: '2026-03-02', p_datas_etapas: [{ etapa_id: '1', inicio: '2026-03-02', prazo: '2026-03-03' }] })
    && igual(p.paramsCriarDoCrm({ linhaId: 'l', escolha: 'sem', nome: '' }),
      { p_crm_linha_id: 'l', p_precificacao_id: null, p_sem_etapas: true, p_nome: null })
    && igual(p.paramsCriarDoCrm({ linhaId: 'l', escolha: 'sem', nome: '', dataInicio: '2026-03-02', datasEtapas: [{ etapa_id: '1' }] }),
      { p_crm_linha_id: 'l', p_precificacao_id: null, p_sem_etapas: true, p_nome: null, p_data_inicio: '2026-03-02' })
    && igual(p.paramsCriarDoCrm({ linhaId: 'l', escolha: 'x', nome: '', dataInicio: '', datasEtapas: [{ etapa_id: '1' }] }),
      { p_crm_linha_id: 'l', p_precificacao_id: 'x', p_sem_etapas: false, p_nome: null }))
}

// ── valor da proposta × valor de fechamento (src/utils/fechamento.js) ──
{
  const fe = await import(pathToFileURL(path.join(raiz, 'src/utils/fechamento.js')).href)
  confere('fechamento: vazio ≠ 0', fe.numeroOuNulo(0) === 0 && fe.numeroOuNulo('0') === 0 && fe.numeroOuNulo('') === null && fe.numeroOuNulo(null) === null && fe.numeroOuNulo(undefined) === null && fe.numeroOuNulo('abc') === null)
  confere('fechamento: lê valor digitado (1234.5, 1.234,50, R$ 12.500, 0)',
    fe.lerValorDigitado('1234.5') === 1234.5 && fe.lerValorDigitado('1.234,50') === 1234.5 && fe.lerValorDigitado('R$ 12.500') === 12500
    && fe.lerValorDigitado('0') === 0 && fe.lerValorDigitado('0,00') === 0 && fe.lerValorDigitado(980) === 980)
  confere('fechamento: valor digitado inválido ou negativo = vazio', [null, '', '  ', '-10', 'abc', '1,2,3', -5].every(v => fe.lerValorDigitado(v) === null))
  confere('fechamento: valor = só o de fechamento (071); vazio = null, sem reserva na proposta; 0 é 0',
    fe.valorEfetivoFechamento(900) === 900 && fe.valorEfetivoFechamento(0) === 0 && fe.valorEfetivoFechamento(null) === null
    && fe.valorEfetivoFechamento('') === null && fe.valorEfetivoFechamento('700') === 700)
  const dm = fe.descontoMedio([
    { valorProposta: 1000, valorFechamento: 900 }, { valorProposta: 500, valorFechamento: 0 },
    { valorProposta: 700, valorFechamento: null }, { valorProposta: null, valorFechamento: 300 }, { valorProposta: 400, valorFechamento: 350 },
  ])
  confere('desconto médio: só negócios com os dois valores (0 conta)', dm.qtd === 3 && Math.abs(dm.medio - 650 / 3) < 1e-9 && Math.abs(dm.pct - 650 / 1900 * 100) < 1e-9, dm)
  confere('desconto médio: sem dados → nulo', fe.descontoMedio([{ valorProposta: 100, valorFechamento: null }]).medio === null && fe.descontoMedio([]).qtd === 0)
  confere('popup só ao ENTRAR em Fechado', fe.pedeFechamento('Aguardando', 'Fechado') && !fe.pedeFechamento('Fechado', 'Fechado') && !fe.pedeFechamento('Fechado', 'Perdido') && fe.pedeFechamento(undefined, 'Fechado'))
  const ids = { status: 's', dataFechamento: 'd', valorFechamento: 'v' }
  confere('sair de Fechado limpa data e valor de fechamento', igual(fe.efeitoTrocaStatus({ s: 'Fechado', d: '2026-01-02', v: 900 }, ids, 'Perdido', '2026-12-14'), { d: null, v: null }))
  confere('entrar em Fechado sem popup: data de hoje se vazia; outras trocas não mexem',
    igual(fe.efeitoTrocaStatus({ s: 'Aguardando' }, ids, 'Fechado', '2026-12-14'), { d: '2026-12-14' })
    && igual(fe.efeitoTrocaStatus({ s: 'Aguardando' }, ids, 'Perdido', '2026-12-14'), {}))
  confere('confirmar popup: grava status, valor (0 aceito) e data; sem valor ou data não grava',
    igual(fe.camposDoFechamento(ids, 's', { valor: '1.234,50', data: '2026-12-14' }), { s: 'Fechado', v: 1234.5, d: '2026-12-14' })
    && igual(fe.camposDoFechamento(ids, 's', { valor: '0', data: '2026-12-14' }), { s: 'Fechado', v: 0, d: '2026-12-14' })
    && fe.camposDoFechamento(ids, 's', { valor: '', data: '2026-12-14' }) === null && fe.camposDoFechamento(ids, 's', { valor: '10', data: '' }) === null)
  const linhas = [
    { id: 'a', s: 'Aguardando', p: 1000, c: 'Ana' }, { id: 'b', s: 'Aguardando', p: '', c: 'Bia' },
    { id: 'c', s: 'Fechado', p: null, c: 'Caio' }, { id: 'd', s: 'Aguardando', p: 0, c: '' }, { id: 'e', s: 'Perdido', c: 'Edu' },
  ]
  const sep = fe.separarFechamentoEmMassa(linhas, ['a', 'b', 'c', 'd', 'e', 'x'], { status: 's', proposta: 'p', cliente: 'c' })
  confere('massa → Fechado: com proposta (0 inclusive) e já fechados passam; sem proposta são listados',
    igual(sep.aplicar, ['a', 'c', 'd']) && igual(sep.pulados, [{ id: 'b', nome: 'Bia' }, { id: 'e', nome: 'Edu' }]), sep)
  confere('lista curta de nomes', fe.listarNomes(['A']) === 'A' && fe.listarNomes(['A', 'B']) === 'A e B' && fe.listarNomes(['A', 'B', 'C', 'D', 'E']) === 'A, B, C e mais 2')
}

console.log(falhas ?`\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
