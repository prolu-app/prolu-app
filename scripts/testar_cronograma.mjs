// Testes do Cronograma da carteira (/projetos/cronograma), sem navegador e
// sem dependência nova:
//
//   node scripts/testar_cronograma.mjs
//
// Confere: calendário sem Date, posição do ponto por data e por zoom, eixo,
// agrupamento de pontos próximos (e o reagrupamento ao mudar zoom ou largura),
// atraso na virada do dia em America/Sao_Paulo, lista "Sem prazo" seguindo o
// botão de tarefas, filtro de situação, arquivado só para o master, as mesmas
// regras de "atrasado" e "sem prazo" de "Todas as tarefas", e ausência de R$
// e de leitura de projeto_financeiro. Lê ProjetosCronograma.jsx/.css,
// useItensEscritorio.js, App.jsx e AppLayout.jsx.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const importar = (arq) => import(pathToFileURL(path.join(raiz, arq)).href)
const c = await importar('src/utils/cronograma.js')
const p = await importar('src/utils/projetos.js')
const pl = await importar('src/utils/planos.js')

let falhas = 0
let total = 0
function confere(nome, ok, detalhe) {
  total++
  if (ok) return
  falhas++
  console.log(`FALHOU  ${nome}${detalhe !== undefined ? `\n        ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`)
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const semComentarios = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')

// ── calendário sem Date ──
{
  let ida = true
  let semana = true
  let contra = true
  // de 1999 a 2031, dia a dia: ida e volta, dia da semana e a conta de diasAte
  for (let n = c.diaDoIso('1999-01-01'); n <= c.diaDoIso('2031-12-31'); n++) {
    const iso = c.isoDoDia(n)
    if (c.diaDoIso(iso) !== n) ida = false
    const [a, m, d] = iso.split('-').map(Number)
    const oraculo = new Date(Date.UTC(a, m - 1, d))
    if (oraculo.toISOString().slice(0, 10) !== iso) contra = false
    if (((oraculo.getUTCDay() + 6) % 7) !== c.diaDaSemana(iso)) semana = false
  }
  confere('calendário: AAAA-MM-DD ↔ número de dias, ida e volta (1999–2031)', ida)
  confere('calendário: confere com o calendário civil (anos bissextos incluídos)', contra)
  confere('calendário: dia da semana (0 = segunda)', semana && c.diaDaSemana('2026-12-14') === 0 && c.diaDaSemana('2026-12-20') === 6)
  confere('calendário: 29/02 de ano bissexto e virada de ano', c.somarDias('2028-02-28', 1) === '2028-02-29' && c.somarDias('2027-02-28', 1) === '2027-03-01' && c.somarDias('2026-12-31', 1) === '2027-01-01')
  confere('calendário: mesma conta de dias de diasAte (utils/projetos.js)',
    p.diasAte('2027-03-01', '2026-12-15') === c.diaDoIso('2027-03-01') - c.diaDoIso('2026-12-15'))
  const fonte = semComentarios('src/utils/cronograma.js')
  confere('calendário: utils/cronograma.js não cria objetos Date', !/new Date|Date\.(UTC|now|parse)/.test(fonte))
}

// ── posição do ponto por data e por zoom ──
{
  const ini = '2026-12-01'
  const m = c.ZOOMS.meses.pxDia
  const s = c.ZOOMS.semanas.pxDia
  confere('posição: o ponto fica no meio do dia do prazo', c.posicaoX('2026-12-01', ini, m) === m / 2 && c.posicaoX('2026-12-02', ini, m) === m * 1.5)
  confere('posição: cada dia anda pxDia (meses)', c.posicaoX('2026-12-31', ini, m) - c.posicaoX('2026-12-01', ini, m) === 30 * m)
  confere('posição: semanas é mais largo que meses, na proporção do zoom',
    c.posicaoX('2026-12-31', ini, s) / c.posicaoX('2026-12-31', ini, m) === s / m && s > m)
  confere('posição: atravessa a virada do ano', c.posicaoX('2027-01-01', ini, m) === 31.5 * m)
  confere('px por dia: o mínimo do zoom quando o período não cabe', c.pxDiaPara('meses', 600, 400) === m && c.pxDiaPara('semanas', 600, 400) === s)
  confere('px por dia: estica para ocupar a largura visível', c.pxDiaPara('meses', 1000, 100) === 10)
  confere('px por dia: sem largura medida, usa o do zoom', c.pxDiaPara('meses', 0, 100) === m)
  confere('zoom: padrão Meses; opções Meses e Semanas', c.ZOOM_PADRAO === 'meses' && igual(Object.values(c.ZOOMS).map(z => z.rotulo), ['Meses', 'Semanas']))
}

// ── eixo ──
{
  const hoje = '2026-12-15'
  const im = c.intervaloEixo(['2027-02-10', '2027-01-20'], 'meses', hoje)
  confere('eixo (meses): do 1º dia do mês anterior ao primeiro dado até o fim do mês seguinte ao último', igual(im, { inicio: '2026-11-01', fim: '2027-03-31' }), im)
  const is = c.intervaloEixo(['2026-12-23'], 'semanas', hoje)
  confere('eixo (semanas): começa numa segunda, com uma semana de folga', is.inicio === '2026-12-07' && c.diaDaSemana(is.inicio) === 0 && c.diaDaSemana(is.fim) === 6 && is.fim === '2027-01-03', is)
  const so = c.intervaloEixo([], 'meses', hoje)
  confere('eixo: sem nenhuma data, mostra em volta de hoje', so.inicio <= hoje && so.fim >= hoje)
  confere('eixo: datas vazias são ignoradas', igual(c.intervaloEixo([null, undefined, '', '2027-01-05'], 'meses', hoje), c.intervaloEixo(['2027-01-05'], 'meses', hoje)))
  const px = 4
  const marcas = c.marcasEixo(im.inicio, im.fim, 'meses', px)
  confere('eixo (meses): um rótulo por mês, com o ano no primeiro e em janeiro',
    igual(marcas.map(x => x.rotulo), ['nov 2026', 'dez', 'jan 2027', 'fev', 'mar']), marcas.map(x => x.rotulo))
  confere('eixo (meses): as marcas cobrem o eixo inteiro, sem buraco',
    marcas.every((x, i) => i === 0 ? x.x === 0 : x.x === marcas[i - 1].x + marcas[i - 1].largura)
    && marcas.reduce((s, x) => s + x.largura, 0) === c.totalDias(im.inicio, im.fim) * px)
  const sem = c.marcasEixo(is.inicio, is.fim, 'semanas', 16)
  confere('eixo (semanas): uma marca por segunda-feira, 7 dias cada', sem.length === 4 && sem.every(x => c.diaDaSemana(x.iso) === 0 && x.largura === 7 * 16) && sem[0].rotulo === '7 dez', sem.map(x => x.rotulo))
}

// ── agrupamento de pontos próximos ──
{
  const ini = '2026-12-01'
  const hoje = '2026-12-15'
  const I = (id, prazo, extra = {}) => ({ id, projeto_id: 'pa', nivel: 1, parent_id: null, nome: id, status: 'a_fazer', prazo, responsavel_id: null, ...extra })
  // a 4 px/dia: 6 dias = 24 px (junta), 7 dias = 28 px (não junta)
  const g1 = c.agruparPontos([I('a', '2026-12-10'), I('b', '2026-12-16')], { inicio: ini, pxDia: 4, hoje })
  confere('agrupa: a menos de 28 px vira um ponto só', g1.length === 1 && g1[0].itens.length === 2, g1.map(g => g.itens.length))
  const g2 = c.agruparPontos([I('a', '2026-12-10'), I('b', '2026-12-17')], { inicio: ini, pxDia: 4, hoje })
  confere('agrupa: a 28 px ou mais ficam separados', g2.length === 2)
  confere('agrupa: o ponto agrupado fica no meio dos dois', g1[0].x === (c.posicaoX('2026-12-10', ini, 4) + c.posicaoX('2026-12-16', ini, 4)) / 2)
  const g3 = c.agruparPontos([I('a', '2026-12-10'), I('b', '2026-12-16')], { inicio: ini, pxDia: 16, hoje })
  confere('agrupa: recalcula com o zoom (Semanas separa o que Meses juntou)', g3.length === 2)
  const largo = c.pxDiaPara('meses', 2000, 100)
  const g4 = c.agruparPontos([I('a', '2026-12-10'), I('b', '2026-12-16')], { inicio: ini, pxDia: largo, hoje })
  confere('agrupa: recalcula com a largura (tela larga estica e separa)', largo === 20 && g4.length === 2)
  const g5 = c.agruparPontos([I('a', '2026-12-10'), I('b', '2026-12-10'), I('c', '2026-12-10')], { inicio: ini, pxDia: 16, hoje })
  confere('agrupa: mesmo dia sempre junta, em qualquer zoom', g5.length === 1 && g5[0].itens.length === 3 && g5[0].de === g5[0].ate)
  // corrente: o grupo não cresce sem limite (mede do primeiro ponto do grupo)
  const corrente = ['2026-12-02', '2026-12-07', '2026-12-12', '2026-12-17', '2026-12-22'].map((d, i) => I(`k${i}`, d))
  const g6 = c.agruparPontos(corrente, { inicio: ini, pxDia: 4, hoje })
  confere('agrupa: um grupo nunca passa de 28 px de largura', g6.every(g => c.posicaoX(g.ate, ini, 4) - c.posicaoX(g.de, ini, 4) < 28) && g6.length === 3, g6.map(g => g.itens.map(i => i.id)))
  const mist = [I('a', '2026-12-10'), I('b', '2026-12-10', { status: 'fazendo' }), I('c', '2026-12-11', { status: 'concluido' }), I('d', '2026-12-11', { status: 'fazendo' })]
  const g7 = c.agruparPontos(mist, { inicio: ini, pxDia: 4, hoje })[0]
  confere('agrupa: conta por status (fatias)', igual(g7.porStatus, { a_fazer: 1, fazendo: 2, concluido: 1 }), g7.porStatus)
  confere('agrupa: fatias na ordem a fazer → fazendo → feito, proporcionais',
    c.fatiasStatus(g7.porStatus) === `conic-gradient(${c.CORES_STATUS.a_fazer} 0.00deg 90.00deg, ${c.CORES_STATUS.fazendo} 90.00deg 270.00deg, ${c.CORES_STATUS.concluido} 270.00deg 360.00deg)`)
  confere('agrupa: itens do grupo em ordem de prazo; chave estável', igual(g7.itens.map(i => i.id), ['a', 'b', 'c', 'd']) && g7.chave === 'a|b|c|d')
  confere('agrupa: item sem prazo não vira ponto', c.agruparPontos([I('x', null)], { inicio: ini, pxDia: 4, hoje }).length === 0)
  confere('rótulo do grupo: quantos, período e atrasados',
    c.rotuloGrupo({ itens: [1, 2, 3], de: '2026-12-10', ate: '2026-12-12', atrasados: 1 }) === '3 itens com prazo de 10/12/2026 a 12/12/2026, 1 em atraso'
    && c.rotuloGrupo({ itens: [1, 2], de: '2026-12-10', ate: '2026-12-10', atrasados: 0 }) === '2 itens com prazo em 10/12/2026')
  confere('distância de agrupamento: 28 px; linha: 56 px', c.DISTANCIA_AGRUPAR === 28 && c.ALTURA_LINHA === 56)
}

// ── atraso na virada do dia em America/Sao_Paulo ──
{
  const item = { id: 'e', nivel: 1, nome: 'Estudo', status: 'a_fazer', prazo: '2026-12-15' }
  const antes = p.hojeSP(new Date('2026-12-16T02:59:59Z')) // 23:59:59 de 15/12 em São Paulo
  const depois = p.hojeSP(new Date('2026-12-16T03:00:00Z')) // 00:00 de 16/12 em São Paulo
  confere('virada do dia: o "hoje" segue São Paulo, não UTC', antes === '2026-12-15' && depois === '2026-12-16', [antes, depois])
  confere('virada do dia: no dia do prazo ainda não está em atraso', !p.itemAtrasado(item, antes) && !/em atraso/.test(c.rotuloPonto(item, antes)))
  confere('virada do dia: à meia-noite em São Paulo passa a estar em atraso', p.itemAtrasado(item, depois) && /, em atraso$/.test(c.rotuloPonto(item, depois)))
  const g = c.agruparPontos([item, { ...item, id: 'f', status: 'concluido' }], { inicio: '2026-12-01', pxDia: 4, hoje: depois })[0]
  confere('virada do dia: concluído nunca conta como atraso no grupo', g.atrasados === 1)
  confere('rótulo do ponto: "Etapa X, prazo, status, em atraso"', c.rotuloPonto(item, depois) === 'Etapa Estudo, prazo 15/12/2026, A fazer, em atraso')
  confere('rótulo do ponto: tarefa e status fazendo', c.rotuloPonto({ ...item, nivel: 2, status: 'fazendo', prazo: '2026-12-20' }, depois) === 'Tarefa Estudo, prazo 20/12/2026, Fazendo')
}

// ── escopo, situação, sem prazo e as mesmas regras de "Todas as tarefas" ──
{
  const hoje = '2026-12-15'
  const projetos = [
    { id: 'pa', nome: 'Casa A', situacao: 'ativo', data_inicio: '2026-11-01', prazo_final: '2027-03-31' },
    { id: 'pb', nome: 'Loja B', situacao: 'ativo', data_inicio: null, prazo_final: null },
    { id: 'pv', nome: 'Vazio', situacao: 'ativo', data_inicio: null, prazo_final: null },
    { id: 'pp', nome: 'Pausado', situacao: 'pausado', data_inicio: null, prazo_final: null },
    { id: 'pc', nome: 'Concluído', situacao: 'concluido', data_inicio: null, prazo_final: null },
    { id: 'px', nome: 'Arquivado', situacao: 'arquivado', data_inicio: null, prazo_final: null },
  ]
  const porId = new Map(projetos.map(x => [x.id, x]))
  const I = (id, projeto_id, nivel, extra = {}) => ({ id, projeto_id, nivel, parent_id: null, nome: id, status: 'a_fazer', prazo: null, responsavel_id: null, ...extra })
  const itens = [
    I('E1', 'pa', 1, { prazo: '2026-12-10' }),                          // etapa atrasada
    I('E2', 'pa', 1),                                                   // etapa sem prazo
    I('T1', 'pa', 2, { parent_id: 'E1', prazo: '2026-12-20', responsavel_id: 'u1' }),
    I('T2', 'pa', 2, { parent_id: 'E1', responsavel_id: 'u1' }),        // tarefa sem prazo
    I('S1', 'pa', 3, { parent_id: 'T1', prazo: '2026-12-01' }),         // subtarefa: nunca entra
    I('S2', 'pa', 3, { parent_id: 'T1' }),                              // subtarefa sem prazo: nunca entra
    I('E3', 'pb', 1, { prazo: '2027-01-05', status: 'concluido' }),
    I('E4', 'pb', 1, { status: 'concluido' }),                          // concluída sem prazo: não é "sem prazo"
    I('T3', 'pb', 2, { prazo: '2026-12-01', status: 'concluido' }),     // concluída com prazo passado: não é atraso
    I('EP', 'pp', 1, { prazo: '2026-12-11' }),
    I('EC', 'pc', 1, { prazo: '2026-12-12' }),
    I('EX', 'px', 1, { prazo: '2026-12-13' }),
  ]
  const ids = (l) => l.map(i => i.id).sort().join(',')
  const esc = (o) => ids(c.itensDoCronograma(itens, porId, o))

  confere('escopo: "Mostrar tarefas" ligado por padrão (etapas e tarefas de projetos ATIVOS, todos os status)', c.MOSTRAR_TAREFAS_PADRAO === true && esc({}) === 'E1,E2,E3,E4,T1,T2,T3')
  confere('escopo: com "Mostrar tarefas" desligado, só as etapas', esc({ mostrarTarefas: false }) === 'E1,E2,E3,E4')
  confere('escopo: subtarefa nunca entra, ligado ou desligado', !/S1|S2/.test(esc({})) && !/S1|S2/.test(esc({ mostrarTarefas: false })))
  confere('escopo: responsável filtra (mesma regra das listas)', esc({ pessoa: 'u1' }) === 'T1,T2' && esc({ mostrarTarefas: false, pessoa: p.PESSOA_SEM }) === 'E1,E2,E3,E4' && esc({ pessoa: p.PESSOA_SEM }) === 'E1,E2,E3,E4,T3')

  // situação
  confere('situação: padrão Ativos', c.SITUACAO_PADRAO_CRONOGRAMA === 'ativo' && p.SITUACAO_PADRAO_LISTA === 'ativo')
  confere('situação: Pausados e Concluídos', esc({ situacao: 'pausado' }) === 'EP' && esc({ situacao: 'concluido' }) === 'EC')
  confere('situação: Todos = tudo menos arquivado', esc({ situacao: 'abertos', mostrarTarefas: false }) === 'E1,E2,E3,E4,EC,EP')
  confere('arquivado: só o master vê (filtro Arquivados)', esc({ situacao: 'arquivado', verArquivados: true }) === 'EX' && esc({ situacao: 'arquivado', verArquivados: false }) === '')
  confere('arquivado: nem em "Todos" aparece para quem não é master', !esc({ situacao: 'abertos', verArquivados: false }).includes('EX'))
  confere('arquivado: a opção "Arquivados" só existe para o master (permissões)',
    p.opcoesSituacaoLista(p.permissoesProjeto({ papel: 'master' }).verArquivados).some(o => o.value === 'arquivado')
    && p.opcoesSituacaoLista(p.permissoesProjeto({ papel: 'prolu_admin' }).verArquivados).some(o => o.value === 'arquivado')
    && !p.opcoesSituacaoLista(p.permissoesProjeto({ papel: 'gestor' }).verArquivados).some(o => o.value === 'arquivado')
    && !p.opcoesSituacaoLista(p.permissoesProjeto({ papel: 'comum' }).verArquivados).some(o => o.value === 'arquivado'))
  const linhasProj = (o) => c.projetosDoCronograma(projetos, o).map(x => x.id).sort().join(',')
  confere('projetos: situação e arquivado também valem para as linhas',
    linhasProj({}) === 'pa,pb,pv' && linhasProj({ situacao: 'arquivado', verArquivados: true }) === 'px'
    && linhasProj({ situacao: 'arquivado' }) === '' && linhasProj({ situacao: 'abertos' }) === 'pa,pb,pc,pp,pv')
  confere('projetos: busca pelo nome, sem acento e sem caixa', linhasProj({ busca: 'concluido', situacao: 'abertos' }) === 'pc' && linhasProj({ busca: 'CASA' }) === 'pa')

  // linhas
  const linhas = c.linhasCronograma(c.projetosDoCronograma(projetos, {}), c.itensDoCronograma(itens, porId, { mostrarTarefas: false }), { hoje })
  const la = linhas.find(l => l.projeto.id === 'pa')
  const lb = linhas.find(l => l.projeto.id === 'pb')
  const lv = linhas.find(l => l.projeto.id === 'pv')
  confere('linha: projeto sem nenhum prazo aparece, vazio (dica "Nenhum prazo preenchido")', !!lv && lv.pontos.length === 0 && lv.barra === null)
  confere('linha: pontos são os itens com prazo, por data', igual(la.pontos.map(i => i.id), ['E1']) && igual(lb.pontos.map(i => i.id), ['E3']))
  confere('linha cinza: do início ao fim do projeto, quando preenchidos', igual(la.barra, { de: '2026-11-01', ate: '2027-03-31', origem: 'projeto' }))
  const lbT = c.linhasCronograma([porId.get('pb')], c.itensDoCronograma(itens, porId, {}), { hoje })[0]
  const laT = c.linhasCronograma([porId.get('pa')], c.itensDoCronograma(itens, porId, {}), { hoje })[0]
  confere('linha (padrão, com tarefas): pontos de etapas e tarefas, por data', igual(laT.pontos.map(i => i.id), ['E1', 'T1']))
  confere('linha cinza: sem as datas do projeto, do primeiro ao último prazo mostrado', igual(lbT.barra, { de: '2026-12-01', ate: '2027-01-05', origem: 'itens' }) && igual(lb.barra, { de: '2027-01-05', ate: '2027-01-05', origem: 'itens' }))
  confere('linha cinza: só uma das datas do projeto preenchida usa os prazos',
    igual(c.barraDoProjeto({ data_inicio: '2026-01-01', prazo_final: null }, [{ prazo: '2026-02-01' }]), { de: '2026-02-01', ate: '2026-02-01', origem: 'itens' }))
  confere('linhas: ordem pelo início, sem datas no fim', igual(linhas.map(l => l.projeto.id), ['pa', 'pb', 'pv']))
  const soU1 = c.linhasCronograma(c.projetosDoCronograma(projetos, {}), c.itensDoCronograma(itens, porId, { mostrarTarefas: true, pessoa: 'u1' }), { hoje, soComItens: true })
  confere('linhas: com filtro de responsável, só os projetos com itens dessa pessoa', igual(soU1.map(l => l.projeto.id), ['pa']))

  // sem prazo segue o botão de tarefas
  const semPrazoPadrao = ids(c.linhasCronograma(c.projetosDoCronograma(projetos, {}), c.itensDoCronograma(itens, porId, {}), { hoje }).flatMap(l => l.semPrazo))
  confere('sem prazo: no padrão (tarefas ligadas) inclui as tarefas sem prazo', semPrazoPadrao === 'E2,T2')
  const semPrazo = (mostrarTarefas) => ids(c.linhasCronograma(c.projetosDoCronograma(projetos, {}), c.itensDoCronograma(itens, porId, { mostrarTarefas }), { hoje }).flatMap(l => l.semPrazo))
  confere('sem prazo: só etapas com o botão desligado', semPrazo(false) === 'E2')
  confere('sem prazo: etapas e tarefas com o botão ligado; subtarefa nunca', semPrazo(true) === 'E2,T2')
  confere('sem prazo: concluído sem prazo não entra (como em "Por prazo final")', !semPrazo(true).includes('E4') && !c.itemSemPrazo({ status: 'concluido', prazo: null }, hoje))

  // mesmas regras de "Todas as tarefas" (aba "Por prazo final")
  const ativos = new Map(projetos.filter(x => x.situacao === 'ativo').map(x => [x.id, x]))
  const alinh = p.montarAlinhamento(itens, ativos, {}, hoje)
  const grupo = (chave) => ids((alinh.find(g => g.chave === chave)?.itens || []).filter(i => i.nivel <= 2))
  confere('mesma regra: "Sem prazo" igual ao da aba "Por prazo final" (etapas e tarefas)', semPrazo(true) === grupo('semPrazo'), [semPrazo(true), grupo('semPrazo')])
  const atrasadosCr = ids(c.itensDoCronograma(itens, porId, { mostrarTarefas: true }).filter(i => p.itemAtrasado(i, hoje)))
  confere('mesma regra: "Em atraso" igual ao grupo "Atrasados" da aba "Por prazo final"', atrasadosCr === grupo('atrasados') && atrasadosCr === 'E1', [atrasadosCr, grupo('atrasados')])
  confere('mesma regra: o filtro de itens é o das listas (filtrarItensLista)', /filtrarItensLista\(/.test(semComentarios('src/utils/cronograma.js')) && /janelaVencimento\(/.test(semComentarios('src/utils/cronograma.js')))
  confere('listas sem mudança: filtrarItensLista sem projetoPassa continua só com ativos',
    ids(p.filtrarItensLista(itens, porId, { incluirEtapas: true, mostrarConcluidos: true })) === 'E1,E2,E3,E4,S1,S2,T1,T2,T3')

  // textos do cartão
  const porIdItens = new Map(itens.map(i => [i.id, i]))
  confere('cartão: "Dentro de" a etapa pai; etapa é "Etapa do projeto"', c.dentroDe(porIdItens.get('T1'), porIdItens) === 'E1' && c.dentroDe(porIdItens.get('E1'), porIdItens) === 'Etapa do projeto')
  confere('cartão: responsável, sem responsável e pessoa removida',
    c.nomeResponsavel({ responsavel_id: 'u1' }, new Map([['u1', 'Ana']])) === 'Ana' && c.nomeResponsavel({}, new Map()) === 'Sem responsável'
    && c.nomeResponsavel({ responsavel_id: 'u9' }, new Map()) === 'Pessoa removida da equipe')
  confere('cartão: tipo ETAPA / TAREFA', c.tipoDoItem({ nivel: 1 }) === 'Etapa' && c.tipoDoItem({ nivel: 2 }) === 'Tarefa')
}

// ── agrupamento com tarefas ligadas (padrão): muitos pontos na mesma linha ──
{
  const hoje = '2026-12-15'
  const proj = new Map([['pa', { id: 'pa', nome: 'Casa A', situacao: 'ativo' }]])
  const itens = []
  // 6 etapas e 4 tarefas por etapa, prazos espalhados em 90 dias, muitos colados
  for (let e = 0; e < 6; e++) {
    itens.push({ id: `E${e}`, projeto_id: 'pa', nivel: 1, parent_id: null, nome: `E${e}`, status: ['a_fazer', 'fazendo', 'concluido'][e % 3], prazo: c.somarDias('2026-12-01', e * 15), responsavel_id: null })
    for (let t = 0; t < 4; t++) itens.push({ id: `T${e}${t}`, projeto_id: 'pa', nivel: 2, parent_id: `E${e}`, nome: `T${e}${t}`, status: ['a_fazer', 'fazendo', 'concluido'][t % 3], prazo: c.somarDias('2026-12-01', e * 15 + t * 2), responsavel_id: null })
    itens.push({ id: `S${e}`, projeto_id: 'pa', nivel: 3, parent_id: `T${e}0`, nome: `S${e}`, status: 'a_fazer', prazo: c.somarDias('2026-12-01', e * 15 + 1), responsavel_id: null })
  }
  const comTarefas = c.linhasCronograma([proj.get('pa')], c.itensDoCronograma(itens, proj, {}), { hoje })[0].pontos
  const soEtapas = c.linhasCronograma([proj.get('pa')], c.itensDoCronograma(itens, proj, { mostrarTarefas: false }), { hoje })[0].pontos
  confere('muitos pontos: com tarefas há mais pontos que só com etapas (30 × 6), sem subtarefa', comTarefas.length === 30 && soEtapas.length === 6 && !comTarefas.some(i => i.nivel === 3))
  for (const [zoom, pxDia] of [['meses', c.ZOOMS.meses.pxDia], ['semanas', c.ZOOMS.semanas.pxDia], ['meses largo', 12]]) {
    const ini = '2026-11-01'
    const grupos = c.agruparPontos(comTarefas, { inicio: ini, pxDia, hoje })
    const todos = grupos.flatMap(g => g.itens.map(i => i.id)).sort()
    confere(`muitos pontos (${zoom}): cada item em exatamente um ponto`, igual(todos, comTarefas.map(i => i.id).sort()))
    confere(`muitos pontos (${zoom}): nenhum grupo passa de 28 px`, grupos.every(g => c.posicaoX(g.ate, ini, pxDia) - c.posicaoX(g.de, ini, pxDia) < 28))
    confere(`muitos pontos (${zoom}): grupos em ordem e o próximo começa a 28 px ou mais do início do anterior`,
      grupos.every((g, i) => i === 0 || (c.posicaoX(g.de, ini, pxDia) - c.posicaoX(grupos[i - 1].de, ini, pxDia) >= 28 && g.x > grupos[i - 1].x)))
    confere(`muitos pontos (${zoom}): contagem por status soma o total do grupo`, grupos.every(g => g.porStatus.a_fazer + g.porStatus.fazendo + g.porStatus.concluido === g.itens.length))
  }
  const gm = c.agruparPontos(comTarefas, { inicio: '2026-11-01', pxDia: c.ZOOMS.meses.pxDia, hoje })
  const gs = c.agruparPontos(comTarefas, { inicio: '2026-11-01', pxDia: c.ZOOMS.semanas.pxDia, hoje })
  confere('muitos pontos: Meses junta mais que Semanas', gm.length < gs.length && gm.some(g => g.itens.length > 1), [gm.length, gs.length])
}

// ── cores ──
{
  confere('cores: a fazer #C5CA8D, fazendo #6BD9E8, feito #C9E81F',
    igual(c.CORES_STATUS, { a_fazer: '#C5CA8D', fazendo: '#6BD9E8', concluido: '#C9E81F' }))
  confere('legenda: A fazer, Fazendo, Concluído (os nomes do resto do app)', igual(c.LEGENDA_STATUS.map(l => l.rotulo), ['A fazer', 'Fazendo', 'Concluído'])
    && c.LEGENDA_STATUS.every(l => l.rotulo === p.STATUS_ITEM[l.status].rotulo))
  const textosTela = [semComentarios('src/screens/ProjetosCronograma.jsx'), semComentarios('src/utils/cronograma.js')].join('\n')
  confere('nome do status: nenhum "Feito" na tela', !/\bFeito\b/i.test(textosTela))
}

// ── nenhum R$ e nenhuma leitura de projeto_financeiro ──
{
  const tela = semComentarios('src/screens/ProjetosCronograma.jsx')
  const logica = semComentarios('src/utils/cronograma.js')
  const dados = semComentarios('src/components/projetos/useItensEscritorio.js')
  const tudo = [tela, logica, dados].join('\n')
  confere('sem R$: nada de projeto_financeiro, valor, margem nem R$ no cronograma', !/projeto_financeiro|valor|margem|fmtValorBR|R\$/i.test(tudo))
  confere('sem R$: o cronograma só lê projeto_itens e projetos',
    igual([...new Set((tudo.match(/\.from\('([a-z_]+)'\)/g) || []))].sort(), [".from('projeto_itens')", ".from('projetos')"]), tudo.match(/\.from\('([a-z_]+)'\)/g))
  confere('sem R$: o select de projetos do cronograma tem só nome, situação e datas', c.SELECT_PROJETO_CRONOGRAMA === 'id, nome, situacao, data_inicio, prazo_final')
  confere('sem R$: o select dos itens não traz dinheiro', !/valor|margem|financeiro|nf_/.test(p.SELECT_PROJETO_LISTAS) && !/valor|margem|financeiro/.test(dados.match(/SELECT_ITEM_LISTAS = [^\n]+/)?.[0] || 'x'))
  confere('sem R$: a tela não importa a lista de projetos (que tem o modal com valor)', !/from '\.\/Projetos\.jsx'/.test(tela))
  confere('sem R$: vale para todos os papéis (nada depende de verFinanceiro/podeVerFinanceiro)', !/verFinanceiro|podeVerFinanceiro|editarFinanceiro/.test(tela))
  confere('dados: carga paginada (fetchAllRows) nas duas consultas', (tela.match(/fetchAllRows\(/g) || []).length === 1 && /fetchAllRows\(/.test(dados))
  confere('dados: "Todas as tarefas" continua carregando só os ativos (padrão de useItensEscritorio)',
    /\{ situacao = 'ativo' \} = \{\}/.test(dados) && !/useItensEscritorio\([^)]*situacao/.test(semComentarios('src/screens/ProjetosTarefas.jsx')))
}

// ── rota, menu, plano e acessibilidade ──
{
  const app = semComentarios('src/App.jsx')
  const menu = semComentarios('src/components/AppLayout.jsx')
  const css = fs.readFileSync(path.join(raiz, 'src/screens/ProjetosCronograma.css'), 'utf8')
  const tela = semComentarios('src/screens/ProjetosCronograma.jsx')
  confere('rota: /projetos/cronograma dentro de BloqueioPlano de gestao_projetos',
    /path="\/projetos\/cronograma" element=\{<RotaProtegida temAcesso=\{acesso\.projetosCronograma\}><BloqueioPlano recurso="gestao_projetos"><ProjetosCronograma \/>/.test(app))
  confere('rota: declarada antes de /projetos/:id', app.indexOf('"/projetos/cronograma"') > 0 && app.indexOf('"/projetos/cronograma"') < app.indexOf('"/projetos/:id"'))
  confere('menu: "Cronograma" ativo, levando à rota, com a regra de plano', /\{ to: '\/projetos\/cronograma', label: 'Cronograma'[^}]*recurso: 'gestao_projetos' \}/.test(menu) && !/label: 'Cronograma'[^}]*soon/.test(menu))
  confere('menu: Visão Geral não fica marcada no Cronograma', /!c\.startsWith\('\/projetos\/cronograma'\)/.test(menu))
  const linhaCron = pl.COMPARATIVO.flatMap(g => g.itens).find(i => i.rotulo === 'Cronograma')
  confere('planos: Cronograma no comparativo, sem "em breve", no Business', !!linhaCron && !linhaCron.emBreve && pl.planoMinimo(linhaCron.recurso) === 'business')
  confere('planos: Business, Mentoria e Consultoria liberam; Starter e Pro veem a vitrine',
    ['business', 'mentoria', 'consultoria'].every(x => pl.planoLibera(x, 'gestao_projetos')) && !['starter', 'pro'].some(x => pl.planoLibera(x, 'gestao_projetos')))
  confere('acessibilidade: alvo de toque de 44 px no ponto', /\.cr-ponto \{[^}]*width: 44px; height: 44px;/.test(css))
  confere('acessibilidade: linha de 56 px', /--cr-linha: 56px/.test(css))
  confere('acessibilidade: pontos são botões com aria-label', /<button[\s\S]{0,200}className=\{`cr-ponto/.test(tela) && /aria-label=\{multi \? rotuloGrupo\(grupo\) : rotuloPonto\(item, hoje\)\}/.test(tela))
  confere('acessibilidade: Esc fecha e devolve o foco ao ponto', /e\.key === 'Escape'[\s\S]{0,60}fechar\('esc'\)/.test(tela) && /comoFechou === 'esc'\) botao\.focus/.test(tela))
  confere('acessibilidade: cartão não modal (sem prender o foco)', /aria-modal="false"/.test(tela))
  confere('movimento reduzido: CSS e rolagem respeitam prefers-reduced-motion', /prefers-reduced-motion: reduce/.test(css) && /reduzMovimento\(\)/.test(tela))
  confere('celular: só a linha do tempo rola para o lado; cartão vira painel embaixo', /\.cr-rolagem \{ overflow-x: auto;/.test(css) && /\.cr-cartao-painel \{[^}]*bottom: 0/.test(css) && /position: sticky; left: 0/.test(css))
  confere('sem prazo: link para a aba "Por prazo final" de Todas as tarefas', /to="\/projetos\/tarefas\?aba=alinhamento"[^>]*>Ver todos em Todas as tarefas</.test(tela))
  confere('sem prazo: o link só aparece com o filtro em Ativos',
    c.mostraLinkTodasAsTarefas('ativo') && ['pausado', 'concluido', 'abertos', 'arquivado'].every(s => !c.mostraLinkTodasAsTarefas(s))
    && /\{comLink && <Link to="\/projetos\/tarefas\?aba=alinhamento"/.test(tela) && /comLink=\{mostraLinkTodasAsTarefas\(situacaoCarga\)\}/.test(tela))
  confere('mostrar tarefas: a tela abre com o botão ligado', /useState\(MOSTRAR_TAREFAS_PADRAO\)/.test(tela))
  confere('erro: botão "Tentar de novo" e nenhuma mensagem técnica', /Tentar de novo/.test(tela) && !/error\.message|\.message\b/.test(tela))
}

console.log(falhas ? `\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
