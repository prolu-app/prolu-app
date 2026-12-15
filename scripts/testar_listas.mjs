// Testes das listas da Gestão de Projetos, separados de testar_projetos.mjs
// (entrega da fase 3 e da lista de projetos em linhas), sem navegador e sem
// dependência nova:
//
//   node scripts/testar_listas.mjs
//
// Confere: listas de Controle e Alinhamento (/projetos/tarefas), listas ao
// vivo (gravação otimista, regrupamento e saída adiada), aba "Por data de
// início" e a lista de projetos em linhas (/projetos). Lê ProjetosTarefas.jsx,
// useItensEscritorio.js, ListaProjetos.jsx e Projetos.jsx.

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

// ── listas de Controle e Alinhamento (/projetos/tarefas) ──
{
  const fs = await import('node:fs')
  const projetosL = new Map([
    ['pa', { id: 'pa', nome: 'Casa A', situacao: 'ativo' }],
    ['pb', { id: 'pb', nome: 'Loja B', situacao: 'ativo' }],
    ['pc', { id: 'pc', nome: 'Concluído', situacao: 'concluido' }],
    ['pp', { id: 'pp', nome: 'Pausado', situacao: 'pausado' }],
    ['px', { id: 'px', nome: 'Arquivado', situacao: 'arquivado' }],
  ])
  const L = (id, projeto_id, nivel, extra = {}) => ({ id, projeto_id, nivel, parent_id: null, nome: id, status: 'a_fazer', prazo: null, responsavel_id: null, ...extra })
  const itensL = [
    L('E1', 'pa', 1, { nome: 'Estudo' }),
    L('T1', 'pa', 2, { parent_id: 'E1', nome: 'Levantamento', responsavel_id: 'u1', prazo: '2026-03-05' }),        // atrasado (hoje 10/03)
    L('S1', 'pa', 3, { parent_id: 'T1', nome: 'Medir sala', responsavel_id: 'u1', prazo: '2026-03-20' }),
    L('T2', 'pa', 2, { parent_id: 'E1', nome: 'Briefing', responsavel_id: 'u2', status: 'fazendo' }),
    L('T3', 'pb', 2, { nome: 'Fachada', status: 'concluido', responsavel_id: 'u1', prazo: '2026-03-12' }),
    L('T4', 'pb', 2, { nome: 'Orçamento' }),                                                                        // sem responsável
    L('TC', 'pc', 2, { responsavel_id: 'u1', prazo: '2026-03-11' }),                                                // projeto concluído
    L('TP', 'pp', 2, { responsavel_id: 'u1', prazo: '2026-03-11' }),                                                // projeto pausado
    L('TX', 'px', 2, { responsavel_id: 'u1', prazo: '2026-03-11' }),                                                // projeto arquivado
  ]
  const ids = (lista) => lista.map(i => i.id).sort().join(',')
  const f = (opcoes) => ids(p.filtrarItensLista(itensL, projetosL, opcoes))

  // padrão por papel
  confere('por pessoa: padrão "Todos" para master, prolu_admin e gestor; "Meus itens" para comum',
    p.pessoaPadraoControle('master') === p.PESSOA_TODOS && p.pessoaPadraoControle('prolu_admin') === p.PESSOA_TODOS
    && p.pessoaPadraoControle('gestor') === p.PESSOA_TODOS && p.pessoaPadraoControle('comum') === p.PESSOA_MEUS && p.pessoaPadraoControle(undefined) === p.PESSOA_MEUS)

  // filtros
  confere('filtro: padrão = tarefas e subtarefas abertas de projetos ATIVOS (concluído, pausado e arquivado fora)', f({}) === 'S1,T1,T2,T4', f({}))
  confere('filtro: "Incluir etapas"', f({ incluirEtapas: true }) === 'E1,S1,T1,T2,T4', f({ incluirEtapas: true }))
  confere('filtro: "Mostrar concluídos"', f({ mostrarConcluidos: true }) === 'S1,T1,T2,T3,T4')
  confere('filtro: status a fazer / fazendo', f({ status: 'fazendo' }) === 'T2' && f({ status: 'a_fazer' }) === 'S1,T1,T4')
  confere('filtro: status fazendo + concluídos mostra os dois', f({ status: 'fazendo', mostrarConcluidos: true }) === 'T2,T3')
  confere('filtro: projeto', f({ projetoId: 'pb', mostrarConcluidos: true }) === 'T3,T4' && f({ projetoId: 'pc' }) === '')
  confere('filtro: "Meus itens", pessoa e "Sem responsável"',
    f({ pessoa: p.PESSOA_MEUS, usuarioId: 'u1' }) === 'S1,T1' && f({ pessoa: 'u2' }) === 'T2' && f({ pessoa: p.PESSOA_SEM }) === 'T4'
    && f({ pessoa: p.PESSOA_MEUS, usuarioId: null }) === '')
  confere('filtro: item de projeto concluído/arquivado atribuído à pessoa não aparece nem com concluídos',
    !f({ pessoa: p.PESSOA_MEUS, usuarioId: 'u1', mostrarConcluidos: true, incluirEtapas: true }).match(/TC|TP|TX/))

  // agrupamento por responsável
  const pessoasL = [{ id: 'u1', nome: 'Bruna' }, { id: 'u2', nome: 'Ana' }]
  const hojeL = '2026-03-10'
  const grupos = p.agruparPorResponsavel(p.filtrarItensLista(itensL, projetosL, { mostrarConcluidos: true }), pessoasL, hojeL)
  confere('controle: grupos por nome e "Sem responsável" por último',
    igual(grupos.map(g => [g.nome, g.itens.length]), [['Ana', 1], ['Bruna', 3], ['Sem responsável', 1]]), grupos.map(g => [g.nome, g.itens.length]))
  confere('controle: grupo sem responsável tem pessoaId null', grupos[2].pessoaId === null && grupos[1].pessoaId === 'u1')
  confere('controle: dentro do grupo, atrasados primeiro, depois prazo, sem prazo por último',
    igual(grupos[1].itens.map(i => i.id), ['T1', 'T3', 'S1']), grupos[1].itens.map(i => i.id))
  const removida = p.agruparPorResponsavel([L('Z', 'pa', 2, { responsavel_id: 'u9' })], pessoasL, hojeL)
  confere('controle: quem saiu da equipe vira "Pessoa removida da equipe"', removida[0].nome === 'Pessoa removida da equipe')
  confere('ordem: sem prazo por último e empate pelo nome', igual(p.ordenarPorUrgencia([L('b', 'pa', 2), L('a', 'pa', 2), L('c', 'pa', 2, { prazo: '2026-04-01' })], hojeL).map(i => i.id), ['c', 'a', 'b']))

  // janelas de vencimento (hoje = 10/03/2026 em São Paulo)
  const j = (prazo, extra = {}) => p.janelaVencimento({ prazo, status: 'a_fazer', ...extra }, hojeL)
  confere('janela: hoje → até 15 dias', j('2026-03-10') === 'ate15')
  confere('janela: dia 15 → até 15 dias (inclui)', j('2026-03-25') === 'ate15')
  confere('janela: dia 16 → até 30 dias', j('2026-03-26') === 'ate30')
  confere('janela: dia 30 → até 30; dia 31 → até 60', j('2026-04-09') === 'ate30' && j('2026-04-10') === 'ate60')
  confere('janela: dia 60 → até 60 dias', j('2026-05-09') === 'ate60')
  confere('janela: dia 61 → fora', j('2026-05-10') === null)
  confere('janela: ontem → atrasados (mesma regra do "Atrasado")', j('2026-03-09') === 'atrasados' && p.itemAtrasado({ prazo: '2026-03-09', status: 'a_fazer' }, hojeL))
  confere('janela: sem prazo → "Sem prazo"', j(null) === 'semPrazo')
  confere('janela: concluído com prazo passado não é atraso', j('2026-03-01', { status: 'concluido' }) === null)
  confere('diasAte: virada de mês e de ano sem erro de fuso',
    p.diasAte('2026-03-01', '2026-02-28') === 1 && p.diasAte('2027-01-01', '2026-12-31') === 1 && p.diasAte('2026-11-02', '2026-10-31') === 2 && p.diasAte(null, hojeL) === null)
  confere('janela usa o dia de São Paulo: 02:30 UTC de 26/03 ainda é 25/03 → dia 15', p.janelaVencimento({ prazo: '2026-03-25', status: 'a_fazer' }, p.hojeSP(new Date('2026-03-26T02:30:00Z'))) === 'ate15'
    && p.diasAte('2026-03-25', p.hojeSP(new Date('2026-03-26T02:30:00Z'))) === 0)

  const venc = p.agruparPorVencimento([
    L('a', 'pa', 2, { prazo: '2026-03-01' }), L('b', 'pa', 2, { prazo: '2026-03-25' }), L('c', 'pa', 2, { prazo: '2026-03-26' }),
    L('d', 'pa', 2, { prazo: '2026-05-09' }), L('e', 'pa', 2, { prazo: '2026-05-10' }), L('f', 'pa', 2),
    L('g', 'pa', 2, { prazo: '2026-03-12', status: 'concluido' }), L('h', 'pa', 2, { prazo: '2026-03-05' }),
  ], hojeL)
  confere('alinhamento: cada item em uma janela só, a mais próxima; >60 dias e concluídos fora',
    igual(venc.map(g => [g.chave, g.itens.map(i => i.id)]), [['atrasados', ['a', 'h']], ['ate15', ['b']], ['ate30', ['c']], ['ate60', ['d']], ['semPrazo', ['f']]]),
    venc.map(g => [g.chave, g.itens.map(i => i.id)]))
  confere('alinhamento: "Sem prazo" vem recolhido; grupos vazios não aparecem',
    venc.find(g => g.chave === 'semPrazo').recolhido === true && p.agruparPorVencimento([L('x', 'pa', 2, { prazo: '2026-03-11' })], hojeL).length === 1)

  // contexto e "Ver mais"
  const porIdL = new Map(itensL.map(i => [i.id, i]))
  confere('contexto: "Projeto › Etapa" e, na subtarefa, "› Tarefa"',
    p.contextoDoItem(porIdL.get('T1'), porIdL, projetosL.get('pa')) === 'Casa A › Estudo'
    && p.contextoDoItem(porIdL.get('S1'), porIdL, projetosL.get('pa')) === 'Casa A › Estudo › Levantamento'
    && p.contextoDoItem(porIdL.get('T4'), porIdL, projetosL.get('pb')) === 'Loja B')
  const lim = p.limitarGrupos([{ chave: 'a', itens: [1, 2, 3] }, { chave: 'b', itens: [4, 5] }, { chave: 'c', itens: [], total: 7 }], 4)
  confere('ver mais: corta no limite, na ordem dos grupos, e mantém a contagem real',
    igual(lim.grupos.map(g => [g.itens.length, g.total]), [[3, 3], [1, 2], [0, 7]]) && lim.ocultos === 1, lim)

  // nenhum R$: as listas não leem projeto_financeiro nem colunas de valor
  const leitura = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const fontes = ['src/screens/ProjetosTarefas.jsx', 'src/components/projetos/useItensEscritorio.js'].map(leitura).join('\n')
  confere('sem R$: as listas não consultam projeto_financeiro nem valores', !/projeto_financeiro|valor_|margem|fmtValorBR|R\$/.test(fontes))
  confere('sem R$: o select das listas só pede id, nome e situação do projeto', p.SELECT_PROJETO_LISTAS === 'id, nome, situacao')
  confere('sem R$: as listas leem só a tabela projeto_itens (com projetos junto)', (fontes.match(/\.from\('([a-z_]+)'\)/g) || []).join() === ".from('projeto_itens')", fontes.match(/\.from\('([a-z_]+)'\)/g))
}

// ── listas ao vivo: gravação otimista, regrupamento e saída adiada ──
{
  const hojeL = '2026-03-10'
  const somar = (d) => { const t = new Date(`${hojeL}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }
  const projetosL = new Map([['pa', { id: 'pa', nome: 'Casa A', situacao: 'ativo' }], ['px', { id: 'px', nome: 'Pausado', situacao: 'pausado' }]])
  const L = (id, extra = {}) => ({ id, projeto_id: 'pa', nivel: 2, parent_id: null, nome: id, status: 'a_fazer', prazo: null, responsavel_id: 'u1', ...extra })
  const pessoasL = [{ id: 'u1', nome: 'Bruna' }]

  // "estado" de tela: lista + escrever(fn), como o setItens do React
  function estadoTela(inicial) {
    let lista = inicial
    return { ler: () => lista, escrever: (fn) => { lista = fn(lista) }, get lista() { return lista } }
  }
  // relógio falso para os timers da saída adiada
  function relogio() {
    let agora = 0, seq = 0
    const fila = new Map()
    return {
      agendar: (fn, ms) => { const id = ++seq; fila.set(id, { fn, em: agora + ms }); return id },
      cancelar: (id) => { fila.delete(id) },
      avancar(ms) {
        const alvo = agora + ms
        for (;;) {
          let prox = null
          for (const [id, t] of fila) if (t.em <= alvo && (!prox || t.em < prox[1].em)) prox = [id, t]
          if (!prox) break
          fila.delete(prox[0]); agora = prox[1].em; prox[1].fn()
        }
        agora = alvo
      },
      pendentes: () => fila.size,
    }
  }
  const janelaDe = (grupos, id) => grupos.find(g => g.itens.some(i => i.id === id))?.chave ?? null
  const idsCtl = (grupos) => grupos.flatMap(g => g.itens.map(i => i.id))

  // gravação otimista
  {
    const tela = estadoTela([L('a'), L('b')])
    let durante = null
    const ok = await p.gravarItemOtimista({
      ler: tela.ler, escrever: tela.escrever,
      salvar: async (id, c) => { durante = tela.lista.find(i => i.id === id).prazo; return { data: { ...L(id), ...c, horas_realizadas: 0 } } },
    }, 'a', { prazo: somar(10) })
    confere('otimista: a tela muda ANTES da resposta do servidor', durante === somar(10), durante)
    confere('otimista: sucesso fica com o que o servidor devolveu', ok === true && tela.lista[0].prazo === somar(10) && tela.lista[0].horas_realizadas === 0)
  }
  {
    const tela = estadoTela([L('a', { status: 'a_fazer', prazo: '2026-03-20' })])
    let aviso = null
    const ok = await p.gravarItemOtimista({ ler: tela.ler, escrever: tela.escrever, salvar: async () => ({ error: { message: 'recusado' } }), avisar: (e) => { aviso = e } }, 'a', { status: 'concluido' })
    confere('otimista: falha volta ao valor anterior e avisa', ok === false && tela.lista[0].status === 'a_fazer' && aviso?.message === 'recusado')
    const tela2 = estadoTela([L('a')])
    const ok2 = await p.gravarItemOtimista({ ler: tela2.ler, escrever: tela2.escrever, salvar: async () => { throw new Error('rede') } }, 'a', { prazo: '2026-03-20' })
    confere('otimista: erro de rede também reverte', ok2 === false && tela2.lista[0].prazo === null)
    const ok3 = await p.gravarItemOtimista({ ler: () => [], escrever: () => {}, salvar: async () => ({ data: {} }) }, 'zz', { prazo: null })
    confere('otimista: item inexistente não grava', ok3 === false)
  }

  // regrupamento ao vivo pelo prazo (sem recarregar)
  {
    const tela = estadoTela([L('a'), L('b', { prazo: somar(3) })])
    const salvar = async (id, c) => ({ data: { ...tela.lista.find(i => i.id === id), ...c } })
    const casos = [[0, 'ate15'], [15, 'ate15'], [16, 'ate30'], [30, 'ate30'], [31, 'ate60'], [60, 'ate60'], [61, null], [-1, 'atrasados']]
    let tudoCerto = true
    const visto = []
    for (const [d, esperado] of casos) {
      await p.gravarItemOtimista({ ler: tela.ler, escrever: tela.escrever, salvar }, 'a', { prazo: somar(d) })
      const j = janelaDe(p.montarAlinhamento(tela.lista, projetosL, {}, hojeL), 'a')
      visto.push([d, j])
      if (j !== esperado) tudoCerto = false
    }
    confere('regrupar: prazo hoje/15/16/30/31/60/61/atrasado vai para o grupo certo na hora', tudoCerto, visto)
    await p.gravarItemOtimista({ ler: tela.ler, escrever: tela.escrever, salvar }, 'a', { prazo: null })
    confere('regrupar: tirar o prazo leva para "Sem prazo"', janelaDe(p.montarAlinhamento(tela.lista, projetosL, {}, hojeL), 'a') === 'semPrazo')
    const g = p.montarAlinhamento(tela.lista, projetosL, {}, hojeL)
    confere('regrupar: contagem = itens do grupo (nenhum item em dois grupos)', g.reduce((s, x) => s + x.itens.length, 0) === 2)
  }
  {
    // item de projeto ativo que estava "Sem prazo" e ganha prazo de 10, 20 e 45 dias
    const tela = estadoTela([L('x'), L('y'), L('z'), L('p', { projeto_id: 'px', prazo: somar(5) })])
    const salvar = async (id, c) => ({ data: { ...tela.lista.find(i => i.id === id), ...c } })
    for (const [id, d] of [['x', 10], ['y', 20], ['z', 45]]) await p.gravarItemOtimista({ ler: tela.ler, escrever: tela.escrever, salvar }, id, { prazo: somar(d) })
    const g = p.montarAlinhamento(tela.lista, projetosL, {}, hojeL)
    confere('alinhamento: prazos novos de 10, 20 e 45 dias aparecem em até 15/30/60 sem recarregar (projeto pausado fora)',
      igual(g.map(x => [x.chave, x.itens.map(i => i.id)]), [['ate15', ['x']], ['ate30', ['y']], ['ate60', ['z']]]), g.map(x => [x.chave, x.itens.map(i => i.id)]))
  }
  {
    // Controle: mudar o prazo reordena na hora
    const tela = estadoTela([L('a', { prazo: somar(20) }), L('b', { prazo: somar(5) })])
    confere('controle: ordem por prazo', igual(idsCtl(p.montarControle(tela.lista, projetosL, {}, pessoasL, hojeL)), ['b', 'a']))
    await p.gravarItemOtimista({ ler: tela.ler, escrever: tela.escrever, salvar: async (id, c) => ({ data: { ...tela.lista.find(i => i.id === id), ...c } }) }, 'a', { prazo: somar(-2) })
    confere('controle: item que ficou atrasado sobe para o topo na hora', igual(idsCtl(p.montarControle(tela.lista, projetosL, {}, pessoasL, hojeL)), ['a', 'b']))
  }

  // "Sem prazo" recolhido por padrão
  confere('grupo "Sem prazo" abre recolhido; os outros abertos; a escolha da pessoa vale',
    p.grupoAberto({ chave: 'semPrazo', recolhido: true }, new Map()) === false && p.grupoAberto({ chave: 'ate15' }, new Map()) === true
    && p.grupoAberto({ chave: 'semPrazo', recolhido: true }, new Map([['semPrazo', true]])) === true
    && p.agruparPorVencimento([L('s')], hojeL)[0].recolhido === true)

  // saída adiada: concluir fica 3 s e sai
  async function cenario({ lista, filtros = {}, falhar = false, montar = 'controle' }) {
    const r = relogio()
    let saindo = new Map()
    const tela = estadoTela(lista)
    const saida = p.criarSaidaAdiada({ agendar: r.agendar, cancelar: r.cancelar, aoMudar: (m) => { saindo = m } })
    const atualizar = (id, c) => p.gravarItemOtimista({ ler: tela.ler, escrever: tela.escrever, salvar: async (i, cc) => (falhar ? { error: { message: 'x' } } : { data: { ...tela.lista.find(t => t.id === i), ...cc } }) }, id, c)
    const passa = montar === 'controle' ? (d) => p.passaControle(d, projetosL, filtros) : (d) => p.passaAlinhamento(d, projetosL, filtros, hojeL)
    const anuncios = []
    const ctx = { saida, passa, atualizar, anunciar: (t) => anuncios.push(t) }
    const ver = () => (montar === 'controle' ? idsCtl(p.montarControle(tela.lista, projetosL, filtros, pessoasL, hojeL, saindo)) : idsCtl(p.montarAlinhamento(tela.lista, projetosL, filtros, hojeL, saindo)))
    return { r, tela, saida, ctx, ver, anuncios, get saindo() { return saindo } }
  }
  {
    const c = await cenario({ lista: [L('a', { prazo: somar(-3) }), L('b', { prazo: somar(2) })] })
    const ok = await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'concluido' })
    confere('saída: gravou e o item continua na lista, no mesmo lugar (atrasado no topo)', ok && c.tela.lista[0].status === 'concluido' && igual(c.ver(), ['a', 'b']), c.ver())
    confere('saída: aviso "Concluído" na linha e anúncio para leitor de tela', c.saindo.get('a')?.texto === 'Concluído' && c.saindo.get('a')?.fase === 'aviso' && /concluído/.test(c.anuncios[0]))
    c.r.avancar(2999)
    confere('saída: aos 2,999 s ainda está lá', igual(c.ver(), ['a', 'b']) && c.saindo.get('a').fase === 'aviso')
    c.r.avancar(1)
    confere('saída: aos 3 s começa a sumir (fase "sumindo"), ainda na tela', c.saindo.get('a')?.fase === 'sumindo' && igual(c.ver(), ['a', 'b']))
    c.r.avancar(p.SAIDA_FADE_MS)
    confere('saída: depois do sumiço o item sai e a contagem atualiza', igual(c.ver(), ['b']) && !c.saindo.has('a') && c.r.pendentes() === 0)
  }
  {
    const c = await cenario({ lista: [L('a'), L('b')] })
    await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'concluido' })
    c.r.avancar(1500)
    const ok = await p.desfazerSaida(c.ctx, c.tela.lista[0])
    confere('desfazer: dentro do prazo volta ao status anterior e fica na lista', ok && c.tela.lista[0].status === 'a_fazer' && !c.saindo.has('a') && igual(c.ver(), ['a', 'b']))
    c.r.avancar(5000)
    confere('desfazer: depois do prazo o item continua (nenhum timer sobrando)', igual(c.ver(), ['a', 'b']) && c.r.pendentes() === 0)
    confere('desfazer: fora do prazo não faz nada', (await p.desfazerSaida(c.ctx, c.tela.lista[0])) === false)
  }
  {
    const c = await cenario({ lista: [L('a'), L('b')], falhar: true })
    const ok = await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'concluido' })
    confere('falha: gravação recusada reverte o status e cancela a saída', ok === false && c.tela.lista[0].status === 'a_fazer' && !c.saindo.has('a') && c.r.pendentes() === 0 && igual(c.ver(), ['a', 'b']))
  }
  {
    const c = await cenario({ lista: [L('a'), L('b'), L('c')] })
    await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'concluido' })
    c.r.avancar(1000)
    await p.atualizarComSaida(c.ctx, c.tela.lista[1], { status: 'concluido' })
    c.r.avancar(2000 + p.SAIDA_FADE_MS)
    confere('vários: cada item tem o seu tempo (o 1º saiu, o 2º ainda está)', igual(c.ver(), ['b', 'c']), c.ver())
    c.r.avancar(1000)
    confere('vários: o 2º sai 1 s depois', igual(c.ver(), ['c']))
  }
  {
    const c = await cenario({ lista: [L('a'), L('b')] })
    await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'concluido' })
    await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'a_fazer' })
    confere('reabrir pelo círculo durante a espera: cancela a saída e fica', !c.saindo.has('a') && c.r.pendentes() === 0 && igual(c.ver(), ['a', 'b']))
    await p.atualizarComSaida(c.ctx, c.tela.lista[1], { status: 'concluido' })
    c.saida.limpar(true) // desmontar: o estado da tela vai embora junto
    const aoVoltar = idsCtl(p.montarControle(c.tela.lista, projetosL, {}, pessoasL, hojeL, new Map()))
    confere('sair da tela: nenhum timer fica preso; ao voltar a lista vem do estado real', c.r.pendentes() === 0 && igual(aoVoltar, ['a']), aoVoltar)
  }
  {
    const c = await cenario({ lista: [L('a'), L('b')], filtros: { mostrarConcluidos: true } })
    await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'concluido' })
    confere('"Mostrar concluídos" ligado: concluir não agenda saída, o item fica como concluído', c.saindo.size === 0 && c.r.pendentes() === 0 && igual(c.ver(), ['a', 'b']))
  }
  {
    const c = await cenario({ lista: [L('a', { prazo: somar(5) }), L('b', { prazo: somar(40) })], montar: 'alinhamento' })
    await p.atualizarComSaida(c.ctx, c.tela.lista[0], { status: 'concluido' })
    confere('alinhamento: concluir sempre fica 3 s no mesmo grupo', c.saindo.has('a') && igual(c.ver(), ['a', 'b']))
    c.r.avancar(p.SAIDA_ESPERA_MS + p.SAIDA_FADE_MS)
    confere('alinhamento: e depois sai', igual(c.ver(), ['b']))
  }
  {
    // reabrir fora da lista de concluídos: filtro "A fazer", item concluído visível com "Mostrar concluídos"
    const c = await cenario({ lista: [L('a', { status: 'concluido' }), L('b')], filtros: { status: 'a_fazer', mostrarConcluidos: true } })
    await p.atualizarComSaida(c.ctx, c.tela.lista[1], { status: 'fazendo' })
    confere('status pelo seletor fora do filtro: fica 3 s com aviso "Movido para Fazendo"', c.saindo.get('b')?.texto === 'Movido para Fazendo' && igual(c.ver(), ['a', 'b']))
    confere('textos do aviso', p.textoSaida('a_fazer', 'concluido') === 'Concluído' && p.textoSaida('concluido', 'a_fazer') === 'Reaberto')
  }
}

// ── aba "Por data de início" ──
{
  const hojeI = '2026-03-10'
  const somar = (d) => { const t = new Date(`${hojeI}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10) }
  const I = (id, data_inicio, extra = {}) => ({ id, projeto_id: 'pa', nivel: 2, parent_id: null, nome: id, status: 'a_fazer', prazo: null, data_inicio, responsavel_id: 'u1', ...extra })
  const j = (d, extra) => p.janelaInicio(I('x', d === null ? null : somar(d), extra), hojeI)
  confere('início: hoje e dia 15 → "Até 15 dias"', j(0) === 'ate15' && j(15) === 'ate15')
  confere('início: dia 16 e dia 30 → "Até 30 dias"', j(16) === 'ate30' && j(30) === 'ate30')
  confere('início: dia 31 e dia 60 → "Até 60 dias"', j(31) === 'ate60' && j(60) === 'ate60')
  confere('início: dia 61 em diante → "Depois de 60 dias"', j(61) === 'depois60' && j(400) === 'depois60')
  confere('início: sem data → "Sem data de início"', j(null) === 'semInicio' && j(null, { status: 'fazendo' }) === 'semInicio')
  confere('início atrasado: data passada e ainda "A fazer"', j(-1) === 'inicioAtrasado' && j(-90) === 'inicioAtrasado')
  confere('início atrasado: "Fazendo" já começou, não entra em grupo nenhum', j(-1, { status: 'fazendo' }) === null)
  confere('início: "Fazendo" com início futuro continua na janela', j(10, { status: 'fazendo' }) === 'ate15')
  confere('início: virada de dia em São Paulo (02:30 UTC de 11/03 ainda é 10/03)',
    p.janelaInicio(I('x', '2026-03-10'), p.hojeSP(new Date('2026-03-11T02:30:00Z'))) === 'ate15'
    && p.janelaInicio(I('x', '2026-03-10'), p.hojeSP(new Date('2026-03-11T03:30:00Z'))) === 'inicioAtrasado')

  const lista = [
    I('a', somar(-5)), I('b', somar(-1)), I('c', somar(3)), I('d', somar(20)), I('e', somar(45)), I('f', somar(90)), I('g', null),
    I('h', somar(-2), { status: 'fazendo' }), I('k', somar(2), { status: 'concluido' }),
  ]
  const g = p.agruparPorInicio(lista, hojeI)
  confere('início: cada item em um grupo só, na ordem dos grupos; concluído e "fazendo" atrasado fora',
    igual(g.map(x => [x.chave, x.itens.map(i => i.id)]), [['inicioAtrasado', ['a', 'b']], ['ate15', ['c']], ['ate30', ['d']], ['ate60', ['e']], ['depois60', ['f']], ['semInicio', ['g']]]),
    g.map(x => [x.chave, x.itens.map(i => i.id)]))
  confere('início: rótulos e "Sem data de início" recolhido; alerta no atrasado',
    igual(p.JANELAS_INICIO.map(x => x.rotulo), ['Início atrasado', 'Até 15 dias', 'Até 30 dias', 'Até 60 dias', 'Depois de 60 dias', 'Sem data de início'])
    && g.find(x => x.chave === 'semInicio').recolhido === true && p.grupoAberto(g.find(x => x.chave === 'semInicio'), new Map()) === false
    && g[0].alerta === true)
  confere('início: dentro do grupo, a data mais próxima/antiga primeiro e empate pelo nome',
    igual(p.ordenarPorInicio([I('z', somar(5)), I('y', somar(2)), I('w', null), I('x', somar(2))]).map(i => i.id), ['x', 'y', 'z', 'w']))

  // mesma montagem, filtros e saída das outras abas
  const projetosI = new Map([['pa', { id: 'pa', nome: 'Casa', situacao: 'ativo' }], ['pp', { id: 'pp', nome: 'Pausado', situacao: 'pausado' }]])
  const ids = (gr) => gr.flatMap(x => x.itens.map(i => i.id))
  const comPausado = [...lista, I('p1', somar(3), { projeto_id: 'pp' })]
  confere('início: projeto pausado fora; filtro de responsável vale',
    !ids(p.montarAlinhamento(comPausado, projetosI, {}, hojeI, undefined, 'inicio')).includes('p1')
    && ids(p.montarAlinhamento(lista, projetosI, { pessoa: 'u9' }, hojeI, undefined, 'inicio')).length === 0)
  confere('início: mudar a data de início regrupa na hora (mesma montagem ao vivo)',
    p.montarAlinhamento([I('c', somar(40))], projetosI, {}, hojeI, undefined, 'inicio')[0].chave === 'ate60')
  confere('início: concluir tira da lista (passa = false); reabrir volta', !p.passaAlinhamento(I('c', somar(3), { status: 'concluido' }), projetosI, {}, hojeI, 'inicio')
    && p.passaAlinhamento(I('c', somar(3)), projetosI, {}, hojeI, 'inicio'))
  confere('início: iniciar ("Fazendo") um item de início atrasado tira da lista', !p.passaAlinhamento(I('a', somar(-5), { status: 'fazendo' }), projetosI, {}, hojeI, 'inicio'))
  const saindo = new Map([['c', { statusAnterior: 'a_fazer' }]])
  confere('início: item saindo (concluído há pouco) continua no mesmo grupo durante a espera',
    ids(p.montarAlinhamento([I('c', somar(3), { status: 'concluido' })], projetosI, {}, hojeI, saindo, 'inicio'))[0] === 'c')
  confere('prazo final: agruparPorVencimento continua igual (mesma função genérica)',
    igual(p.agruparPorVencimento([I('v', null, { prazo: somar(3) })], hojeI).map(x => x.chave), ['ate15']) && p.montarAlinhamento([I('v', null, { prazo: somar(70) })], projetosI, {}, hojeI).length === 0)
}

// ── lista de projetos em linhas (/projetos) ──
{
  const fs = await import('node:fs')
  const hojeP = '2026-03-10'
  const projetosP = [
    { id: 'a', nome: 'Casa Açaí', situacao: 'ativo', clientes: { nome: 'Joana Souza' }, tags: [], prazo_final: '2026-03-01', valor_fechado: 50000, margem_pct: 30 },
    { id: 'b', nome: 'Loja Centro', situacao: 'pausado', cliente_nome: 'Pedro', tags: [], prazo_final: '2026-04-01' },
    { id: 'c', nome: 'Escritório', situacao: 'concluido', tags: [], prazo_final: '2026-01-01' },
    { id: 'd', nome: 'Antigo', situacao: 'arquivado', tags: [] },
    { id: 'e', nome: 'Apartamento', situacao: 'ativo', cliente_nome: 'Joana Lima', tags: [] },
  ]
  const idsP = (l) => l.map(x => x.id).join(',')
  confere('lista: filtro de situação começa em "Ativos"', p.SITUACAO_PADRAO_LISTA === 'ativo'
    && idsP(p.filtrarProjetos(projetosP, { situacao: p.SITUACAO_PADRAO_LISTA })) === 'a,e')
  confere('lista: opções Ativos, Pausados, Concluídos, Todos (+ Arquivados só para quem vê arquivados)',
    igual(p.opcoesSituacaoLista(false).map(o => o.label), ['Ativos', 'Pausados', 'Concluídos', 'Todos'])
    && igual(p.opcoesSituacaoLista(true).map(o => o.label), ['Ativos', 'Pausados', 'Concluídos', 'Todos', 'Arquivados'])
    && p.opcoesSituacaoLista(false)[0].value === p.SITUACAO_PADRAO_LISTA)
  confere('lista: Pausados / Concluídos / Todos (sem arquivado)',
    idsP(p.filtrarProjetos(projetosP, { situacao: 'pausado' })) === 'b' && idsP(p.filtrarProjetos(projetosP, { situacao: 'concluido' })) === 'c'
    && idsP(p.filtrarProjetos(projetosP, { situacao: 'abertos' })) === 'a,b,c,e')
  confere('lista: busca pelo nome do projeto (sem acento e sem maiúscula)', idsP(p.filtrarProjetos(projetosP, { situacao: 'abertos', busca: 'ACAI' })) === 'a')
  confere('lista: busca pelo cliente (cadastrado e digitado)', idsP(p.filtrarProjetos(projetosP, { situacao: 'abertos', busca: 'joana' })) === 'a,e'
    && idsP(p.filtrarProjetos(projetosP, { situacao: 'abertos', busca: 'pedro' })) === 'b')
  confere('lista: busca respeita o filtro de situação', idsP(p.filtrarProjetos(projetosP, { situacao: 'ativo', busca: 'pedro' })) === '')

  const itensP = [
    { id: 'e1', projeto_id: 'a', parent_id: null, nivel: 1, status: 'a_fazer', prazo: null, horas_estimadas: null, horas_realizadas: 0 },
    { id: 't1', projeto_id: 'a', parent_id: 'e1', nivel: 2, status: 'concluido', prazo: '2026-03-01', horas_estimadas: 50, horas_realizadas: 30 },
    { id: 't2', projeto_id: 'a', parent_id: 'e1', nivel: 2, status: 'a_fazer', prazo: '2026-03-05', horas_estimadas: 30, horas_realizadas: 10 },
    { id: 'u1', projeto_id: 'e', parent_id: null, nivel: 1, status: 'a_fazer', prazo: null, horas_estimadas: null, horas_realizadas: 0 },
  ]
  const linhas = p.linhasListaProjetos(projetosP, itensP, hojeP)
  const la = linhas.find(l => l.id === 'a')
  confere('lista: linha com progresso, horas, prazo vencido e atrasados',
    la.pct === 33 && la.total === 3 && la.concluidos === 1 && la.realizadas === 40 && la.estimadas === 80 && la.prazoVencido && la.atrasados === 1
    && la.cliente === 'Joana Souza', la)
  confere('lista: horas "40 h de 80 h"; sem estimativa só as trabalhadas; nada lançado "—"',
    p.textoHorasLista(la) === '40 h de 80 h' && p.textoHorasLista({ realizadas: 1.5, estimadas: 0 }) === '1,5 h' && p.textoHorasLista({}) === '—')
  confere('lista: projeto concluído não tem prazo vencido', linhas.find(l => l.id === 'c').prazoVencido === false)

  // nenhum R$ na lista, para nenhum papel (gestor e comum incluídos)
  const camposLinha = ['id', 'nome', 'cliente', 'situacao', 'total', 'concluidos', 'pct', 'atrasados', 'realizadas', 'estimadas', 'prazo', 'prazoVencido']
  confere('sem R$ na lista: a linha só tem campos sem valor (mesmo se o projeto viesse com valor e margem)',
    linhas.every(l => igual(Object.keys(l), camposLinha)) && !JSON.stringify(linhas).match(/50000|valor|margem/), Object.keys(la))
  confere('sem R$ na lista: as consultas da lista não pedem valor, margem, NF nem projeto_financeiro',
    !/valor|margem|nf_|financeiro/.test(p.SELECT_ITENS_LISTA_PROJETOS))
  const semComentarios = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  const fonteLista = semComentarios('src/components/projetos/ListaProjetos.jsx')
  confere('sem R$ na lista: o componente da lista não mostra valor, margem nem R$', !/projeto_financeiro|valor|margem|fmtValorBR|R\$/.test(fonteLista))
  const fonteTela = semComentarios('src/screens/Projetos.jsx')
  const selectProjeto = (fonteTela.match(/export const SELECT_PROJETO =\s*'([^']+)'/) || [])[1] || ''
  confere('sem R$ na lista: o select de projetos da tela não traz colunas de dinheiro', !!selectProjeto && !/valor|margem|nf_|financeiro/.test(selectProjeto), selectProjeto)
  const tela = fonteTela.slice(0, fonteTela.indexOf('function NovoProjetoModal'))
  confere('sem R$ na lista: a tela /projetos (fora do modal só do master) não lê projeto_financeiro nem formata R$',
    !/projeto_financeiro|fmtValorBR|R\$/.test(tela))
  confere('valor do modal "Novo projeto" só para quem edita o financeiro (master)', /comValor=\{perm\.editarFinanceiro\}/.test(fonteTela)
    && !p.permissoesProjeto({ papel: 'gestor' }).editarFinanceiro && !p.permissoesProjeto({ papel: 'comum' }).editarFinanceiro)
}


console.log(falhas ?`\n${falhas} de ${total} testes FALHARAM` : `OK — ${total} testes passaram`)
process.exit(falhas ? 1 : 0)
