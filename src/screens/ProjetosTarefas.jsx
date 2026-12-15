import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useToast } from '../contexts/ToastContext.jsx'
import { useSomenteLeitura } from '../components/BloqueioPlano.jsx'
import PageHeader, { PageContainer } from '../components/PageHeader.jsx'
import Select from '../components/Select.jsx'
import { useEquipe, nomePessoa, AvatarPessoa } from '../components/SeletorPessoa.jsx'
import { IconAlert, IconCalendar, IconChevronDown, IconChevronRight, IconClock } from '../components/Icons.jsx'
import ItemLinha from '../components/projetos/ItemLinha.jsx'
import useItensEscritorio from '../components/projetos/useItensEscritorio.js'
import {
  permissoesProjeto, permissoesItem, horasPorItem, hojeSP, contextoDoItem, limitarGrupos,
  montarControle, montarAlinhamento, passaControle, passaAlinhamento, grupoAberto,
  criarSaidaAdiada, atualizarComSaida, desfazerSaida,
  pessoaPadraoControle, PESSOA_TODOS, PESSOA_MEUS, PESSOA_SEM,
} from '../utils/projetos.js'
import '../components/estilosCompartilhados.css'
import '../components/projetos/ItensTabela.css'
import './Projetos.css'

// Todas as tarefas (/projetos/tarefas), três abas:
//   "Por pessoa"         — Controle, por responsável (sem ?aba)
//   "Por prazo final"    — Alinhamento modo 'prazo', por vencimento (?aba=alinhamento)
//   "Por data de início" — Alinhamento modo 'inicio', pela data de início (?aba=inicio)
// As duas abas por data são o MESMO componente; só muda o campo usado para
// agrupar (MODOS_DATA em utils/projetos.js). Itens de TODOS os projetos ATIVOS do
// escritório. Cada linha é a mesma ItemLinha da tabela do projeto (edição em
// linha, círculo de concluir, cor por nível, permissões e horas).
// Nada de R$: nenhuma consulta a projeto_financeiro (useItensEscritorio).
//
// Os grupos são montados AO VIVO a partir de useItensEscritorio (fonte única):
// mudar o prazo leva o item para o grupo/posição certos na hora. A exceção é
// a saída por mudança de status (concluir, reabrir, trocar de status fora do
// filtro): o item fica ~3 s no mesmo lugar, riscado, com "Concluído ·
// Desfazer", e então some (criarSaidaAdiada em utils/projetos.js).

const POR_VEZ = 200

export default function ProjetosTarefas() {
  const [params, setParams] = useSearchParams()
  const aba = ['alinhamento', 'inicio'].includes(params.get('aba')) ? params.get('aba') : 'controle'
  const { user, activeEmpresaId, impersonatedEmpresaId } = useAuth()
  const toast = useToast()
  const somenteLeitura = useSomenteLeitura()
  const { pessoas } = useEquipe(activeEmpresaId)
  const dados = useItensEscritorio(activeEmpresaId, toast)

  // só projetos ativos: nunca arquivado (as regras são as do projeto não arquivado)
  const perm = permissoesProjeto({ papel: user?.role, somenteLeitura, outroEscritorio: !!impersonatedEmpresaId })

  const trocarAba = (nova) => setParams(nova === 'controle' ? {} : { aba: nova }, { replace: true })
  const abas = [
    { chave: 'controle', rotulo: 'Por pessoa' },
    { chave: 'alinhamento', rotulo: 'Por prazo final' },
    { chave: 'inicio', rotulo: 'Por data de início' },
  ]

  function teclaAbas(e) {
    const i = abas.findIndex(a => a.chave === aba)
    const ir = (j) => { e.preventDefault(); const a = abas[(j + abas.length) % abas.length]; trocarAba(a.chave); document.getElementById(`pj-aba-${a.chave}`)?.focus() }
    if (e.key === 'ArrowRight') ir(i + 1)
    else if (e.key === 'ArrowLeft') ir(i - 1)
  }

  return (
    <PageContainer className="pj-pagina pj-listas">
      <PageHeader
        titulo="Todas as tarefas"
        descricao="Tudo o que precisa ser feito, em todos os projetos ativos."
      />
      <div className="pj-abas" role="tablist" aria-label="Ver tarefas" onKeyDown={teclaAbas}>
        {abas.map(a => (
          <button key={a.chave} id={`pj-aba-${a.chave}`} type="button" role="tab" className="pj-aba"
            aria-selected={aba === a.chave} aria-controls={`pj-painel-${a.chave}`} tabIndex={aba === a.chave ? 0 : -1}
            onClick={() => trocarAba(a.chave)}>
            {a.rotulo}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`pj-painel-${aba}`} aria-labelledby={`pj-aba-${aba}`}>
        {aba === 'controle'
          ? <Controle dados={dados} perm={perm} pessoas={pessoas} usuarioId={user?.id} papel={user?.role} />
          : <Alinhamento key={aba} modo={aba === 'inicio' ? 'inicio' : 'prazo'} dados={dados} perm={perm} pessoas={pessoas} />}
      </div>
    </PageContainer>
  )
}

// ── opções dos filtros ──
function opcoesProjetos(projetos) {
  return [
    { value: '', label: 'Todos os projetos' },
    ...[...projetos.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map(p => ({ value: p.id, label: p.nome })),
  ]
}
function opcoesPessoas(pessoas, extras) {
  return [...extras, ...pessoas.map(p => ({ value: p.id, label: nomePessoa(p) })), { value: PESSOA_SEM, label: 'Sem responsável' }]
}

// ── Controle (aba "Por pessoa"): por responsável ──
function Controle({ dados, perm, pessoas, usuarioId, papel }) {
  const [pessoa, setPessoa] = useState(() => pessoaPadraoControle(papel))
  const [projetoId, setProjetoId] = useState('')
  const [status, setStatus] = useState('abertos')
  const [incluirEtapas, setIncluirEtapas] = useState(false)
  const [mostrarConcluidos, setMostrarConcluidos] = useState(false)
  const hoje = hojeSP()
  const filtros = { pessoa, projetoId, status, incluirEtapas, mostrarConcluidos, usuarioId }
  const chaveFiltros = `${pessoa}|${projetoId}|${status}|${incluirEtapas}|${mostrarConcluidos}`
  const saida = useListaComSaida(dados, (depois) => passaControle(depois, dados.projetos, filtros), chaveFiltros)

  const grupos = useMemo(
    () => montarControle(dados.itens, dados.projetos, filtros, pessoas, hoje, saida.saindo),
    [dados.itens, dados.projetos, pessoa, projetoId, status, incluirEtapas, mostrarConcluidos, usuarioId, pessoas, hoje, saida.saindo], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const filtrando = projetoId || status !== 'abertos' || incluirEtapas || mostrarConcluidos
  const limpar = () => { setProjetoId(''); setStatus('abertos'); setIncluirEtapas(false); setMostrarConcluidos(false) }
  const vazio = pessoa === PESSOA_MEUS && !filtrando
    ? {
      titulo: 'Nenhuma tarefa atribuída a você.',
      texto: 'Quando alguém colocar você como responsável por uma tarefa de um projeto ativo, ela aparece aqui.',
      acao: { rotulo: 'Ver as tarefas de todos', onClick: () => setPessoa(PESSOA_TODOS) },
    }
    : filtrando || pessoa !== PESSOA_TODOS
      ? { titulo: 'Nenhuma tarefa com esses filtros.', texto: 'Escolha outra pessoa em “Mostrando” ou limpe os filtros para ver mais.', acao: { rotulo: 'Limpar filtros', onClick: () => { limpar(); setPessoa(PESSOA_TODOS) } } }
      : { titulo: 'Nenhuma tarefa em projetos ativos.', texto: 'As etapas e tarefas são criadas dentro de cada projeto, na Visão Geral.', link: { rotulo: 'Ir para a Visão Geral', to: '/projetos' } }

  return (
    <>
      {/* "Mostrando: Todos ▾" — o seletor de pessoa, em destaque no topo da aba */}
      <div className="pj-mostrando">
        <span className="pj-mostrando-rotulo" aria-hidden="true">Mostrando:</span>
        <div className="pj-mostrando-sel">
          <Select value={pessoa} onChange={setPessoa} ariaLabel="Mostrando as tarefas de"
            options={opcoesPessoas(pessoas, [{ value: PESSOA_TODOS, label: 'Todos' }, { value: PESSOA_MEUS, label: 'Meus itens' }])} />
        </div>
      </div>
      <p className="pj-aba-ajuda">As tarefas de cada pessoa, das mais urgentes para as menos (atrasadas primeiro, depois pelo prazo final).</p>
      <div className="pj-lst-filtros" role="group" aria-label="Filtros da lista por pessoa">
        <div className="pj-lst-filtro">
          <Select value={projetoId} onChange={setProjetoId} ariaLabel="Projeto" options={opcoesProjetos(dados.projetos)} />
        </div>
        <div className="pj-lst-filtro pj-lst-filtro-status">
          <Select value={status} onChange={setStatus} ariaLabel="Status" options={[
            { value: 'abertos', label: 'A fazer e fazendo' },
            { value: 'a_fazer', label: 'A fazer' },
            { value: 'fazendo', label: 'Fazendo' },
          ]} />
        </div>
        <Chave rotulo="Incluir etapas" valor={incluirEtapas} onChange={setIncluirEtapas} />
        <Chave rotulo="Mostrar concluídos" valor={mostrarConcluidos} onChange={setMostrarConcluidos} />
      </div>
      <ListaAgrupada
        rotulo="Tarefas por pessoa"
        dados={dados} perm={perm} pessoas={pessoas} hoje={hoje}
        grupos={grupos}
        cabecalhoGrupo={(g) => (
          <>
            <AvatarPessoa nome={g.nome} vazio={!g.pessoaId} />
            <span className="pj-lg-nome">{g.nome}{g.pessoaId && g.pessoaId === usuarioId ? ' (você)' : ''}</span>
          </>
        )}
        vazio={vazio}
        saida={saida}
        chaveReset={chaveFiltros}
      />
    </>
  )
}

// ── abas por data: "Por prazo final" (modo 'prazo') e "Por data de início"
// (modo 'inicio'). Mesmo componente, mesmos filtros, linha, limites e saída
// adiada; só os textos e o campo de agrupamento mudam.
const TEXTOS_DATA = {
  prazo: {
    ajuda: 'As tarefas pelo prazo final: as atrasadas e as que vencem nos próximos 60 dias.',
    filtros: 'Filtros da lista por prazo final',
    rotulo: 'Tarefas por prazo final',
    vazioFiltro: 'Nenhuma tarefa vence nos próximos 60 dias com esses filtros.',
    vazioTitulo: 'Nenhuma tarefa vence nos próximos 60 dias.',
    vazioTexto: 'Aqui entram as tarefas não concluídas com prazo final até 60 dias à frente (e as atrasadas). Defina o prazo final nas tarefas para acompanhá-las aqui.',
  },
  inicio: {
    ajuda: 'As tarefas pela data de início: as que já deviam ter começado e as que começam a seguir.',
    filtros: 'Filtros da lista por data de início',
    rotulo: 'Tarefas por data de início',
    vazioFiltro: 'Nenhuma tarefa com data de início com esses filtros.',
    vazioTitulo: 'Nenhuma tarefa com data de início.',
    vazioTexto: 'Aqui entram as tarefas não concluídas com data de início: as que começam de hoje em diante e as que já deviam ter começado (ainda “A fazer”). Defina a data de início nas tarefas para planejar o que vem a seguir.',
  },
}

function Alinhamento({ dados, perm, pessoas, modo = 'prazo' }) {
  const [projetoId, setProjetoId] = useState('')
  const [pessoa, setPessoa] = useState(PESSOA_TODOS)
  const hoje = hojeSP()
  const t = TEXTOS_DATA[modo]

  const chaveFiltros = `${projetoId}|${pessoa}`
  // concluir sempre tira o item (concluído não entra nas abas por data)
  const saida = useListaComSaida(dados, (depois) => passaAlinhamento(depois, dados.projetos, { projetoId, pessoa }, hoje, modo), chaveFiltros)

  const grupos = useMemo(
    () => montarAlinhamento(dados.itens, dados.projetos, { projetoId, pessoa }, hoje, saida.saindo, modo),
    [dados.itens, dados.projetos, projetoId, pessoa, hoje, saida.saindo, modo],
  )

  const comData = grupos.filter(g => !g.semData)
  const filtrando = projetoId || pessoa !== PESSOA_TODOS
  const vazio = filtrando
    ? { titulo: t.vazioFiltro, texto: 'Mude o projeto ou o responsável para ver mais.', acao: { rotulo: 'Limpar filtros', onClick: () => { setProjetoId(''); setPessoa(PESSOA_TODOS) } } }
    : { titulo: t.vazioTitulo, texto: t.vazioTexto }

  return (
    <>
      <p className="pj-aba-ajuda">{t.ajuda}</p>
      <div className="pj-lst-filtros" role="group" aria-label={t.filtros}>
        <div className="pj-lst-filtro">
          <Select value={projetoId} onChange={setProjetoId} ariaLabel="Projeto" options={opcoesProjetos(dados.projetos)} />
        </div>
        <div className="pj-lst-filtro pj-lst-filtro-pessoa">
          <Select value={pessoa} onChange={setPessoa} ariaLabel="Responsável"
            options={opcoesPessoas(pessoas, [{ value: PESSOA_TODOS, label: 'Todos os responsáveis' }])} />
        </div>
      </div>
      <ListaAgrupada
        rotulo={t.rotulo}
        dados={dados} perm={perm} pessoas={pessoas} hoje={hoje}
        grupos={grupos}
        semItens={comData.length === 0}
        mostrarResponsavel
        colunaData={modo === 'inicio' ? 'inicio' : 'prazo'}
        cabecalhoGrupo={(g) => (
          <>
            <span className={`pj-lg-icone${g.alerta ? ' pj-lg-icone-alerta' : ''}`} aria-hidden="true">
              {g.alerta ? <IconAlert /> : g.semData ? <IconCalendar /> : <IconClock />}
            </span>
            <span className="pj-lg-nome">{g.rotulo}</span>
          </>
        )}
        vazio={vazio}
        saida={saida}
        chaveReset={chaveFiltros}
      />
    </>
  )
}

// ── saída adiada de uma lista ──
// passa(itemDepois): o item com os campos novos continua nesta lista?
// Mudar um filtro ou sair da tela cancela as esperas. Nada fica preso: a
// gravação já foi feita, e a lista é montada pelo estado real.
function useListaComSaida(dados, passa, chaveFiltros) {
  const [saindo, setSaindo] = useState(() => new Map())
  const [anuncio, setAnuncio] = useState('')
  const ctl = useRef(null)
  if (!ctl.current) ctl.current = criarSaidaAdiada({ aoMudar: setSaindo })
  const passaRef = useRef(passa)
  passaRef.current = passa

  useEffect(() => { ctl.current.limpar() }, [chaveFiltros])
  useEffect(() => () => ctl.current.limpar(true), [])

  const base = { saida: ctl.current, atualizar: dados.atualizar, anunciar: setAnuncio }
  return {
    saindo,
    anuncio,
    atualizar: (item, campos) => atualizarComSaida({ ...base, passa: (d) => passaRef.current(d) }, item, campos),
    desfazer: (item) => desfazerSaida(base, item),
    excluir: async (item) => {
      const ok = await dados.excluir(item.id)
      if (ok) ctl.current.remover(item.id)
      return ok
    },
  }
}

// ── chave (liga/desliga) com alvo de 44 px ──
function Chave({ rotulo, valor, onChange }) {
  return (
    <label className="pj-chave">
      <input type="checkbox" role="switch" checked={valor} onChange={(e) => onChange(e.target.checked)} />
      <span className="pj-chave-trilho" aria-hidden="true"><span /></span>
      <span>{rotulo}</span>
    </label>
  )
}

// ── lista em grupos recolhíveis, com as linhas da tabela do projeto ──
//   grupos: [{ chave, itens: [item], recolhido? }] — montados ao vivo
//   semItens: força o estado vazio mesmo com grupos (ex.: só "Sem prazo")
//   saida: useListaComSaida (gravações da linha, "Desfazer", anúncio)
function ListaAgrupada({ rotulo, dados, perm, pessoas, hoje, grupos, cabecalhoGrupo, vazio, chaveReset, saida, mostrarResponsavel = false, semItens, colunaData = 'prazo' }) {
  const [limite, setLimite] = useState(POR_VEZ)
  const [abertos, setAbertos] = useState(() => new Map()) // chave → aberto (sobrepõe o padrão)
  const [reset, setReset] = useState(chaveReset)
  if (reset !== chaveReset) { setReset(chaveReset); setLimite(POR_VEZ) }

  const porId = useMemo(() => new Map(dados.itens.map(i => [i.id, i])), [dados.itens])
  const horas = useMemo(() => horasPorItem(dados.itens), [dados.itens])
  const nomes = useMemo(() => new Map(pessoas.map(p => [p.id, nomePessoa(p)])), [pessoas])

  // grupos vazios somem; a contagem é sempre o que está na lista
  const vivos = grupos.filter(g => g.itens.length > 0)
  const aberto = (g) => grupoAberto(g, abertos)
  const { grupos: visiveis, ocultos } = limitarGrupos(vivos.map(g => ({ ...g, total: g.itens.length, itens: aberto(g) ? g.itens : [] })), limite)
  const alternar = (g) => setAbertos(m => new Map(m).set(g.chave, !aberto(g)))

  let corpo
  if (dados.estado === 'carregando') {
    corpo = <Esqueleto />
  } else if (dados.estado === 'erro') {
    corpo = (
      <LinhaAviso>
        <span className="pj-tb-vazio-titulo">Não foi possível carregar os itens.</span>
        <span>Confira a conexão e tente de novo.</span>
        <button type="button" className="btn-cancel pj-lst-acao" onClick={dados.recarregar}>Tentar de novo</button>
      </LinhaAviso>
    )
  } else {
    const nada = vivos.length === 0 || semItens
    corpo = (
      <>
        {nada && (
          <LinhaAviso>
            <span className="pj-tb-vazio-titulo">{vazio.titulo}</span>
            {vazio.texto && <span>{vazio.texto}</span>}
            {vazio.acao && <button type="button" className="btn-cancel pj-lst-acao" onClick={vazio.acao.onClick}>{vazio.acao.rotulo}</button>}
            {vazio.link && <Link to={vazio.link.to} className="btn-cancel pj-lst-acao">{vazio.link.rotulo}</Link>}
          </LinhaAviso>
        )}
        {visiveis.map((g) => {
          const ab = aberto(g)
          const idGrupo = `pj-lg-${g.chave}`
          return (
            <Fragment key={g.chave}>
              <div role="row" className={`pj-tr pj-lg-cab pj-lg-${g.chave}${g.alerta ? ' pj-lg-alerta' : ''}`}>
                <div role="cell" className="pj-td pj-lg-celula">
                  <button type="button" className="pj-lg-botao" aria-expanded={ab} aria-controls={idGrupo} onClick={() => alternar(g)}>
                    {ab ? <IconChevronDown className="pj-lg-seta" /> : <IconChevronRight className="pj-lg-seta" />}
                    {cabecalhoGrupo(g)}
                    <span className="pj-lg-contagem">{g.total}<span className="pj-sr"> {g.total === 1 ? 'item' : 'itens'}</span></span>
                  </button>
                </div>
              </div>
              <div role="rowgroup" id={idGrupo} hidden={!ab || undefined}>
                {g.itens.map((item) => {
                  const projeto = dados.projetos.get(item.projeto_id)
                  const s = saida.saindo.get(item.id)
                  return (
                    <ItemLinha
                      key={item.id}
                      item={item}
                      href={`/projetos/${item.projeto_id}/itens/${item.id}`}
                      horas={horas.get(item.id)}
                      pi={permissoesItem(perm, item.nivel)}
                      hoje={hoje}
                      pessoas={pessoas}
                      itens={dados.itens}
                      contexto={contextoDoItem(item, porId, projeto)}
                      contextoEstreito={mostrarResponsavel ? (item.responsavel_id ? (nomes.get(item.responsavel_id) || 'Pessoa removida') : 'Sem responsável') : undefined}
                      colunaData={colunaData}
                      aviso={s ? { texto: s.texto, onDesfazer: () => saida.desfazer(item) } : undefined}
                      sumindo={s?.fase === 'sumindo'}
                      acoes={{
                        atualizar: (campos) => saida.atualizar(item, campos),
                        excluir: () => saida.excluir(item),
                        mover: () => {},
                        adicionarFilho: null,
                      }}
                    />
                  )
                })}
              </div>
            </Fragment>
          )
        })}
        {ocultos > 0 && (
          <LinhaAviso compacta>
            <button type="button" className="btn-cancel pj-lst-acao" onClick={() => setLimite(l => l + POR_VEZ)}>
              Ver mais ({ocultos} {ocultos === 1 ? 'item' : 'itens'})
            </button>
          </LinhaAviso>
        )}
      </>
    )
  }

  return (
    <div className="pj-tb-quadro pj-tb-cartao pj-lst-quadro">
      <div className="pj-tb-rolagem">
        <div className="pj-sr" role="status" aria-live="polite">{saida.anuncio}</div>
        <div role="table" className={`pj-tb${colunaData === 'inicio' ? ' pj-tb-inicio' : ''}`} aria-label={rotulo} aria-busy={dados.estado === 'carregando' || dados.atualizando || undefined}>
          <div role="rowgroup" className="pj-tb-cab">
            <div role="row" className="pj-tr pj-tr-cab">
              <div role="columnheader" className="pj-th pj-td-nome">Nome</div>
              <div role="columnheader" className="pj-th pj-td-resp">Responsável</div>
              <div role="columnheader" className="pj-th pj-td-status">Status</div>
              <div role="columnheader" className="pj-th pj-td-prazo">{colunaData === 'inicio' ? 'Início' : 'Prazo'}</div>
              <div role="columnheader" className="pj-th pj-td-horas"><span title="Horas trabalhadas / estimadas">Horas <span className="pj-th-sub">trab. / est.</span></span></div>
              <div role="columnheader" className="pj-th pj-td-acoes"><span className="pj-sr">Ações</span></div>
            </div>
          </div>
          <div role="rowgroup" className="pj-tb-corpo">{corpo}</div>
        </div>
      </div>
    </div>
  )
}

function LinhaAviso({ children, compacta = false }) {
  return (
    <div role="row" className="pj-tr pj-tr-aviso">
      <div role="cell" className={`pj-td pj-td-aviso${compacta ? ' pj-td-aviso-compacta' : ''}`}>{children}</div>
    </div>
  )
}

// carregando: linhas cinza no lugar das de verdade (sem pular quando chegam)
function Esqueleto() {
  return (
    <>
      {[0, 1, 2, 3, 4, 5].map(i => (
        <div role="row" className="pj-tr pj-esq-linha" key={i} aria-hidden="true">
          <div role="cell" className="pj-td pj-td-nome"><span className="pj-esq pj-esq-circulo" /><span className="pj-esq pj-esq-nome" style={{ width: `${48 + ((i * 17) % 35)}%` }} /></div>
          <div role="cell" className="pj-td pj-td-resp"><span className="pj-esq pj-esq-curta" /></div>
          <div role="cell" className="pj-td pj-td-status"><span className="pj-esq pj-esq-curta" /></div>
          <div role="cell" className="pj-td pj-td-prazo"><span className="pj-esq pj-esq-curta" /></div>
          <div role="cell" className="pj-td pj-td-horas"><span className="pj-esq pj-esq-mini" /></div>
          <div role="cell" className="pj-td pj-td-acoes" />
        </div>
      ))}
      <div role="row" className="pj-sr"><div role="cell">Carregando itens…</div></div>
    </>
  )
}
