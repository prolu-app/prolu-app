import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../contexts/ToastContext.jsx'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useConta } from '../contexts/ContaContext.jsx'
import { AvisoPlano } from '../components/BloqueioPlano.jsx'
import { supabase, supabaseReady } from '../services/supabaseClient.js'
import { IconClose, IconPlus, IconTrash, IconCopy } from '../components/Icons.jsx'
import { SelectDropdown } from '../components/SelectDropdown.jsx'
import { DatePicker } from '../components/DatePicker.jsx'
import { carregarCalculoPrecificacao } from '../hooks/usePrecificacaoCalculo.js'
import { duplicarPrecificacao } from '../utils/duplicar.js'
import { formatarTelefone, mascaraTelefone, telefoneParaSalvar } from '../utils/telefone.js'
import { STATUS_FECHADO, ordenarPrecificacoes, paramsCriarDoCrm, hojeSP } from '../utils/projetos.js'
import { CampoData } from '../components/FechamentoModal.jsx'
import { lerValorDigitado, numeroOuNulo, temValor } from '../utils/fechamento.js'
import { calcularDatasEtapas, datasParaCriarProjeto, temPrazoEmEtapas, fmtDiaMes } from '../utils/prazosEtapas.js'
import './CRMDrawer.css'

function fmtDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function fmtMoney(v) {
  const n = Number(v) || 0
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

function ClientField({ col, value, onChange, clientes, activeEmpresaId, onClientCreate, autoFocus }) {
  const [inputVal, setInputVal] = useState(value || '')
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const wrapRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => { setInputVal(value || '') }, [value])
  useEffect(() => { if (autoFocus) inputRef.current?.focus({ preventScroll: true }) }, [autoFocus])

  const suggestions = useMemo(() => {
    const q = inputVal.trim().toLowerCase()
    if (!q) return []
    return (clientes || []).filter(c => c.nome.toLowerCase().includes(q))
  }, [inputVal, clientes])

  function selectClient(nome) {
    setInputVal(nome)
    setOpen(false)
    onChange(col, nome)
  }

  async function createAndSelect() {
    const nome = inputVal.trim()
    if (!nome) return
    if (!supabaseReady || !activeEmpresaId) { selectClient(nome); return }
    setCreating(true)
    const { data, error } = await supabase
      .from('clientes')
      .insert({ empresa_id: activeEmpresaId, nome })
      .select('id, nome')
      .single()
    setCreating(false)
    if (!error && data) { onClientCreate?.(data); selectClient(data.nome) }
  }

  return (
    <div className="dr-field dr-field-wide" ref={wrapRef}>
      <label className="dr-label">{col.name}</label>
      <div className="dr-client-wrap">
        <input
          className="dr-input"
          ref={inputRef}
          value={inputVal}
          placeholder="Nome do cliente…"
          onChange={e => { setInputVal(e.target.value); setOpen(e.target.value.length > 0) }}
          onBlur={() => { setTimeout(() => setOpen(false), 120); onChange(col, inputVal.trim() || null) }}
        />
        {open && (
          <div className="dr-client-dropdown">
            {suggestions.length > 0
              ? suggestions.map(c => (
                  <button key={c.id} className="dr-client-option" type="button"
                    onMouseDown={e => { e.preventDefault(); selectClient(c.nome) }}>
                    {c.nome}
                  </button>
                ))
              : (
                  <button className="dr-client-option dr-client-create" type="button"
                    onMouseDown={e => { e.preventDefault(); createAndSelect() }}
                    disabled={creating}>
                    {creating ? 'Criando…' : `Criar cliente: "${inputVal.trim()}"`}
                  </button>
                )
            }
          </div>
        )}
      </div>
    </div>
  )
}

function TagsField({ col, value, onChange }) {
  const tags = Array.isArray(value) ? value : []
  const [tagInput, setTagInput] = useState('')

  function addTag() {
    const v = tagInput.trim()
    if (!v || tags.includes(v)) { setTagInput(''); return }
    onChange(col, [...tags, v])
    setTagInput('')
  }

  return (
    <div className="dr-field dr-field-wide">
      <label className="dr-label">{col.name}</label>
      <div className="dr-tags-wrap">
        {tags.map(t => (
          <span className="tag-chip" key={t}>
            {t}
            <button className="tag-remove" onClick={() => onChange(col, tags.filter(x => x !== t))} type="button">
              <IconClose />
            </button>
          </span>
        ))}
        <input
          className="tag-input"
          value={tagInput}
          onChange={e => setTagInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag() } }}
          onBlur={addTag}
          placeholder="Adicionar tag…"
        />
      </div>
    </div>
  )
}

function fmtDinheiro2(v) {
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
function CampoDinheiro({ col, value, onCommit, desabilitado, dica }) {
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState('')
  const preenchido = temValor(value)
  const idDica = `dr-dica-${col.id}`
  return (
    <div className={`dr-field${desabilitado ? ' dr-field-desabilitado' : ''}`}>
      <label className="dr-label" htmlFor={`dr-${col.id}`}>{col.name}</label>
      <input
        id={`dr-${col.id}`}
        className="dr-input dr-input-dinheiro"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        disabled={desabilitado}
        aria-describedby={dica ? idDica : undefined}
        value={editando ? texto : (preenchido ? fmtDinheiro2(numeroOuNulo(value)) : '')}
        placeholder={desabilitado ? '—' : 'Informar valor'}
        onFocus={() => { setTexto(preenchido ? String(numeroOuNulo(value)).replace('.', ',') : ''); setEditando(true) }}
        onChange={e => setTexto(e.target.value)}
        // texto inválido não apaga o valor salvo: só volta a mostrar o anterior
        onBlur={() => { setEditando(false); if (texto.trim() === '' || lerValorDigitado(texto) !== null) onCommit(texto) }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      />
      {dica && <span className="dr-campo-dica" id={idDica}>{dica}</span>}
    </div>
  )
}

function DrawerField({ col, value, onChange, onAddOption, clientes, activeEmpresaId, onClientCreate, autoFocus, desabilitado = false, dica }) {
  const [localVal, setLocalVal] = useState(value ?? '')
  const inputRef = useRef(null)

  useEffect(() => { setLocalVal(value ?? '') }, [value])

  function commit(v) {
    // dinheiro: vazio = null, 0 = 0 (o valor de fechamento diferencia os dois)
    const parsed = col.type === 'money' ? lerValorDigitado(v) : col.type === 'number' ? numeroOuNulo(v) : v
    const igual = col.type === 'money' || col.type === 'number' ? parsed === numeroOuNulo(value) : parsed === value
    if (!igual) onChange(col, parsed)
  }

  // ── date ──
  if (col.type === 'date') {
    return (
      <div className="dr-field">
        <label className="dr-label">{col.name}</label>
        <DatePicker
          value={value || ''}
          onChange={v => commit(v)}
          className="dp-field"
        />
      </div>
    )
  }

  // ── money ──
  // Fora do foco mostra "R$ 1.100,00"; no foco, o número para editar.
  // Vazio ≠ 0: vazio mostra o placeholder "Informar valor"; 0 mostra R$ 0,00.
  if (col.type === 'money') {
    return <CampoDinheiro col={col} value={value} onCommit={commit} desabilitado={desabilitado} dica={dica} />
  }

  // ── client: delegado ao componente dedicado ──
  if (col.type === 'client') {
    return <ClientField col={col} value={value} onChange={onChange} clientes={clientes} activeEmpresaId={activeEmpresaId} onClientCreate={onClientCreate} autoFocus={autoFocus} />
  }

  // ── tags: delegado ao componente separado ──
  if (col.type === 'tags') return <TagsField col={col} value={value} onChange={onChange} />

  // ── select ──
  if (col.type === 'select') {
    return (
      <div className="dr-field">
        <label className="dr-label">{col.name}</label>
        <SelectDropdown
          col={col}
          value={value || ''}
          onChange={v => onChange(col, v)}
          onEditOptions={onAddOption}
          variant="field"
        />
      </div>
    )
  }

  // ── telefone: máscara brasileira ao digitar; grava em E.164 (utils/telefone.js) ──
  if (col.type === 'phone') {
    return (
      <div className="dr-field">
        <label className="dr-label">{col.name}</label>
        <input
          className="dr-input"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={formatarTelefone(localVal)}
          onChange={e => setLocalVal(mascaraTelefone(e.target.value))}
          onBlur={e => { if (e.target.value !== formatarTelefone(value)) commit(telefoneParaSalvar(e.target.value)) }}
          placeholder="(11) 99999-9999"
        />
      </div>
    )
  }

  // ── text / number ──
  return (
    <div className="dr-field">
      <label className="dr-label">{col.name}</label>
      <input
        className="dr-input"
        type={col.type === 'number' ? 'number' : 'text'}
        value={localVal}
        onChange={e => setLocalVal(e.target.value)}
        onBlur={e => commit(e.target.value)}
        placeholder="—"
      />
    </div>
  )
}

function fmtDia(iso) {
  return iso ? new Date(iso).toLocaleDateString('pt-BR') : ''
}

// Modal compacto: nome do projeto + precificação de origem (ou sem etapas) +
// data de início do projeto (migration_068). Com a data de início, as etapas
// que têm prazo na precificação recebem início e prazo (calcularDatasEtapas,
// utils/prazosEtapas.js); a prévia aparece aqui antes de criar. Sem a data,
// o projeto nasce sem datas, como antes (não bloqueia).
// O servidor (projeto_criar_da_precificacao, migrations 064/068) valida tudo
// e, se o negócio já tiver projeto, devolve o existente.

// motivo de uma etapa com prazo ficar sem datas, em poucas palavras
const MOTIVO_SEM_DATA = {
  semDias: 'sem prazo na precificação',
  refRemovida: 'a etapa de referência foi excluída',
  refDepois: 'a etapa de referência vem depois desta',
  refSemDatas: 'a etapa de referência não tem datas',
}

// etapas (com prazos) da precificação escolhida
function useEtapasComPrazo(precificacaoId) {
  const [etapas, setEtapas] = useState([])
  useEffect(() => {
    setEtapas([])
    if (!supabaseReady || !precificacaoId || precificacaoId === 'sem') return
    let vivo = true
    supabase.from('precificacao_etapas').select('id, nome, ordem, prazo_dias, prazo_tipo, prazo_apos_etapa_id')
      .eq('precificacao_id', precificacaoId).order('ordem').order('id')
      .then(({ data, error }) => { if (vivo && !error) setEtapas(data || []) })
    return () => { vivo = false }
  }, [precificacaoId])
  return etapas
}
function CriarProjetoModal({ linhaId, nomeInicial, precificacoes, carregandoPrecif, onClose, onCriado }) {
  const toast = useToast()
  const lista = useMemo(() => ordenarPrecificacoes(precificacoes), [precificacoes])
  const [nome, setNome] = useState(nomeInicial)
  const [escolha, setEscolha] = useState(() => lista[0]?.id || 'sem')
  const [salvando, setSalvando] = useState(false)
  const [dataInicio, setDataInicio] = useState(() => hojeSP())
  const etapasPrazo = useEtapasComPrazo(escolha)
  const comPrazo = temPrazoEmEtapas(etapasPrazo)
  const calculadas = useMemo(() => calcularDatasEtapas(etapasPrazo, dataInicio || null), [etapasPrazo, dataInicio])
  const anoInicio = dataInicio ? Number(dataInicio.slice(0, 4)) : null
  // com etapas, a data de início é obrigatória (é dela que saem as datas)
  const comEtapas = escolha !== 'sem' && etapasPrazo.length > 0
  const faltaData = comEtapas && !dataInicio

  // a lista pode chegar depois de abrir: marca a mais recente
  useEffect(() => { if (escolha === 'sem' && lista[0]) setEscolha(lista[0].id) }, [lista[0]?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape fecha só o modal (captura antes do Escape da gaveta)
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); if (!salvando) onClose() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [salvando, onClose])

  async function criar() {
    if (salvando || faltaData) return
    setSalvando(true)
    const datasEtapas = escolha !== 'sem' && dataInicio ? datasParaCriarProjeto(calculadas) : null
    const { data, error } = await supabase.rpc('projeto_criar_da_precificacao', paramsCriarDoCrm({ linhaId, escolha, nome, dataInicio, datasEtapas }))
    setSalvando(false)
    if (error || !data) {
      toast(['P0001', '42501'].includes(error?.code) && error.message ? error.message : 'Não foi possível criar o projeto')
      return
    }
    toast('Projeto criado')
    onCriado(data)
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 100 }} onClick={e => { if (e.target === e.currentTarget && !salvando) onClose() }}>
      <div className="modal drp-modal" role="dialog" aria-modal="true" aria-labelledby="drp-titulo">
        <div className="modal-title" id="drp-titulo">Criar projeto</div>
        <div className="modal-field">
          <label className="modal-label" htmlFor="drp-nome">Nome do projeto</label>
          <input id="drp-nome" className="modal-input" maxLength={200} value={nome}
            onChange={e => setNome(e.target.value)} placeholder="Nome do cliente" />
        </div>
        <div className="modal-field">
          <span className="modal-label" id="drp-inicio-rotulo">
            Data de início do projeto{comEtapas && <span className="drp-obrig" aria-hidden="true"> *</span>}
          </span>
          <CampoData value={dataInicio} onChange={setDataInicio} ariaLabel={`Data de início do projeto${comEtapas ? ' (obrigatória)' : ''}`} obrigatorio={comEtapas} />
        </div>
        <fieldset className="drp-opcoes">
          <legend className="modal-label">Etapas e tarefas</legend>
          {carregandoPrecif && <div className="dr-comment-empty">Carregando precificações…</div>}
          {lista.map((p, i) => (
            <label key={p.id} className={`drp-opcao${escolha === p.id ? ' drp-opcao-on' : ''}`}>
              <input type="radio" name="drp-escolha" checked={escolha === p.id} onChange={() => setEscolha(p.id)} />
              <span className="drp-opcao-texto">
                <span className="drp-opcao-nome">{p.nome}</span>
                <span className="drp-opcao-meta">{fmtDia(p.created_at)}{i === 0 ? ' · mais recente' : ''}</span>
              </span>
            </label>
          ))}
          <label className={`drp-opcao${escolha === 'sem' ? ' drp-opcao-on' : ''}`}>
            <input type="radio" name="drp-escolha" checked={escolha === 'sem'} onChange={() => setEscolha('sem')} />
            <span className="drp-opcao-texto">
              <span className="drp-opcao-nome">Sem etapas</span>
              <span className="drp-opcao-meta">Projeto vazio; as etapas são criadas depois</span>
            </span>
          </label>
        </fieldset>
        {faltaData && (
          <p className="drp-aviso" role="status">Informe a data de início para preencher as datas das etapas.</p>
        )}
        {escolha !== 'sem' && comPrazo && dataInicio && (
          <ul className="drp-previa" aria-label="Datas das etapas">
            {calculadas.map((c) => (
              <li key={c.id}>
                <span className="drp-previa-nome">{c.nome || 'Etapa sem nome'}:</span>{' '}
                {c.inicio
                  ? <>{fmtDiaMes(c.inicio, anoInicio)} → {fmtDiaMes(c.prazo, anoInicio)}</>
                  : <span className="drp-previa-sem">sem datas ({MOTIVO_SEM_DATA[c.motivo] || 'verifique o prazo'})</span>}
              </li>
            ))}
          </ul>
        )}
        <p className="drp-dica">Cliente, cidade, valor e data de fechamento são copiados do CRM: mudar o CRM depois não muda o projeto.{comPrazo ? ' As datas das etapas são calculadas uma vez, ao criar; depois são editadas à mão no projeto.' : ''}</p>
        <div className="modal-actions">
          <button className="btn-cancel" type="button" onClick={onClose} disabled={salvando}>Cancelar</button>
          <button className="btn-primary" type="button" onClick={criar} disabled={salvando || carregandoPrecif || faltaData}>
            {salvando ? 'Criando…' : 'Criar projeto'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function CRMDrawer({ row, columns, onClose, onSave, onUpdateCell, onAddOption, onDelete, clientes, user, activeEmpresaId, onClientCreate, isNew }) {
  const navigate = useNavigate()
  const toast = useToast()
  const [comments, setComments] = useState([])
  const [commentLoading, setCommentLoading] = useState(false)
  const [newComment, setNewComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [precificacoes, setPrecificacoes] = useState([])
  const [precifLoading, setPrecifLoading] = useState(false)
  const [criandoPrecif, setCriandoPrecif] = useState(false)
  const [confirmDeletePrecif, setConfirmDeletePrecif] = useState(null) // id da precificação a excluir
  const [excluindoPrecif, setExcluindoPrecif] = useState(false)
  const [duplicandoPrecifId, setDuplicandoPrecifId] = useState(null)
  // Pedido vindo de formulário público: origem (crm_linhas.formulario_id) +
  // ficha com os campos extras (crm_fichas). Buscado à parte — formulario_id
  // não entra no objeto da linha, senão updateCell o gravaria dentro de valores.
  const [origemForm, setOrigemForm] = useState(null)
  const [fichas, setFichas] = useState([])
  const listRef = useRef(null)
  // Projeto criado a partir deste negócio (migration_064): undefined = carregando
  const [projetoId, setProjetoId] = useState(undefined)
  const [criandoProjeto, setCriandoProjeto] = useState(false)
  const { impersonatedEmpresaId } = useAuth()
  const { planoLibera } = useConta()

  const clienteCol = columns.find(c => c.slug === 'cliente')
  const titulo = (clienteCol ? row[clienteCol.id] : null) || 'Sem nome'
  const statusCol = columns.find(c => c.slug === 'status')
  const fechado = !!statusCol && row[statusCol.id] === STATUS_FECHADO

  // Escape fecha o drawer
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // Busca comentários
  useEffect(() => {
    if (!supabaseReady || !row?.id || isNew || row.id.startsWith('r')) { setComments([]); return }
    setCommentLoading(true)
    supabase
      .from('oportunidade_comentarios')
      .select('id, texto, created_at, usuario:usuarios(nome)')
      .eq('linha_id', row.id)
      .order('created_at', { ascending: true })
      .then(({ data }) => { setComments(data || []); setCommentLoading(false) })
  }, [row?.id])

  useEffect(() => {
    setOrigemForm(null)
    setFichas([])
    if (!supabaseReady || !row?.id || isNew || row.id.startsWith('r')) return
    let vivo = true
    Promise.all([
      supabase.from('crm_linhas').select('formulario_id, formularios(nome)').eq('id', row.id).maybeSingle(),
      supabase.from('crm_fichas').select('id, formulario_nome, respostas, created_at').eq('linha_id', row.id).order('created_at'),
    ]).then(([{ data: linha }, { data: fs }]) => {
      if (!vivo) return
      if (linha?.formulario_id) setOrigemForm(linha.formularios?.nome || 'Formulário removido')
      setFichas(fs || [])
    })
    return () => { vivo = false }
  }, [row?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Busca precificações vinculadas a esse registro do CRM (com o cálculo
  // de cada uma, já que total de horas e valor não são persistidos)
  useEffect(() => {
    if (!supabaseReady || !row?.id || isNew || row.id.startsWith('r')) { setPrecificacoes([]); return }
    setPrecifLoading(true)
    supabase
      .from('precificacoes')
      .select('id, nome, created_at, valor_hora, margem_pct, nf_pct, nf_ativo')
      .eq('crm_linha_id', row.id)
      .order('created_at', { ascending: false })
      .then(async ({ data }) => {
        const lista = data || []
        const comCalculo = await Promise.all(lista.map(async (p) => {
          const calc = await carregarCalculoPrecificacao(p.id, p)
          return { id: p.id, nome: p.nome, created_at: p.created_at, totalHoras: calc?.totalHoras ?? null, valorFinal: calc?.valorFinal ?? null }
        }))
        setPrecificacoes(comCalculo)
        setPrecifLoading(false)
      })
  }, [row?.id])

  // Um negócio tem no máximo um projeto (índice único no banco)
  useEffect(() => {
    setProjetoId(undefined)
    if (!supabaseReady || !row?.id || isNew || row.id.startsWith('r')) { setProjetoId(null); return }
    let vivo = true
    supabase.from('projetos').select('id').eq('crm_linha_id', row.id).maybeSingle()
      .then(({ data }) => { if (vivo) setProjetoId(data?.id || null) })
    return () => { vivo = false }
  }, [row?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function novaPrecificacao() {
    if (!supabaseReady || !activeEmpresaId) return
    setCriandoPrecif(true)
    const { data, error } = await supabase
      .from('precificacoes')
      .insert({ empresa_id: activeEmpresaId, crm_linha_id: row.id, nome: 'Nova precificação', status: 'orcamento' })
      .select('id')
      .single()
    setCriandoPrecif(false)
    if (error || !data) return
    navigate(`/precificacao/${data.id}?origem=crm&linha_id=${row.id}`)
  }

  // A cópia herda crm_linha_id do original — continua vinculada a este registro
  async function duplicarPrecif(precifId) {
    if (duplicandoPrecifId) return
    setDuplicandoPrecifId(precifId)
    try {
      const novoId = await duplicarPrecificacao(precifId, { usuarioId: user?.id })
      toast('Precificação duplicada')
      navigate(`/precificacao/${novoId}?origem=crm&linha_id=${row.id}`)
    } catch (e) {
      console.error('[crm] duplicar precificação falhou', e)
      toast('Erro ao duplicar precificação')
      setDuplicandoPrecifId(null)
    }
  }

  async function excluirPrecificacao() {
    const precifId = confirmDeletePrecif
    setExcluindoPrecif(true)
    const { error } = await supabase.from('precificacoes').delete().eq('id', precifId)
    setExcluindoPrecif(false)
    if (error) { toast('Erro ao excluir precificação'); return }
    setPrecificacoes((prev) => prev.filter((p) => p.id !== precifId))
    setConfirmDeletePrecif(null)
  }

  // Drawer abre sempre com o scroll no topo (não no fim, por causa dos comentários)
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [row?.id])

  function scrollCommentsToBottom() {
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    })
  }

  async function addComment() {
    const texto = newComment.trim()
    if (!texto) return
    if (!supabaseReady || !user?.id) {
      setComments(prev => [...prev, { id: Date.now(), texto, created_at: new Date().toISOString(), usuario: { nome: user?.nome || 'Você' } }])
      setNewComment('')
      scrollCommentsToBottom()
      return
    }
    setSaving(true)
    const { data, error } = await supabase
      .from('oportunidade_comentarios')
      .insert({ linha_id: row.id, usuario_id: user.id, texto })
      .select('id, texto, created_at, usuario:usuarios(nome)')
      .single()
    setSaving(false)
    if (!error && data) {
      setComments(prev => [...prev, data])
      setNewComment('')
      scrollCommentsToBottom()
    }
  }

  function handleDelete() {
    setConfirmDelete(true)
  }

  return createPortal(
    <>
      {confirmDelete && (
        <div className="modal-overlay" style={{ zIndex: 100 }} onClick={e => { if (e.target === e.currentTarget) setConfirmDelete(false) }}>
          <div className="modal">
            <div className="modal-title">Excluir registro</div>
            <p className="modal-delete-name">{titulo}</p>
            <p className="modal-delete-warn">Essa ação não pode ser desfeita.</p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setConfirmDelete(false)}>Cancelar</button>
              <button className="btn-danger" onClick={() => { onDelete(); setConfirmDelete(false) }}>Excluir</button>
            </div>
          </div>
        </div>
      )}
      {confirmDeletePrecif && (
        <div className="modal-overlay" style={{ zIndex: 100 }} onClick={e => { if (e.target === e.currentTarget) setConfirmDeletePrecif(null) }}>
          <div className="modal">
            <div className="modal-title">Excluir precificação</div>
            <p className="modal-delete-warn">Excluir esta precificação? Essa ação não pode ser desfeita.</p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setConfirmDeletePrecif(null)}>Cancelar</button>
              <button className="btn-danger" onClick={excluirPrecificacao} disabled={excluindoPrecif}>
                {excluindoPrecif ? 'Excluindo…' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}
      {criandoProjeto && (
        <CriarProjetoModal
          linhaId={row.id}
          nomeInicial={titulo === 'Sem nome' ? '' : titulo}
          precificacoes={precificacoes}
          carregandoPrecif={precifLoading}
          onClose={() => setCriandoProjeto(false)}
          onCriado={(id) => { setProjetoId(id); setCriandoProjeto(false); navigate(`/projetos/${id}`) }}
        />
      )}
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <div className="crm-drawer" role="dialog" aria-modal="true" aria-label={titulo}>

        {/* Header fixo */}
        <div className="dr-header">
          <button className="dr-back-btn" onClick={onClose} aria-label="Voltar">
            <svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
          </button>
          <div className="dr-title">{titulo}</div>
          <button className="dr-delete-btn" onClick={handleDelete} aria-label="Excluir registro" title="Excluir registro">
            <svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" /></svg>
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="dr-body" ref={listRef}>

          {/* Grid de campos */}
          <div className="dr-fields-grid">
            {columns.map(col => (
              <DrawerField
                key={col.id}
                col={col}
                value={row[col.id]}
                onChange={onUpdateCell}
                onAddOption={onAddOption}
                clientes={clientes}
                activeEmpresaId={activeEmpresaId}
                onClientCreate={onClientCreate}
                autoFocus={isNew && col.slug === 'cliente'}
                desabilitado={col.slug === 'valor_fechamento' && !fechado}
                dica={col.slug === 'valor_fechamento' && !fechado ? 'Preenchido ao mudar o status para Fechado.' : undefined}
              />
            ))}
          </div>

          {/* Projeto — só em negócio Fechado; criar é manual e só do master */}
          {!isNew && (fechado || projetoId) && projetoId !== undefined && (
            <div className="drp-secao">
              <div className="dr-section-title">Projeto</div>
              {projetoId ? (
                <button className="btn-primary drp-btn" type="button" onClick={() => navigate(`/projetos/${projetoId}`)}>
                  Abrir projeto
                </button>
              ) : impersonatedEmpresaId ? (
                <div className="dr-comment-empty">Nenhum projeto criado para este negócio.</div>
              ) : planoLibera('gestao_projetos') ? (
                <button className="btn-primary drp-btn" type="button" onClick={() => setCriandoProjeto(true)}>
                  <IconPlus /> Criar projeto
                </button>
              ) : (
                <>
                  <button className="btn-primary drp-btn" type="button" disabled><IconPlus /> Criar projeto</button>
                  <AvisoPlano recurso="gestao_projetos" />
                </>
              )}
            </div>
          )}

          {/* Histórico — não faz sentido antes do registro existir no banco */}
          {!isNew && (
            <div className="dr-history-section">
              <div className="dr-section-title">Histórico</div>
              {commentLoading && <div className="dr-comment-empty">Carregando…</div>}
              {!commentLoading && comments.length === 0 && (
                <div className="dr-comment-empty">Nenhum comentário ainda.</div>
              )}
              {comments.map(c => (
                <div className="dr-comment" key={c.id}>
                  <div className="dr-comment-meta">
                    <span className="dr-comment-user">{c.usuario?.nome || 'Usuário'}</span>
                    <span className="dr-comment-date">{fmtDateTime(c.created_at)}</span>
                  </div>
                  <div className="dr-comment-text">{c.texto}</div>
                </div>
              ))}
            </div>
          )}

          {/* Ficha do pedido — só para registros que vieram de formulário público */}
          {!isNew && (origemForm || fichas.length > 0) && (
            <div className="dr-ficha-section">
              <div className="dr-section-title">Ficha do pedido</div>
              <div className="dr-ficha-origem">
                Enviado pelo formulário <strong>{origemForm || fichas[0]?.formulario_nome || '—'}</strong>
                {fichas[0]?.created_at && <> em {fmtDateTime(fichas[0].created_at)}</>}
              </div>
              {fichas.flatMap(fc => (Array.isArray(fc.respostas) ? fc.respostas : []).map((r, i) => (
                <div className="dr-ficha-item" key={`${fc.id}-${i}`}>
                  <div className="dr-ficha-label">{r.label}</div>
                  <div className="dr-ficha-valor">{r.tipo === 'phone' ? formatarTelefone(r.valor) : r.valor}</div>
                </div>
              )))}
            </div>
          )}

          {/* Precificações — vinculadas a esse registro do CRM */}
          {!isNew && (
            <div className="dr-precif-section">
              <div className="dr-section-title">Precificações</div>
              {precifLoading && <div className="dr-comment-empty">Carregando…</div>}
              {!precifLoading && precificacoes.length === 0 && (
                <div className="dr-comment-empty">Nenhuma precificação ainda.</div>
              )}
              {!precifLoading && precificacoes.map((p) => (
                // mesmo padrão da listagem /precificacao: o card inteiro abre; copiar/excluir aparecem no hover
                <div className="dr-precif-item" key={p.id} role="button" tabIndex={0}
                  onClick={() => navigate(`/precificacao/${p.id}?origem=crm&linha_id=${row.id}`)}
                  onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/precificacao/${p.id}?origem=crm&linha_id=${row.id}`) }}>
                  <div className="dr-precif-info">
                    <span className="dr-precif-nome">{p.nome}</span>
                    <span className="dr-precif-meta">{p.totalHoras == null ? '—' : `${p.totalHoras}h · ${fmtMoney(p.valorFinal)}`}</span>
                  </div>
                  <button className="dr-precif-dup" onClick={(e) => { e.stopPropagation(); duplicarPrecif(p.id) }} disabled={duplicandoPrecifId != null}
                    aria-label="Duplicar precificação" title={duplicandoPrecifId === p.id ? 'Duplicando…' : 'Duplicar precificação'}>
                    <IconCopy />
                  </button>
                  <button className="dr-precif-del" onClick={(e) => { e.stopPropagation(); setConfirmDeletePrecif(p.id) }} aria-label="Excluir precificação" title="Excluir precificação">
                    <IconTrash />
                  </button>
                </div>
              ))}
              <button className="dr-precif-nova" onClick={novaPrecificacao} disabled={criandoPrecif}>
                <IconPlus /> {criandoPrecif ? 'Criando…' : 'Nova precificação'}
              </button>
            </div>
          )}

          {/* Excluir — discreto, ao final do conteúdo rolável (mobile) */}
          <button className="dr-delete-inline" onClick={handleDelete} type="button">
            {isNew ? 'Descartar registro' : 'Excluir registro'}
          </button>

        </div>

        {/* Footer fixo — adicionar comentário */}
        {!isNew && (
          <div className="dr-form-footer">
            <textarea
              className="dr-comment-input"
              placeholder="Adicionar comentário…"
              value={newComment}
              onChange={e => setNewComment(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addComment() } }}
              rows={2}
            />
            <button className="dr-comment-btn" onClick={addComment} disabled={saving || !newComment.trim()}>
              {saving ? 'Salvando…' : 'Adicionar'}
            </button>
          </div>
        )}

        {/* Botão salvar — fixo no rodapé (mobile) */}
        <div className="dr-save-footer">
          <button className="btn-primary dr-save-btn" onClick={onSave} type="button">Salvar</button>
        </div>
      </div>
    </>,
    document.body
  )
}
