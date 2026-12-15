import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useToast } from '../contexts/ToastContext.jsx'
import { supabase, supabaseReady, fetchAllRows } from '../services/supabaseClient.js'
import { useSomenteLeitura } from '../components/BloqueioPlano.jsx'
import PageHeader, { PageContainer } from '../components/PageHeader.jsx'
import Select from '../components/Select.jsx'
import { useEquipe, nomePessoa } from '../components/SeletorPessoa.jsx'
import { IconAlert, IconChevronDown, IconChevronLeft, IconChevronRight, IconClose, IconPlus, IconSearch } from '../components/Icons.jsx'
import useItensEscritorio from '../components/projetos/useItensEscritorio.js'
import {
  SITUACOES, STATUS_ITEM, PESSOA_TODOS, PESSOA_SEM, permissoesProjeto, hojeSP, fmtData, itemAtrasado,
  opcoesSituacaoLista, contextoDoItem,
} from '../utils/projetos.js'
import {
  SELECT_PROJETO_CRONOGRAMA, MOSTRAR_TAREFAS_PADRAO, mostraLinkTodasAsTarefas, ZOOMS, ZOOM_PADRAO, CORES_STATUS, LEGENDA_STATUS, SITUACAO_PADRAO_CRONOGRAMA,
  diaDoIso, intervaloEixo, totalDias, pxDiaPara, posicaoX, marcasEixo, itensDoCronograma, projetosDoCronograma,
  linhasCronograma, agruparPontos, fatiasStatus, rotuloPonto, rotuloGrupo, rotuloStatus, tipoDoItem, dentroDe,
  nomeResponsavel,
} from '../utils/cronograma.js'
import '../components/estilosCompartilhados.css'
import './Projetos.css'
import './ProjetosCronograma.css'

// Cronograma da carteira (/projetos/cronograma) — SÓ VISUALIZAÇÃO.
// Uma linha por projeto; cada etapa (e, com "Mostrar tarefas", cada tarefa)
// é um ponto no dia do prazo. A lógica fica em utils/cronograma.js; "atrasado"
// e "sem prazo" são as mesmas regras de "Todas as tarefas" (utils/projetos.js).
//
// Dados: os itens vêm de useItensEscritorio (a fonte de "Todas as tarefas",
// paginada), na situação escolhida no filtro; os projetos (nome, situação e
// datas, para a linha cinza e para listar projeto sem item) numa consulta
// própria, também paginada. Nenhum R$: nada de projeto_financeiro nem de
// colunas de valor, para nenhum papel. Arquivado só o master recebe (RLS da
// 063) e só ele tem o filtro "Arquivados".

const PAGINA_PROJETOS = 500
const SEM_PRAZO_POR_VEZ = 100
const reduzMovimento = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const celular = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 600px)').matches

// projetos do escritório (todas as situações que o papel recebe), sem R$
function useProjetosCronograma(empresaId) {
  const [lista, setLista] = useState([])
  const [estado, setEstado] = useState('carregando')
  const pedido = useRef(0)
  const carregar = useCallback(async () => {
    const meu = ++pedido.current
    if (!supabaseReady || !empresaId) { setLista([]); setEstado('pronto'); return }
    setEstado(e => (e === 'pronto' ? 'pronto' : 'carregando'))
    const { data, error } = await fetchAllRows(() => supabase
      .from('projetos')
      .select(SELECT_PROJETO_CRONOGRAMA)
      .eq('empresa_id', empresaId)
      .order('id'), PAGINA_PROJETOS)
    if (meu !== pedido.current) return
    if (error) { setEstado('erro'); return }
    setLista(data || [])
    setEstado('pronto')
  }, [empresaId])
  useEffect(() => { carregar() }, [carregar])
  return { lista, estado, recarregar: carregar }
}

export default function ProjetosCronograma() {
  const { user, activeEmpresaId, impersonatedEmpresaId } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const somenteLeitura = useSomenteLeitura()
  const perm = permissoesProjeto({ papel: user?.role, somenteLeitura, outroEscritorio: !!impersonatedEmpresaId })
  const { pessoas } = useEquipe(activeEmpresaId)

  const [busca, setBusca] = useState('')
  const [situacao, setSituacao] = useState(SITUACAO_PADRAO_CRONOGRAMA)
  const [pessoa, setPessoa] = useState(PESSOA_TODOS)
  const [mostrarTarefas, setMostrarTarefas] = useState(MOSTRAR_TAREFAS_PADRAO)
  const [zoom, setZoom] = useState(ZOOM_PADRAO)

  // arquivado só para o master (a opção nem aparece para os outros)
  const situacaoCarga = situacao === 'arquivado' && !perm.verArquivados ? SITUACAO_PADRAO_CRONOGRAMA : situacao
  const dados = useItensEscritorio(activeEmpresaId, toast, { situacao: situacaoCarga })
  const proj = useProjetosCronograma(activeEmpresaId)
  const hoje = hojeSP()

  const projetosPorId = useMemo(() => new Map(proj.lista.map(p => [p.id, p])), [proj.lista])
  const escopo = useMemo(
    () => itensDoCronograma(dados.itens, projetosPorId, { situacao: situacaoCarga, verArquivados: perm.verArquivados, mostrarTarefas, pessoa }),
    [dados.itens, projetosPorId, situacaoCarga, perm.verArquivados, mostrarTarefas, pessoa],
  )
  const projetosFiltrados = useMemo(
    () => projetosDoCronograma(proj.lista, { situacao: situacaoCarga, verArquivados: perm.verArquivados, busca }),
    [proj.lista, situacaoCarga, perm.verArquivados, busca],
  )
  const linhas = useMemo(
    () => linhasCronograma(projetosFiltrados, escopo, { hoje, soComItens: pessoa !== PESSOA_TODOS }),
    [projetosFiltrados, escopo, hoje, pessoa],
  )
  const semPrazo = useMemo(() => linhas.flatMap(l => l.semPrazo), [linhas])
  const itensPorId = useMemo(() => new Map(dados.itens.map(i => [i.id, i])), [dados.itens])
  const nomes = useMemo(() => new Map(pessoas.map(p => [p.id, nomePessoa(p)])), [pessoas])

  const opcoesPessoa = [
    { value: PESSOA_TODOS, label: 'Todos os responsáveis' },
    ...pessoas.map(p => ({ value: p.id, label: nomePessoa(p) })),
    { value: PESSOA_SEM, label: 'Sem responsável' },
  ]
  const limparFiltros = () => { setBusca(''); setSituacao('abertos'); setPessoa(PESSOA_TODOS) }
  const recarregar = () => { dados.recarregar(); proj.recarregar() }

  const carregando = dados.estado === 'carregando' || proj.estado === 'carregando'
  const erro = dados.estado === 'erro' || proj.estado === 'erro'

  let corpo
  if (erro) {
    corpo = (
      <div className="pj-vazio cr-aviso" role="alert">
        <p className="pj-vazio-titulo">Não foi possível carregar o cronograma.</p>
        <p>Confira a conexão e tente de novo.</p>
        <button type="button" className="btn-cancel cr-aviso-acao" onClick={recarregar}>Tentar de novo</button>
      </div>
    )
  } else if (carregando) {
    corpo = <Esqueleto />
  } else if (proj.lista.length === 0) {
    corpo = (
      <div className="pj-vazio cr-aviso">
        <p className="pj-vazio-titulo">Nenhum projeto ainda.</p>
        <p>{perm.criarProjeto
          ? 'Crie o primeiro projeto e preencha os prazos das etapas para vê-los aqui, numa linha do tempo.'
          : 'Quando o escritório criar um projeto, os prazos das etapas aparecem aqui, numa linha do tempo.'}</p>
        {perm.criarProjeto && (
          <button type="button" className="btn-primary cr-aviso-acao" onClick={() => navigate('/projetos?novo=1')}><IconPlus /> Novo projeto</button>
        )}
      </div>
    )
  } else if (linhas.length === 0) {
    corpo = (
      <div className="pj-vazio cr-aviso">
        <p className="pj-vazio-titulo">Nenhum projeto encontrado.</p>
        <p>Nenhum projeto com essa busca, situação ou responsável.</p>
        <button type="button" className="btn-cancel cr-aviso-acao" onClick={limparFiltros}>Limpar filtros</button>
      </div>
    )
  } else {
    corpo = (
      <LinhaDoTempo
        linhas={linhas} zoom={zoom} setZoom={setZoom} hoje={hoje}
        itensPorId={itensPorId} nomes={nomes}
      />
    )
  }

  return (
    <PageContainer className="pj-pagina cr-pagina">
      <PageHeader
        titulo="Cronograma"
        descricao="Os prazos de todos os projetos numa linha do tempo: onde cada um está, o que está atrasado e onde os prazos se acumulam."
      />

      <div className="cr-filtros" role="group" aria-label="Filtros do cronograma">
        <div className="pj-busca cr-busca">
          <IconSearch className="pj-busca-icone" />
          <input
            className="pj-busca-input"
            placeholder="Buscar projeto…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Buscar projeto"
          />
          {busca && (
            <button type="button" className="pj-busca-limpar cr-busca-limpar" onClick={() => setBusca('')} aria-label="Limpar busca"><IconClose /></button>
          )}
        </div>
        <div className="pj-filtro cr-filtro">
          <span className="pj-filtro-rotulo" aria-hidden="true">Situação</span>
          <Select value={situacao} onChange={setSituacao} options={opcoesSituacaoLista(perm.verArquivados)} ariaLabel="Situação" />
        </div>
        <div className="cr-filtro cr-filtro-pessoa">
          <Select value={pessoa} onChange={setPessoa} options={opcoesPessoa} ariaLabel="Responsável" />
        </div>
        <Chave rotulo="Mostrar tarefas" ligada={mostrarTarefas} onChange={setMostrarTarefas} />
      </div>

      {corpo}

      {!carregando && !erro && linhas.length > 0 && (
        <SemPrazo itens={semPrazo} mostrarTarefas={mostrarTarefas} comLink={mostraLinkTodasAsTarefas(situacaoCarga)} itensPorId={itensPorId} projetosPorId={projetosPorId} nomes={nomes} />
      )}
    </PageContainer>
  )
}

// ── linha do tempo ──
function LinhaDoTempo({ linhas, zoom, setZoom, hoje, itensPorId, nomes }) {
  const rolagemRef = useRef(null)
  const [medidas, setMedidas] = useState({ nome: 0, visivel: 0 })
  const [aberto, setAberto] = useState(null) // { projetoId, chave }
  const pontos = useRef(new Map()) // chave do grupo → botão
  const centro = useRef(null) // dia (número) no centro da área visível
  const iniciou = useRef(false)

  // largura visível da linha do tempo (muda o px por dia e o agrupamento)
  useLayoutEffect(() => {
    const el = rolagemRef.current
    if (!el) return undefined
    const medir = () => {
      const nome = el.querySelector('.cr-nome')?.offsetWidth || 0
      setMedidas(m => (m.nome === nome && m.visivel === el.clientWidth - nome ? m : { nome, visivel: Math.max(0, el.clientWidth - nome) }))
    }
    medir()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const datas = useMemo(() => linhas.flatMap(l => [l.barra?.de, l.barra?.ate, ...l.pontos.map(i => i.prazo)]), [linhas])
  const { inicio, fim } = useMemo(() => intervaloEixo(datas, zoom, hoje), [datas, zoom, hoje])
  const dias = totalDias(inicio, fim)
  const pxDia = pxDiaPara(zoom, medidas.visivel, dias)
  const largura = Math.round(dias * pxDia)
  const marcas = useMemo(() => marcasEixo(inicio, fim, zoom, pxDia), [inicio, fim, zoom, pxDia])
  const xHoje = posicaoX(hoje, inicio, pxDia)
  const grupos = useMemo(
    () => new Map(linhas.map(l => [l.projeto.id, agruparPontos(l.pontos, { inicio, pxDia, hoje })])),
    [linhas, inicio, pxDia, hoje],
  )

  // o cartão aberto continua existindo? (filtro, zoom ou largura podem desfazer o grupo)
  const grupoAberto = aberto ? (grupos.get(aberto.projetoId) || []).find(g => g.chave === aberto.chave) : null
  useEffect(() => { if (aberto && !grupoAberto) setAberto(null) }, [aberto, grupoAberto])

  const rolarPara = useCallback((x, suave) => {
    const el = rolagemRef.current
    if (!el) return
    const left = Math.max(0, x - medidas.visivel / 2)
    if (suave && !reduzMovimento() && el.scrollTo) el.scrollTo({ left, behavior: 'smooth' })
    else el.scrollLeft = left
  }, [medidas.visivel])

  // 1ª vez: hoje no centro; depois (zoom, filtro, largura): mantém a data do centro
  useLayoutEffect(() => {
    if (!medidas.visivel) return
    if (!iniciou.current) { iniciou.current = true; rolarPara(xHoje, false); return }
    if (centro.current != null) rolarPara((centro.current - diaDoIso(inicio)) * pxDia, false)
  }, [inicio, pxDia, medidas.visivel]) // eslint-disable-line react-hooks/exhaustive-deps

  const aoRolar = () => {
    const el = rolagemRef.current
    if (el && pxDia) centro.current = diaDoIso(inicio) + (el.scrollLeft + medidas.visivel / 2) / pxDia
  }

  const fechar = useCallback((comoFechou) => {
    const botao = aberto ? pontos.current.get(aberto.chave) : null
    setAberto(null)
    if (!botao) return
    if (comoFechou === 'esc') botao.focus({ preventScroll: true })
    else if (comoFechou === 'fora') {
      // clique fora num lugar sem foco: o foco volta ao ponto
      setTimeout(() => {
        const ativo = document.activeElement
        if (!ativo || ativo === document.body) botao.focus({ preventScroll: true })
      }, 0)
    }
  }, [aberto])

  return (
    <section className="cr-quadro" aria-label="Linha do tempo dos projetos">
      <div className="cr-barra-topo">
        <ul className="cr-legenda" aria-label="Legenda">
          {LEGENDA_STATUS.map(l => (
            <li key={l.status}><span className="cr-leg-ponto" style={{ background: CORES_STATUS[l.status] }} aria-hidden="true" />{l.rotulo}</li>
          ))}
          <li><span className="cr-leg-ponto cr-leg-atraso" aria-hidden="true" />Em atraso</li>
          <li><span className="cr-leg-hoje" aria-hidden="true" />Hoje</li>
        </ul>
        <div className="cr-controles">
          <div className="cr-zoom" role="group" aria-label="Escala da linha do tempo">
            {Object.entries(ZOOMS).map(([chave, z]) => (
              <button key={chave} type="button" className="cr-zoom-botao" aria-pressed={zoom === chave} onClick={() => setZoom(chave)}>{z.rotulo}</button>
            ))}
          </div>
          <button type="button" className="btn-cancel cr-hoje-botao" onClick={() => rolarPara(xHoje, true)}>Hoje</button>
        </div>
      </div>

      <div className="cr-rolagem" ref={rolagemRef} onScroll={aoRolar}>
        <div className="cr-conteudo" style={{ '--cr-largura': `${largura}px` }}>
          <div className="cr-cab" aria-hidden="true">
            <div className="cr-nome cr-nome-cab">Projeto</div>
            <div className="cr-eixo">
              {marcas.map(m => (
                <div key={m.chave} className="cr-marca" style={{ left: m.x, width: m.largura }} title={m.longo}>
                  <span>{m.rotulo}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="cr-grade" aria-hidden="true">
            {marcas.map(m => <span key={m.chave} className="cr-grade-linha" style={{ left: m.x }} />)}
            <span className="cr-hoje" style={{ left: xHoje }} />
          </div>

          <ul className="cr-linhas">
            {linhas.map(l => (
              <LinhaProjeto
                key={l.projeto.id}
                linha={l}
                grupos={grupos.get(l.projeto.id) || []}
                inicio={inicio} pxDia={pxDia} hoje={hoje}
                aberto={aberto?.projetoId === l.projeto.id ? aberto.chave : null}
                abrir={(chave) => setAberto(a => (a && a.chave === chave ? null : { projetoId: l.projeto.id, chave }))}
                fechar={fechar}
                pontos={pontos}
                itensPorId={itensPorId} nomes={nomes}
              />
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function LinhaProjeto({ linha, grupos, inicio, pxDia, hoje, aberto, abrir, fechar, pontos, itensPorId, nomes }) {
  const { projeto, barra } = linha
  const sit = SITUACOES[projeto.situacao]
  const idNome = `cr-proj-${projeto.id}`
  return (
    <li className="cr-linha">
      <div className="cr-nome">
        <Link id={idNome} to={`/projetos/${projeto.id}`} className="cr-nome-link" title={projeto.nome}>{projeto.nome}</Link>
        <span className="cr-nome-sub">
          {projeto.situacao !== 'ativo' && sit && <span className={`cr-situacao cr-situacao-${sit.cor}`}>{sit.rotulo}</span>}
          {linha.pontos.length === 0 && <span className="cr-dica">Nenhum prazo preenchido</span>}
        </span>
      </div>
      <div className="cr-trilho">
        {barra && (
          <span
            className="cr-barra"
            style={{ left: posicaoX(barra.de, inicio, pxDia) - pxDia / 2, width: Math.max(totalDias(barra.de, barra.ate) * pxDia, 4) }}
            title={`${fmtData(barra.de)} a ${fmtData(barra.ate)}`}
            aria-hidden="true"
          />
        )}
        {grupos.length > 0 && (
          <ul className="cr-pontos" aria-label={`Prazos de ${projeto.nome}`}>
            {grupos.map(g => (
              <Ponto key={g.chave} grupo={g} hoje={hoje} aberto={aberto === g.chave}
                abrir={() => abrir(g.chave)} fechar={fechar} pontos={pontos} itensPorId={itensPorId} nomes={nomes} />
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

function Ponto({ grupo, hoje, aberto, abrir, fechar, pontos, itensPorId, nomes }) {
  const multi = grupo.itens.length > 1
  const item = grupo.itens[0]
  const idCartao = `cr-cartao-${grupo.chave.replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 80)
  const botaoRef = useRef(null)
  useEffect(() => {
    const mapa = pontos.current
    mapa.set(grupo.chave, botaoRef.current)
    return () => { if (mapa.get(grupo.chave) === botaoRef.current) mapa.delete(grupo.chave) }
  }, [grupo.chave, pontos])
  const atrasado = multi ? grupo.atrasados > 0 : itemAtrasado(item, hoje)
  return (
    <li className="cr-ponto-li" style={{ left: grupo.x }}>
      <button
        ref={botaoRef}
        type="button"
        className={`cr-ponto${multi ? ' cr-ponto-grupo' : ''}${atrasado ? ' cr-ponto-atrasado' : ''}`}
        aria-label={multi ? rotuloGrupo(grupo) : rotuloPonto(item, hoje)}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        aria-controls={aberto ? idCartao : undefined}
        onClick={abrir}
      >
        <span className="cr-ponto-marca" style={{ background: multi ? fatiasStatus(grupo.porStatus) : CORES_STATUS[item.status] || CORES_STATUS.a_fazer }}>
          {multi && <span className="cr-ponto-num">{grupo.itens.length}</span>}
        </span>
      </button>
      {aberto && (
        <Cartao id={idCartao} grupo={grupo} hoje={hoje} botaoRef={botaoRef} fechar={fechar} itensPorId={itensPorId} nomes={nomes} />
      )}
    </li>
  )
}

// ── cartão do ponto (não modal: não prende o foco) ──
function Cartao({ id, grupo, hoje, botaoRef, fechar, itensPorId, nomes }) {
  const ref = useRef(null)
  const [indice, setIndice] = useState(0)
  const [pos, setPos] = useState(null)
  const [painel, setPainel] = useState(celular)
  const n = grupo.itens.length
  const item = grupo.itens[Math.min(indice, n - 1)]
  const atrasado = itemAtrasado(item, hoje)
  const st = STATUS_ITEM[item.status] || STATUS_ITEM.a_fazer

  // perto do ponto (desktop); no celular, painel embaixo (só CSS)
  const posicionar = useCallback(() => {
    const botao = botaoRef.current
    const el = ref.current
    if (!botao || !el) return
    const emPainel = celular()
    setPainel(emPainel)
    if (emPainel) { setPos(null); return }
    const r = botao.getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)
    let top = r.bottom - 4
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h + 4)
    setPos({ left: Math.round(left), top: Math.round(top) })
  }, [botaoRef])

  useLayoutEffect(() => { posicionar() }, [posicionar, indice])
  useEffect(() => {
    let quadro = 0
    const agendar = () => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(posicionar) }
    window.addEventListener('resize', agendar)
    window.addEventListener('scroll', agendar, true)
    return () => { cancelAnimationFrame(quadro); window.removeEventListener('resize', agendar); window.removeEventListener('scroll', agendar, true) }
  }, [posicionar])

  // abre com o foco no cartão (Shift+Tab volta ao ponto; nada fica preso)
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [])

  // Esc fecha e devolve o foco; clique fora fecha
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); fechar('esc') } }
    const fora = (e) => {
      if (ref.current?.contains(e.target) || botaoRef.current?.contains(e.target)) return
      fechar('fora')
    }
    document.addEventListener('keydown', tecla)
    document.addEventListener('pointerdown', fora, true)
    return () => { document.removeEventListener('keydown', tecla); document.removeEventListener('pointerdown', fora, true) }
  }, [fechar, botaoRef])

  // o foco saiu do cartão para outro lugar (Tab): fecha, sem puxar o foco de volta
  const aoSairFoco = (e) => {
    const destino = e.relatedTarget
    if (!destino || ref.current?.contains(destino) || destino === botaoRef.current) return
    fechar('foco')
  }

  return (
    <div
      ref={ref}
      id={id}
      className={`cr-cartao${painel ? ' cr-cartao-painel' : ''}`}
      style={painel ? undefined : pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${id}-nome`}
      tabIndex={-1}
      onBlur={aoSairFoco}
    >
      <div className="cr-cartao-topo">
        <span className="cr-cartao-tipo">{tipoDoItem(item)}</span>
        <span className={`pill pill-${st.cor} cr-cartao-pill`}><span className="dot" />{rotuloStatus(item.status)}</span>
        {atrasado && <span className="cr-cartao-atraso"><IconAlert aria-hidden="true" />Em atraso</span>}
        <button type="button" className="cr-cartao-fechar" aria-label="Fechar" onClick={() => fechar('esc')}><IconClose /></button>
      </div>
      <p className="cr-cartao-nome" id={`${id}-nome`}>{item.nome}</p>
      <ul className="cr-cartao-dados">
        <li>{nomeResponsavel(item, nomes)}</li>
        <li>Prazo: {fmtData(item.prazo)}</li>
        <li>{item.nivel === 1 ? dentroDe(item, itensPorId) : `Dentro de ${dentroDe(item, itensPorId)}`}</li>
      </ul>
      <div className="cr-cartao-rodape">
        {n > 1 && (
          <div className="cr-cartao-nav">
            <button type="button" className="cr-cartao-seta" aria-label="Item anterior" disabled={indice === 0} onClick={() => setIndice(i => Math.max(0, i - 1))}><IconChevronLeft /></button>
            <span className="cr-cartao-pos" aria-live="polite">{indice + 1} de {n}</span>
            <button type="button" className="cr-cartao-seta" aria-label="Próximo item" disabled={indice >= n - 1} onClick={() => setIndice(i => Math.min(n - 1, i + 1))}><IconChevronRight /></button>
          </div>
        )}
        <Link className="cr-cartao-abrir" to={`/projetos/${item.projeto_id}/itens/${item.id}`}>Abrir →</Link>
      </div>
    </div>
  )
}

// ── "Sem prazo" (recolhida), no mesmo escopo do que está na tela ──
function SemPrazo({ itens, mostrarTarefas, comLink, itensPorId, projetosPorId, nomes }) {
  const [aberta, setAberta] = useState(false)
  const [limite, setLimite] = useState(SEM_PRAZO_POR_VEZ)
  const visiveis = itens.slice(0, limite)
  const resto = itens.length - visiveis.length
  return (
    <section className="cr-semprazo" aria-labelledby="cr-semprazo-titulo">
      <button type="button" className="cr-semprazo-botao" aria-expanded={aberta} aria-controls="cr-semprazo-lista" onClick={() => setAberta(a => !a)}>
        {aberta ? <IconChevronDown className="cr-semprazo-seta" /> : <IconChevronRight className="cr-semprazo-seta" />}
        <span id="cr-semprazo-titulo" className="cr-semprazo-titulo">Sem prazo</span>
        <span className="cr-semprazo-contagem">{itens.length}<span className="pj-sr"> {itens.length === 1 ? (mostrarTarefas ? 'item' : 'etapa') : (mostrarTarefas ? 'itens' : 'etapas')}</span></span>
      </button>
      <div id="cr-semprazo-lista" hidden={!aberta || undefined}>
        {itens.length === 0 ? (
          <p className="cr-semprazo-vazio">{mostrarTarefas ? 'Todas as etapas e tarefas mostradas têm prazo.' : 'Todas as etapas mostradas têm prazo.'}</p>
        ) : (
          <ul className="cr-semprazo-lista">
            {visiveis.map(i => (
              <li key={i.id}>
                <Link to={`/projetos/${i.projeto_id}/itens/${i.id}`} className="cr-semprazo-item">
                  <span className="cr-semprazo-nome"><span className="cr-semprazo-tipo">{tipoDoItem(i)}</span>{i.nome}</span>
                  <span className="cr-semprazo-contexto">{contextoDoItem(i, itensPorId, projetosPorId.get(i.projeto_id))} · {nomeResponsavel(i, nomes)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {(resto > 0 || comLink) && (
        <div className="cr-semprazo-rodape">
          {resto > 0 && (
            <button type="button" className="btn-cancel cr-aviso-acao" onClick={() => setLimite(l => l + SEM_PRAZO_POR_VEZ)}>Ver mais ({resto})</button>
          )}
          {comLink && <Link to="/projetos/tarefas?aba=alinhamento" className="cr-semprazo-link">Ver todos em Todas as tarefas</Link>}
        </div>
        )}
      </div>
    </section>
  )
}

// ── chave liga/desliga (mesmo desenho de "Todas as tarefas") ──
function Chave({ rotulo, ligada, onChange }) {
  return (
    <label className="pj-chave">
      <input type="checkbox" role="switch" checked={ligada} onChange={(e) => onChange(e.target.checked)} />
      <span className="pj-chave-trilho" aria-hidden="true"><span /></span>
      <span>{rotulo}</span>
    </label>
  )
}

// carregando: linhas cinza com a mesma altura das de verdade
function Esqueleto() {
  return (
    <section className="cr-quadro" aria-busy="true" aria-label="Carregando o cronograma">
      <div className="cr-barra-topo"><span className="pj-esq cr-esq-legenda" /></div>
      <ul className="cr-esq-linhas" aria-hidden="true">
        {[0, 1, 2, 3, 4].map(i => (
          <li key={i} className="cr-esq-linha">
            <span className="cr-esq-nome"><span className="pj-esq" style={{ width: `${50 + ((i * 17) % 40)}%` }} /></span>
            <span className="cr-esq-trilho"><span className="pj-esq cr-esq-barra" style={{ marginLeft: `${(i * 13) % 30}%`, width: `${30 + ((i * 23) % 35)}%` }} /></span>
          </li>
        ))}
      </ul>
      <p className="pj-sr" role="status">Carregando o cronograma…</p>
    </section>
  )
}
