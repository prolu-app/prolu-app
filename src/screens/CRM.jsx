import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { useToast } from '../contexts/ToastContext.jsx'
import { useAuth } from '../contexts/AuthContext.jsx'
import { supabase, supabaseReady, fetchAllRows } from '../services/supabaseClient.js'
import { resumoFechamentos, fechamentosLocais, somarFechamentos, isoLocal, FECHAMENTOS_VAZIO } from '../services/fechamentos.js'
import { CRM_COLUMNS, CRM_ROWS } from '../data/seed.js'
import { IconPlus, IconSearch, IconEdit, IconClose, IconGrip, IconEye, IconEyeOff, IconFilter, IconDensityCompact, IconDensityDefault, IconTrash } from '../components/Icons.jsx'
import { formatarTelefone, mascaraTelefone, telefoneParaSalvar } from '../utils/telefone.js'
import { SelectDropdown } from '../components/SelectDropdown.jsx'
import { DatePicker } from '../components/DatePicker.jsx'
import CRMDrawer from './CRMDrawer.jsx'
import FechamentoModal, { FechamentoMassaModal } from '../components/FechamentoModal.jsx'
import { efeitoTrocaStatus, pedeFechamento, camposDoFechamento, separarFechamentoEmMassa, lerValorDigitado, numeroOuNulo, temValor, ticketMedio } from '../utils/fechamento.js'
import '../components/estilosCompartilhados.css'
import './CRM.css'

const COLOR_OPTS = ['gray', 'blue', 'green', 'orange', 'violet', 'red']
const COLOR_VARS = {
  gray: 'var(--ink-40)', blue: 'var(--blue-ink)', green: 'var(--green-deep)',
  orange: 'var(--orange)', violet: 'var(--violet-ink)', red: 'var(--red)',
}
const TYPE_LABELS = { text: 'Texto', number: 'Número', money: 'Dinheiro (R$)', date: 'Data', select: 'Seleção' }

// ── filtros por coluna ──
const SELECT_FILTER_SLUGS = ['segmento', 'tipo_projeto', 'origem', 'icp', 'proposta', 'status']
const DATE_FILTER_SLUGS = ['data_entrada', 'data_fechamento']

const FIXED_COLS_DEF = [
  { nome: 'Data de entrada',   tipo: 'date',   slug: 'data_entrada',   ordem: 0 },
  { nome: 'Cliente',           tipo: 'client', slug: 'cliente',         ordem: 1 },
  // Telefone logo depois do Cliente (fixa desde a migration_035; antes cada
  // escritório criava a sua, como texto)
  { nome: 'Telefone',          tipo: 'phone',  slug: 'telefone',        ordem: 2 },
  { nome: 'Cidade',            tipo: 'text',   slug: 'cidade',          ordem: 3 },
  { nome: 'Segmento',          tipo: 'select', slug: 'segmento',        ordem: 4, editableOptions: true, items: [
    { value: 'Residencial', color: 'blue'   },
    { value: 'Comercial',   color: 'orange' },
    { value: 'Corporativo', color: 'violet' },
  ]},
  { nome: 'Tipo de projeto',   tipo: 'select', slug: 'tipo_projeto',    ordem: 5, editableOptions: true, items: [
    { value: 'Arquitetônico',               color: 'blue'   },
    { value: 'Interiores',                  color: 'green'  },
    { value: 'Arquitetônico + Interiores',  color: 'violet' },
    { value: 'Reforma',                     color: 'orange' },
    { value: 'Reforma + Interiores',        color: 'gray'   },
    { value: 'Interiores + Acomp',          color: 'green'  },
    { value: 'Arquitetônico + Acomp',       color: 'blue'   },
    { value: 'Arq + Int + Acomp',           color: 'violet' },
  ]},
  { nome: 'Origem',            tipo: 'select', slug: 'origem',          ordem: 6, editableOptions: true, items: [
    { value: 'Indicação', color: 'green' }, { value: 'Instagram', color: 'violet' },
    { value: 'Google',    color: 'blue'  }, { value: 'Site',      color: 'orange' },
  ]},
  { nome: 'ICP',               tipo: 'select', slug: 'icp',            ordem: 7, editableOptions: false, items: [
    { value: 'Sim', color: 'green' }, { value: 'Não', color: 'red' },
  ]},
  { nome: 'Valor da proposta', tipo: 'money',  slug: 'valor',           ordem: 8 },
  // migration_069: valor de fechamento separado do da proposta (vazio ≠ 0)
  { nome: 'Valor de fechamento', tipo: 'money', slug: 'valor_fechamento', ordem: 9 },
  { nome: 'Recebeu proposta?', tipo: 'select', slug: 'proposta',        ordem: 10, editableOptions: false, items: [
    { value: 'Sim', color: 'green' }, { value: 'Não', color: 'red' }, { value: 'Pendente', color: 'orange' },
  ]},
  { nome: 'Status',            tipo: 'select', slug: 'status',          ordem: 11, editableOptions: false, items: [
    { value: 'Pedido de orçamento', color: 'blue'   },
    { value: 'Aguardando',          color: 'orange' },
    { value: 'Proposta enviada',    color: 'violet' },
    { value: 'Fechado',             color: 'green'  },
    { value: 'Perdido',             color: 'gray'   },
  ]},
  { nome: 'Data de fechamento', tipo: 'date',  slug: 'data_fechamento', ordem: 12 },
]

// Largura de cada coluna da tabela (desktop), em px, quando o usuário não
// ajustou: por coluna fixa (slug) e, para colunas personalizadas, por tipo.
// Toda coluna tem largura definida — a tabela usa table-layout: fixed com a
// soma delas, então ajustar uma coluna nunca espreme, estica ou some com as
// outras (antes só algumas colunas tinham largura, e só no compacto; Telefone,
// Cidade e as personalizadas ficavam com a sobra: 0px a 200px+).
const LARGURA_COLUNA = {
  default: {
    slug: {
      data_entrada: 175, cliente: 220, telefone: 165, cidade: 150, segmento: 160, tipo_projeto: 210,
      origem: 160, icp: 110, valor: 170, valor_fechamento: 185, proposta: 185, status: 185, data_fechamento: 195,
    },
    tipo: { text: 180, client: 220, phone: 165, date: 160, money: 160, number: 130, select: 170, tags: 210, checkbox: 110 },
    outra: 170,
  },
  compact: {
    slug: {
      data_entrada: 72, cliente: 110, telefone: 108, cidade: 90, segmento: 100, tipo_projeto: 110,
      origem: 90, icp: 72, valor: 88, valor_fechamento: 88, proposta: 68, status: 90, data_fechamento: 72,
    },
    tipo: { text: 110, client: 110, phone: 108, date: 72, money: 88, number: 72, select: 100, tags: 120, checkbox: 60 },
    outra: 100,
  },
}
// colunas fixas de seleção (checkbox) e de ações. A tabela tem exatamente a
// soma das larguras: com table-layout fixed, uma tabela mais larga que a soma
// faria o navegador repartir a sobra entre TODAS as colunas (desfaz o ajuste).
const LARGURA_SEL = 40, LARGURA_ACOES = 76

function larguraColuna(col, density) {
  if (col.width) return col.width
  const t = LARGURA_COLUNA[density] || LARGURA_COLUNA.default
  return t.slug[col.slug] ?? t.tipo[col.type] ?? t.outra
}

// carregar() pode rodar duas vezes em paralelo para o mesmo escritório (o
// React StrictMode do modo dev monta o efeito duas vezes) — sem isto, as duas
// execuções criavam as colunas fixas e o CRM ficava com colunas duplicadas.
// A segunda execução espera e reaproveita o resultado da primeira.
const tarefasColunasFixas = new Map()
function umaVezPorEmpresa(chave, fn) {
  if (!tarefasColunasFixas.has(chave)) {
    tarefasColunasFixas.set(chave, fn().finally(() => tarefasColunasFixas.delete(chave)))
  }
  return tarefasColunasFixas.get(chave)
}

// data local (toISOString é UTC: depois das 21h no Brasil gravaria o dia seguinte)
function todayISO() { return isoLocal(new Date()) }

function fmtMoney(v) {
  if (v === null || v === undefined || v === '') return ''
  const n = Number(v)
  if (isNaN(n)) return v
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

function fmtDate(v) {
  if (!v) return ''
  const [y, m, d] = v.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

function parseDateStr(s) {
  if (!s) return null
  const d = new Date(s + 'T12:00:00')
  return isNaN(d.getTime()) ? null : d
}
function inPeriod(dateStr, [start, end]) {
  const d = parseDateStr(dateStr)
  return d ? d >= start && d <= end : false
}
function parseCol(c) {
  const isObj = c.opcoes != null && !Array.isArray(c.opcoes)
  const fixed = c.fixo === true || (isObj && c.opcoes.fixed === true)
  return {
    // largura: px ajustado pelo usuário (null = automática); oculta: escondida
    // na tabela. Ambos por escritório, em crm_colunas (migration_023).
    id: c.id, name: c.nome, type: c.tipo, width: c.largura ?? null, oculta: c.oculta === true,
    fixed, slug: isObj ? (c.opcoes.slug || null) : null,
    // colunas fixas inseridas via SQL têm opcoes como array simples → editableOptions true por padrão
    editableOptions: fixed ? (isObj ? c.opcoes.editableOptions !== false : true) : true,
    options: fixed
      ? (isObj ? (c.opcoes.items || []) : (Array.isArray(c.opcoes) ? c.opcoes : []))
      : (Array.isArray(c.opcoes) ? c.opcoes : []),
    ordem: c.ordem ?? 999,
  }
}

function flattenRow(dbRow) { return { id: dbRow.id, ...dbRow.valores } }

// .in('id', [...]) vai na URL — em lotes de 100 ids pra não estourar o tamanho
function emLotes(lista, tamanho = 100) {
  const out = []
  for (let i = 0; i < lista.length; i += tamanho) out.push(lista.slice(i, i + tamanho))
  return out
}

function pillClass(col, value) {
  const opt = col?.options?.find(o => o.value === value)
  return `pill-${opt?.color || 'gray'}`
}

function renderCellValue(row, col) {
  const v = row[col.id]
  if (col.type === 'money') return temValor(v) ? fmtMoney(v) : <span className="cell-empty">—</span>
  if (col.type === 'date')  return v ? fmtDate(v)  : <span className="cell-empty">—</span>
  if (col.type === 'phone') return v ? formatarTelefone(v) : <span className="cell-empty">—</span>
  if (col.type === 'tags') {
    const tags = Array.isArray(v) ? v : []
    if (!tags.length) return <span className="cell-empty">—</span>
    return <span className="tags-ro">{tags.map(t => <span key={t} className="tag-ro">{t}</span>)}</span>
  }
  if (col.type === 'select') {
    return v
      ? <span className={`pill ${pillClass(col, v)}`}><span className="dot" />{v}</span>
      : <span className="cell-empty">—</span>
  }
  return v || <span className="cell-empty">—</span>
}

function InlineClientField({ value, col, onCommit, clientes, activeEmpresaId, onClientCreate }) {
  const [inputVal, setInputVal] = useState(value || '')
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  useEffect(() => { setInputVal(value || '') }, [value])

  const suggestions = useMemo(() => {
    const q = inputVal.trim().toLowerCase()
    if (!q) return []
    return (clientes || []).filter(c => c.nome.toLowerCase().includes(q))
  }, [inputVal, clientes])

  function selectClient(nome) {
    setInputVal(nome)
    setOpen(false)
    onCommit(nome)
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
    <div className="cell-client-wrap">
      <input
        className="cell-input"
        autoFocus
        value={inputVal}
        placeholder="Nome do cliente…"
        onChange={e => { setInputVal(e.target.value); setOpen(e.target.value.length > 0) }}
        onBlur={() => { setTimeout(() => setOpen(false), 120); onCommit(inputVal.trim() || null) }}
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
  )
}

// ── Edição inline de célula ──
function InlineCell({ row, col, isEditing, onActivate, onCommit, onSaveImmediate, clientes, activeEmpresaId, onClientCreate, onEditOptions }) {
  const [localVal, setLocalVal] = useState('')

  useEffect(() => {
    if (isEditing) setLocalVal(col.type === 'phone' ? formatarTelefone(row[col.id]) : (row[col.id] ?? '')) // eslint-disable-line react-hooks/exhaustive-deps
  }, [isEditing])

  function commit(v) {
    let parsed = v
    // dinheiro: vazio = null, 0 = 0 (o valor de fechamento diferencia os dois)
    if (col.type === 'money') parsed = lerValorDigitado(v)
    else if (col.type === 'number') parsed = numeroOuNulo(v)
    onCommit(parsed)
  }

  // Select e date: sempre renderizam sem precisar de isEditing
  if (col.type === 'select') {
    return (
      <SelectDropdown
        col={col}
        value={row[col.id] || ''}
        onChange={v => onCommit(v)}
        onEditOptions={onEditOptions}
        variant="cell"
      />
    )
  }

  if (col.type === 'date') {
    return (
      <DatePicker
        value={row[col.id] || ''}
        onChange={v => onCommit(v)}
        placeholder="—"
        className="dp-cell"
      />
    )
  }

  if (!isEditing) {
    return (
      <div className="cell-display cell-clickable" onClick={onActivate}>
        {renderCellValue(row, col)}
      </div>
    )
  }

  if (col.type === 'client') {
    return <InlineClientField value={row[col.id]} col={col} onCommit={onCommit} clientes={clientes} activeEmpresaId={activeEmpresaId} onClientCreate={onClientCreate} />
  }

  if (col.type === 'tags') {
    const tags = Array.isArray(row[col.id]) ? row[col.id] : []
    return (
      <div
        className="cell-tags-edit"
        tabIndex={-1}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) onCommit(row[col.id]) }}
      >
        {tags.map(t => (
          <span className="tag-chip" key={t}>
            {t}
            <button type="button" className="tag-remove" onClick={() => onSaveImmediate(tags.filter(x => x !== t))}>
              <IconClose />
            </button>
          </span>
        ))}
        <input
          className="tag-input"
          autoFocus
          placeholder="+ tag"
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              const v = e.target.value.trim()
              if (v && !tags.includes(v)) { onSaveImmediate([...tags, v]); e.target.value = '' }
            }
          }}
        />
      </div>
    )
  }

  // telefone: máscara brasileira ao digitar; grava em E.164 (utils/telefone.js)
  if (col.type === 'phone') {
    return (
      <input
        className="cell-input"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        autoFocus
        placeholder="(11) 99999-9999"
        value={localVal}
        onChange={e => setLocalVal(mascaraTelefone(e.target.value))}
        // sem mudança no texto, devolve o valor como estava (não regrava telefones antigos só por clicar)
        onBlur={e => onCommit(e.target.value === formatarTelefone(row[col.id]) ? (row[col.id] ?? null) : telefoneParaSalvar(e.target.value))}
        onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
      />
    )
  }

  // text, number, money
  return (
    <input
      className="cell-input"
      type={col.type === 'number' || col.type === 'money' ? 'number' : 'text'}
      min={col.type === 'money' ? 0 : undefined}
      step={col.type === 'money' ? 100 : undefined}
      autoFocus
      value={localVal}
      onChange={e => setLocalVal(e.target.value)}
      onBlur={e => commit(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
    />
  )
}

// Dropdown de filtro de coluna renderizado via portal em document.body, para nunca
// ser cortado pelo overflow:auto de .crm-table-wrap. Posição recalculada a partir do
// botão âncora e mantida em sincronia em scroll (inclusive da própria tabela) e resize.
function ColFilterPortal({ anchorRef, onClose, children }) {
  const [pos, setPos] = useState(null)

  useLayoutEffect(() => {
    function updatePos() {
      const btn = anchorRef.current
      if (!btn) return
      const r = btn.getBoundingClientRect()
      setPos({ top: r.bottom + 6, right: window.innerWidth - r.right })
    }
    updatePos()
    window.addEventListener('scroll', updatePos, true)
    window.addEventListener('resize', updatePos)
    return () => {
      window.removeEventListener('scroll', updatePos, true)
      window.removeEventListener('resize', updatePos)
    }
  }, [anchorRef])

  if (!pos) return null

  return createPortal(
    <>
      <div className="crm-col-vis-scrim" onClick={onClose} />
      <div className="crm-col-vis-dropdown crm-colfilter-portal" style={{ top: pos.top, right: pos.right }}>
        {children}
      </div>
    </>,
    document.body
  )
}

// Botão de filtro de coluna: precisa do próprio ref (âncora do portal),
// por isso vive em componente separado em vez de dentro do .map() do CRM.
// Renderizado inline no th, ao lado do nome da coluna.
function ColFilterButton({
  col, isSelectFilter, isDateFilter, active, isOpen, options, selectedSet, draft,
  onToggleOpen, onClose, onClearSelect, onToggleValue, onDraftChange, onApplyDate, onClearDate,
}) {
  const btnRef = useRef(null)

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`col-filter-btn${active ? ' active' : ''}`}
        onClick={e => { e.stopPropagation(); onToggleOpen() }}
        aria-label={`Filtrar ${col.name}`}
        aria-pressed={active}
      >
        <IconFilter />
      </button>
      {isOpen && (
        <ColFilterPortal anchorRef={btnRef} onClose={onClose}>
          {isSelectFilter ? (
            <>
              <label className="crm-col-vis-item">
                <input type="checkbox" checked={!(selectedSet?.size > 0)} onChange={onClearSelect} />
                <span>Todos</span>
              </label>
              {options.map(o => (
                <label key={o.value} className="crm-col-vis-item">
                  <input type="checkbox" checked={!!selectedSet?.has(o.value)} onChange={() => onToggleValue(o.value)} />
                  <span className="dot" style={{ background: COLOR_VARS[o.color] || COLOR_VARS.gray }} />
                  <span>{o.value}</span>
                </label>
              ))}
            </>
          ) : (
            <div className="crm-period-custom">
              <DatePicker
                value={draft.start}
                onChange={v => onDraftChange({ ...draft, start: v })}
                placeholder="Data inicial"
                className="crm-period-input"
                max={draft.end || undefined}
              />
              <DatePicker
                value={draft.end}
                onChange={v => onDraftChange({ ...draft, end: v })}
                placeholder="Data final"
                className="crm-period-input"
                min={draft.start || undefined}
              />
              {(draft.start || draft.end || active) && (
                <div className="crm-period-actions">
                  {(draft.start || draft.end || active) && (
                    <button type="button" className="btn-cancel crm-period-clear" onClick={onClearDate}>Limpar</button>
                  )}
                  {draft.start && draft.end && (
                    <button type="button" className="btn-primary crm-period-apply" onClick={onApplyDate}>Aplicar</button>
                  )}
                </div>
              )}
            </div>
          )}
        </ColFilterPortal>
      )}
    </>
  )
}

export default function CRM() {
  const toast = useToast()
  const { user, activeEmpresaId } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [columns, setColumns] = useState([])
  const [rows, setRows] = useState([])
  const [fechYtd, setFechYtd] = useState(null) // { qtd, valor } da fonte única (fn_fechamentos_periodo)
  const [fechVersao, setFechVersao] = useState(0) // incrementa após cada gravação → recarrega fechYtd
  const [clientes, setClientes] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [drawerRowId, setDrawerRowId] = useState(null)
  const [activeCell, setActiveCell] = useState(null) // { rowId, colId }
  const [colModal, setColModal] = useState(null)
  const [colForm, setColForm] = useState({ name: '', type: 'text', options: [] })
  const [optionsModal, setOptionsModal] = useState(null)
  const [optionsForm, setOptionsForm] = useState([])
  const [newOptName, setNewOptName] = useState('')
  const [colVisOpen, setColVisOpen] = useState(false)
  const [dragColId, setDragColId] = useState(null)
  const [dragOverColId, setDragOverColId] = useState(null)
  const [dragOverPos, setDragOverPos] = useState(null)
  const [deleteConfirm, setDeleteConfirm] = useState(null) // { type:'row'|'col'|'bulk', id, nome, count }
  // ── ações em massa ──
  const [selecionados, setSelecionados] = useState(() => new Set())
  // popup ao passar para Fechado: { row, aplicar(campos) } · massa: { col, value, aplicar, pulados }
  const [pedidoFechamento, setPedidoFechamento] = useState(null)
  const [confirmaFechMassa, setConfirmaFechMassa] = useState(null)
  const [bulkMenu, setBulkMenu] = useState(null) // 'status' | 'proposta' | 'classificar' | null
  const [bulkSalvando, setBulkSalvando] = useState(false)
  const [addOptInput, setAddOptInput] = useState('')
  const [addOptColor, setAddOptColor] = useState(COLOR_OPTS[0])
  const [density, setDensity] = useState(() => {
    try { return localStorage.getItem('crm_density') === 'compact' ? 'compact' : 'default' } catch { return 'default' }
  })
  const [openColFilter, setOpenColFilter] = useState(null) // colId com dropdown de filtro aberto
  const [colSelectFilters, setColSelectFilters] = useState({}) // { [colId]: Set<string> }
  const [colDateFilters, setColDateFilters] = useState({}) // { [colId]: { start, end } } aplicado
  const [colDateDraft, setColDateDraft] = useState({}) // { [colId]: { start, end } } rascunho
  const tableRef = useRef(null)
  const crmHeaderRef = useRef(null)
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 860)
  const [draftValues, setDraftValues] = useState({})
  const [mobileVisibleCount, setMobileVisibleCount] = useState(20)
  const [loadingMoreMobile, setLoadingMoreMobile] = useState(false)
  const loadMoreRef = useRef(null)

  const clienteCol     = useMemo(() => columns.find(c => c.slug === 'cliente'), [columns])
  const dataEntradaCol = useMemo(() => columns.find(c => c.slug === 'data_entrada'), [columns])
  const dataFechCol    = useMemo(() => columns.find(c => c.slug === 'data_fechamento'), [columns])
  const valorCol       = useMemo(() => columns.find(c => c.slug === 'valor'), [columns])
  const valorFechCol   = useMemo(() => columns.find(c => c.slug === 'valor_fechamento'), [columns])
  const statusCol      = useMemo(() => columns.find(c => c.slug === 'status'), [columns])
  const origemCol      = useMemo(() => columns.find(c => c.slug === 'origem'), [columns])
  const isDraft = drawerRowId === '__new__'
  const drawerRow = useMemo(() => {
    if (isDraft) return { id: '__new__', ...draftValues }
    return rows.find(r => r.id === drawerRowId) || null
  }, [rows, drawerRowId, isDraft, draftValues])

  useEffect(() => {
    function onResize() { setIsMobile(window.innerWidth <= 860) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Mede a altura do cabeçalho fixo do CRM (mobile) e expõe em --crm-header-h,
  // para o container de cards receber padding-top exato — sem sobreposição e
  // sem espaço em branco, mesmo quando o card de resumo quebra de linha.
  useLayoutEffect(() => {
    if (!isMobile) {
      document.documentElement.style.removeProperty('--crm-header-h')
      return
    }
    const el = crmHeaderRef.current
    if (!el) return
    const measure = () => {
      document.documentElement.style.setProperty('--crm-header-h', `${Math.ceil(el.getBoundingClientRect().height)}px`)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => { ro.disconnect(); document.documentElement.style.removeProperty('--crm-header-h') }
  }, [isMobile])

  useEffect(() => { carregar() }, [activeEmpresaId])

  // Abre o drawer de um registro direto pela URL (?open=<id>) — usado ao
  // voltar de /precificacao/[id] com "Concluir" pro registro do CRM que
  // originou aquela precificação.
  useEffect(() => {
    if (loading) return
    const openId = searchParams.get('open')
    if (openId && rows.some((r) => r.id === openId)) {
      setDrawerRowId(openId)
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('open')
        return next
      }, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, rows])
  useEffect(() => { if (supabaseReady && activeEmpresaId) loadClientes() }, [activeEmpresaId])
  // Migração única: colunas ocultas que ficaram salvas no localStorage deste
  // navegador (modelo antigo) vão pro banco, se o escritório ainda não tiver
  // nenhuma coluna oculta lá — depois a chave local é apagada.
  useEffect(() => {
    if (loading || !supabaseReady || !activeEmpresaId || !columns.length) return
    const key = `crm_hidden_cols_${activeEmpresaId}`
    let ids = []
    try { ids = JSON.parse(localStorage.getItem(key) || '[]') } catch {}
    if (!Array.isArray(ids) || !ids.length) return
    try { localStorage.removeItem(key) } catch {}
    if (columns.some(c => c.oculta)) return
    const alvo = columns.filter(c => ids.includes(c.id))
    if (!alvo.length) return
    setColumns(prev => prev.map(c => ids.includes(c.id) ? { ...c, oculta: true } : c))
    supabase.from('crm_colunas').update({ oculta: true }).in('id', alvo.map(c => c.id))
      .then(({ error }) => { if (error) toast('Não foi possível salvar as colunas ocultas') })
  }, [loading, activeEmpresaId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function loadClientes() {
    const { data } = await supabase.from('clientes').select('id, nome').eq('empresa_id', activeEmpresaId).order('nome')
    setClientes(data || [])
  }

  async function carregar() {
    if (!supabaseReady || !activeEmpresaId) {
      setColumns(CRM_COLUMNS)
      setRows(CRM_ROWS)
      setLoading(false)
      return
    }
    setLoading(true)
    const [{ data: cols, error: colErr }, { data: lin, error: linErr }] = await Promise.all([
      supabase.from('crm_colunas').select('*').eq('empresa_id', activeEmpresaId).order('ordem', { ascending: true }),
      fetchAllRows(() => supabase.from('crm_linhas').select('*').eq('empresa_id', activeEmpresaId).order('created_at', { ascending: true }).order('id')),
    ])
    if (colErr || linErr) { toast('Não foi possível carregar o CRM'); setLoading(false); return }

    const hasFixed = (cols || []).some(c =>
      c.fixo === true || (c.opcoes != null && !Array.isArray(c.opcoes) && c.opcoes.fixed === true)
    )
    if (!cols || cols.length === 0 || !hasFixed) {
      await umaVezPorEmpresa(`seed:${activeEmpresaId}`, () => seedColunasPadrao(cols || []))
      const { data: lin2 } = await fetchAllRows(() => supabase.from('crm_linhas').select('*').eq('empresa_id', activeEmpresaId).order('created_at', { ascending: true }).order('id'))
      setRows((lin2 || []).map(flattenRow))
      return
    }

    // Insere colunas fixas que estejam faltando (adicionadas ao FIXED_COLS_DEF depois do seed inicial)
    let parsedCols = (cols || []).map(parseCol)
    const missing = FIXED_COLS_DEF.filter(def => !parsedCols.some(c => c.slug === def.slug || c.name === def.nome))
    if (missing.length > 0) {
      const payload = missing.map(c => ({
        empresa_id: activeEmpresaId, nome: c.nome, tipo: c.tipo, ordem: c.ordem, fixo: true,
        opcoes: { fixed: true, slug: c.slug, editableOptions: c.editableOptions !== false, items: c.items || [] },
      }))
      const newCols = await umaVezPorEmpresa(`faltando:${activeEmpresaId}`, async () => (
        await supabase.from('crm_colunas').insert(payload).select('*')
      ).data)
      if (newCols) parsedCols = [...parsedCols, ...newCols.map(parseCol)]
    }

    setColumns(parsedCols.sort((a, b) => a.ordem - b.ordem))
    setRows((lin || []).map(flattenRow))
    setLoading(false)
  }

  async function seedColunasPadrao(existingCols) {
    if (existingCols.length > 0) {
      await supabase.from('crm_colunas').delete().in('id', existingCols.map(c => c.id))
    }
    const basePayload = FIXED_COLS_DEF.map(c => ({
      empresa_id: activeEmpresaId, nome: c.nome, tipo: c.tipo, ordem: c.ordem,
      opcoes: { fixed: true, slug: c.slug, editableOptions: c.editableOptions !== false, items: c.items || [] },
    }))
    let { data: created, error } = await supabase
      .from('crm_colunas')
      .insert(basePayload.map(c => ({ ...c, fixo: true })))
      .select('*')
    if (error) {
      ;({ data: created, error } = await supabase
        .from('crm_colunas')
        .insert(basePayload)
        .select('*'))
    }
    if (error) { toast('Não foi possível preparar o CRM'); setLoading(false); return }
    setColumns(created.map(parseCol).sort((a, b) => a.ordem - b.ordem))
    setLoading(false)
  }

  // Efeito da troca de status nos campos de fechamento (a fonte única de fechamentos depende deles):
  // → "Fechado" sem popup: data de hoje (se vazia); "Fechado" → outro status: limpa data e
  // valor de fechamento (o gatilho da migration_069 faz o mesmo no banco).
  const idsFechamento = { status: statusCol?.id, dataFechamento: dataFechCol?.id, valorFechamento: valorFechCol?.id }
  function efeitoStatusNaDataFech(row, col, value) {
    if (col.slug !== 'status' || !row) return {}
    return efeitoTrocaStatus(row, idsFechamento, value, todayISO())
  }
  // Entrar em "Fechado" (tabela, gaveta, mobile) abre o popup do valor de fechamento;
  // nada é gravado até confirmar (Cancelar mantém o status anterior)
  function precisaPopupFechamento(row, col, value) {
    return col.slug === 'status' && !!valorFechCol && !!row && pedeFechamento(row[col.id], value)
  }

  async function updateCell(rowId, col, value) {
    const atual = rows.find(r => r.id === rowId)
    if (precisaPopupFechamento(atual, col, value)) {
      setPedidoFechamento({ row: atual, aplicar: (campos) => salvarCampos(rowId, campos) })
      return
    }
    return salvarCampos(rowId, { [col.id]: value, ...efeitoStatusNaDataFech(atual, col, value) })
  }

  async function salvarCampos(rowId, campos) {
    setRows(prev => prev.map(r => r.id === rowId ? { ...r, ...campos } : r))
    if (!supabaseReady || !activeEmpresaId) return
    const row = rows.find(r => r.id === rowId)
    const novosValores = { ...row, ...campos }
    delete novosValores.id
    const { error } = await supabase
      .from('crm_linhas')
      .update({ valores: novosValores, updated_at: new Date().toISOString() })
      .eq('id', rowId)
    if (error) toast('Não foi possível salvar')
    else { toast('Salvo automaticamente'); setFechVersao(v => v + 1) }
  }

  async function addRow() {
    const novosValores = {}
    columns.forEach(c => {
      if (c.slug === 'data_entrada') novosValores[c.id] = todayISO()
      else if (c.type === 'tags') novosValores[c.id] = []
      else if (c.type === 'money' || c.type === 'number') novosValores[c.id] = null
      else novosValores[c.id] = ''
    })
    if (!supabaseReady || !activeEmpresaId) {
      const id = 'r' + Date.now()
      setRows(prev => [...prev, { id, ...novosValores }])
      return
    }
    const { data, error } = await supabase
      .from('crm_linhas')
      .insert({ empresa_id: activeEmpresaId, valores: novosValores, created_by: user.id })
      .select('*').single()
    if (error) { toast('Não foi possível criar a linha'); return }
    setRows(prev => [...prev, flattenRow(data)])
    toast('Linha criada')
  }

  function openNewDraft() {
    const empty = {}
    // data de entrada = hoje, como na linha criada direto na tabela (addRow)
    columns.forEach(c => { empty[c.id] = c.slug === 'data_entrada' ? todayISO() : (c.type === 'tags' ? [] : null) })
    setDraftValues(empty)
    setDrawerRowId('__new__')
  }

  function hasDraftData(values) {
    return Object.values(values).some(v => Array.isArray(v) ? v.length > 0 : (v !== null && v !== undefined && v !== ''))
  }

  async function saveDraft() {
    const novosValores = { ...draftValues }
    if (!supabaseReady || !activeEmpresaId) {
      const id = 'r' + Date.now()
      setRows(prev => [...prev, { id, ...novosValores }])
      setDrawerRowId(null)
      setDraftValues({})
      return
    }
    const { data, error } = await supabase
      .from('crm_linhas')
      .insert({ empresa_id: activeEmpresaId, valores: novosValores, created_by: user.id })
      .select('*').single()
    if (error) { toast('Não foi possível criar a linha'); return }
    setRows(prev => [...prev, flattenRow(data)])
    toast('Linha criada')
    setFechVersao(v => v + 1)
    setDrawerRowId(null)
    setDraftValues({})
  }

  function closeDrawer() {
    if (isDraft) {
      if (hasDraftData(draftValues)) saveDraft()
      else { setDrawerRowId(null); setDraftValues({}) }
      return
    }
    setDrawerRowId(null)
  }

  async function removeRow(id) {
    if (drawerRowId === id) setDrawerRowId(null)
    setRows(prev => prev.filter(r => r.id !== id))
    if (!supabaseReady || !activeEmpresaId) return
    const { error } = await supabase.from('crm_linhas').delete().eq('id', id)
    if (error) { toast('Não foi possível remover'); carregar() }
    else { toast('Linha removida'); setFechVersao(v => v + 1) }
  }

  function openOptionsModal(col) {
    setOptionsModal(col)
    setOptionsForm([...(col.options || [])])
    setNewOptName('')
  }

  function addToOptionsForm() {
    const v = newOptName.trim()
    if (!v || optionsForm.find(o => o.value === v)) return
    setOptionsForm(f => [...f, { value: v, color: COLOR_OPTS[f.length % COLOR_OPTS.length] }])
    setNewOptName('')
  }

  async function confirmSaveOptions() {
    const col = optionsModal
    const newOptions = optionsForm
    setColumns(prev => prev.map(c => c.id !== col.id ? c : { ...c, options: newOptions }))
    setOptionsModal(null)
    setNewOptName('')
    if (!supabaseReady || !activeEmpresaId) return
    const opcoes = col.fixed
      ? { fixed: true, slug: col.slug, editableOptions: true, items: newOptions }
      : newOptions
    const { error } = await supabase.from('crm_colunas').update({ opcoes }).eq('id', col.id)
    if (error) toast('Não foi possível salvar as opções')
    else toast('Opções salvas')
  }

  function openNewColumn() { setColForm({ name: '', type: 'text', options: [] }); setColModal('new') }

  async function confirmNewColumn() {
    if (!colForm.name.trim()) return
    const opcoes = colForm.type === 'select'
      ? (colForm.options.length ? colForm.options : [{ value: 'Nova opção', color: 'gray' }])
      : []
    if (!supabaseReady || !activeEmpresaId) {
      const id = 'c_' + Date.now()
      setColumns(prev => [...prev, { id, name: colForm.name.trim(), type: colForm.type, width: null, oculta: false, fixed: false, slug: null, editableOptions: true, options: opcoes, ordem: prev.length }])
      setColModal(null); return
    }
    const { data, error } = await supabase.from('crm_colunas').insert({
      empresa_id: activeEmpresaId, nome: colForm.name.trim(), tipo: colForm.type, ordem: columns.length, opcoes,
    }).select('*').single()
    if (error) { toast('Não foi possível criar a coluna'); return }
    setColumns(prev => [...prev, { id: data.id, name: data.nome, type: data.tipo, width: null, oculta: false, fixed: false, slug: null, editableOptions: true, options: Array.isArray(data.opcoes) ? data.opcoes : [], ordem: data.ordem }])
    setColModal(null)
    toast('Coluna criada')
  }

  function openEditColumn(col) {
    if (col.fixed) return
    setColForm({ name: col.name, type: col.type, options: col.options || [] })
    setColModal(col.id)
  }

  async function confirmEditColumn() {
    const colId = colModal
    if (!colForm.name.trim()) return
    const opcoes = colForm.type === 'select' ? colForm.options : []
    setColumns(prev => prev.map(c => c.id === colId ? { ...c, name: colForm.name.trim(), type: colForm.type, options: opcoes } : c))
    setColModal(null)
    if (!supabaseReady || !activeEmpresaId) return
    const { error } = await supabase.from('crm_colunas').update({ nome: colForm.name.trim(), tipo: colForm.type, opcoes }).eq('id', colId)
    if (error) toast('Não foi possível salvar a coluna')
    else toast('Coluna atualizada')
  }

  // Exclui a coluna e tira os dados dela de todos os registros — numa transação,
  // pela função crm_excluir_coluna (migration_035): a API não remove chave de
  // JSON num update. Fixas não se excluem (a função também recusa).
  async function removeColumn(colId) {
    const col = columns.find(c => c.id === colId)
    if (!col || col.fixed) return
    setColModal(null)
    if (supabaseReady && activeEmpresaId) {
      const { error } = await supabase.rpc('crm_excluir_coluna', { p_coluna: colId })
      if (error) { console.error('[crm] excluir coluna', error); toast('Não foi possível excluir a coluna'); return }
    }
    setColumns(prev => prev.filter(c => c.id !== colId))
    setRows(prev => prev.map(r => { if (!(colId in r)) return r; const { [colId]: _fora, ...resto } = r; return resto }))
    toast('Coluna excluída')
  }

  function addOptionToForm() {
    const v = addOptInput.trim()
    if (!v) return
    setColForm(f => ({ ...f, options: [...f.options, { value: v, color: addOptColor }] }))
    setAddOptInput('')
    setAddOptColor(c => COLOR_OPTS[(COLOR_OPTS.indexOf(c) + 1) % COLOR_OPTS.length])
  }
  function removeOptionFromForm(value) {
    setColForm(f => ({ ...f, options: f.options.filter(o => o.value !== value) }))
  }

  const isEditingColumn = colModal && colModal !== 'new'

  const sorted = useMemo(() => {
    if (!dataEntradaCol) return rows
    const dir = isMobile ? -1 : 1
    return [...rows].sort((a, b) => {
      const aD = a[dataEntradaCol.id] || ''
      const bD = b[dataEntradaCol.id] || ''
      return aD < bD ? -dir : aD > bD ? dir : 0
    })
  }, [rows, dataEntradaCol, isMobile])

  function toggleColFilterOpen(colId, isDate) {
    setOpenColFilter(prev => {
      const next = prev === colId ? null : colId
      if (next && isDate) {
        setColDateDraft(d => ({ ...d, [colId]: colDateFilters[colId] || { start: '', end: '' } }))
      }
      return next
    })
  }

  function toggleColSelectValue(colId, value) {
    setColSelectFilters(prev => {
      const set = new Set(prev[colId] || [])
      if (set.has(value)) set.delete(value)
      else set.add(value)
      return { ...prev, [colId]: set }
    })
  }

  function clearColSelectFilter(colId) {
    setColSelectFilters(prev => {
      const next = { ...prev }
      delete next[colId]
      return next
    })
  }

  // Limpa o período da coluna (aplicado + rascunho) e fecha o popover
  function clearColDateFilter(colId) {
    setColDateFilters(prev => { const next = { ...prev }; delete next[colId]; return next })
    setColDateDraft(prev => { const next = { ...prev }; delete next[colId]; return next })
    setOpenColFilter(null)
  }

  function applyColDateFilter(colId) {
    setColDateFilters(prev => ({ ...prev, [colId]: colDateDraft[colId] }))
    setOpenColFilter(null)
  }

  function clearColFilters() {
    setColSelectFilters({})
    setColDateFilters({})
    setColDateDraft({})
  }

  // Opções de filtro por coluna: só os valores que de fato aparecem nos dados, mantendo cor/ordem configuradas.
  const colFilterOptions = useMemo(() => {
    const map = {}
    SELECT_FILTER_SLUGS.forEach(slug => {
      const col = columns.find(c => c.slug === slug)
      if (!col) return
      const found = new Set()
      rows.forEach(r => { const v = r[col.id]; if (v) found.add(v) })
      const ordered = (col.options || []).filter(o => found.has(o.value))
      const extra = [...found].filter(v => !ordered.some(o => o.value === v)).map(v => ({ value: v, color: 'gray' }))
      map[col.id] = [...ordered, ...extra]
    })
    return map
  }, [rows, columns])

  // inclui os filtros de período — antes só contava os de seleção, e com só uma
  // data aplicada o botão "Limpar filtros" nem aparecia
  const hasColFilters = Object.values(colSelectFilters).some(s => s && s.size > 0)
    || Object.values(colDateFilters).some(d => d?.start && d?.end)
    || Object.values(colDateFilters).some(r => r && r.start && r.end)

  const filtered = useMemo(() => sorted.filter(r => {
    if (search) {
      const hay = Object.values(r).map(v => Array.isArray(v) ? v.join(' ') : String(v ?? '')).join(' ').toLowerCase()
      if (!hay.includes(search.toLowerCase())) return false
    }
    for (const colId in colSelectFilters) {
      const set = colSelectFilters[colId]
      if (set && set.size > 0 && !set.has(r[colId])) return false
    }
    for (const colId in colDateFilters) {
      const range = colDateFilters[colId]
      if (!range || !range.start || !range.end) continue
      const s = parseDateStr(range.start)
      const e = parseDateStr(range.end)
      if (!s || !e) continue
      const eod = new Date(e.getFullYear(), e.getMonth(), e.getDate(), 23, 59, 59, 999)
      if (!inPeriod(r[colId], [s, eod])) return false
    }
    return true
  }), [sorted, search, colSelectFilters, colDateFilters])

  // Fechamentos YTD (01/01 até hoje) vêm da fonte única no banco; recarrega após cada gravação.
  useEffect(() => {
    if (!supabaseReady || !activeEmpresaId) return
    let vivo = true
    resumoFechamentos({ empresaId: activeEmpresaId }).then(({ data, error }) => {
      if (!vivo) return
      if (error) { toast('Não foi possível carregar os fechamentos'); return }
      setFechYtd(data[activeEmpresaId] || FECHAMENTOS_VAZIO)
    })
    return () => { vivo = false }
  }, [activeEmpresaId, fechVersao]) // eslint-disable-line react-hooks/exhaustive-deps

  // Resumo YTD: sempre todos os registros da empresa no ano atual, ignora filtros da tabela.
  // Pedidos usa data_entrada (em memória); Fechamentos/Ticket médio vêm de fn_fechamentos_periodo.
  const currentYear = new Date().getFullYear()
  const ytdSummary = useMemo(() => {
    const yearPrefix = String(currentYear)

    const count = dataEntradaCol
      ? rows.filter(r => typeof r[dataEntradaCol.id] === 'string' && r[dataEntradaCol.id].startsWith(yearPrefix)).length
      : 0

    const fech = (supabaseReady && activeEmpresaId)
      ? fechYtd
      : somarFechamentos(fechamentosLocais(rows, { status: statusCol?.id, dataFechamento: dataFechCol?.id, valor: valorCol?.id, valorFechamento: valorFechCol?.id }))

    // ticket = valor de fechamento ÷ fechados com valor > 0 (vazio e R$ 0 ficam fora; 071)
    const total = fech && fech.qtd > 0 ? fech.valor : null
    const avg = fech ? ticketMedio(fech.valor, fech.qtdComValor) : null

    return { count, total, avg }
  }, [rows, fechYtd, activeEmpresaId, dataEntradaCol, dataFechCol, valorCol, valorFechCol, statusCol, currentYear])

  // Scroll infinito (mobile): janeia a lista já carregada em memória, sem nova consulta ao banco.
  useEffect(() => { setMobileVisibleCount(20) }, [filtered])

  const mobileRows = useMemo(() => filtered.slice(0, mobileVisibleCount), [filtered, mobileVisibleCount])
  const hasMoreMobile = mobileVisibleCount < filtered.length

  useEffect(() => {
    if (!isMobile || !hasMoreMobile) return
    const el = loadMoreRef.current
    if (!el) return
    const obs = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) {
        setLoadingMoreMobile(true)
        setTimeout(() => {
          setMobileVisibleCount(c => c + 20)
          setLoadingMoreMobile(false)
        }, 300)
      }
    }, { rootMargin: '200px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [isMobile, hasMoreMobile])

  // Ao terminar de carregar os dados, rola a tabela para o registro mais recente (fim da lista).
  useEffect(() => {
    if (!loading && rows.length > 0 && tableRef.current) {
      tableRef.current.scrollTop = tableRef.current.scrollHeight
    }
  }, [loading])

  // Ao mudar qualquer filtro de coluna, rola de volta para o fim da lista filtrada.
  useEffect(() => {
    if (tableRef.current) {
      tableRef.current.scrollTop = tableRef.current.scrollHeight
    }
  }, [colSelectFilters, colDateFilters])

  const visibleCols = useMemo(() => columns.filter(c => !c.oculta), [columns])
  const hiddenCols = useMemo(() => new Set(columns.filter(c => c.oculta).map(c => c.id)), [columns])

  // ── Seleção para ações em massa ──
  // Só vale o que está visível: se um filtro esconde um registro selecionado,
  // ele sai da seleção (nenhuma ação em massa atinge o que não se vê).
  useEffect(() => {
    setSelecionados(prev => {
      if (!prev.size) return prev
      const visiveis = new Set(filtered.map(r => r.id))
      const next = new Set([...prev].filter(id => visiveis.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [filtered])
  const idsSelecionados = useMemo(() => filtered.filter(r => selecionados.has(r.id)).map(r => r.id), [filtered, selecionados])
  const todosMarcados = filtered.length > 0 && idsSelecionados.length === filtered.length
  const algunsMarcados = idsSelecionados.length > 0 && !todosMarcados

  function toggleSelecionado(id) {
    setSelecionados(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function toggleTodos() {
    setSelecionados(todosMarcados ? new Set() : new Set(filtered.map(r => r.id)))
  }
  function limparSelecao() {
    setSelecionados(new Set())
    setBulkMenu(null)
  }

  async function recarregarLinhas(ids) {
    const res = await Promise.all(emLotes(ids).map(lote => supabase.from('crm_linhas').select('*').in('id', lote)))
    const porId = new Map()
    res.forEach(r => (r.data || []).forEach(l => porId.set(l.id, flattenRow(l))))
    setRows(prev => prev.map(r => porId.get(r.id) || r))
  }

  // Um único UPDATE no banco (crm_linhas_atualizar_em_massa, migration_024):
  // merge do valor no jsonb de cada linha + regra da data de fechamento,
  // com a RLS do usuário logado. Devolve quantas linhas foram atualizadas.
  async function aplicarEmMassa(col, value, idsConfirmados = null) {
    const ids = idsConfirmados || idsSelecionados
    setBulkMenu(null)
    if (!ids.length || !col) return
    // → "Fechado": cada negócio usa o valor da proposta; sem proposta fica de fora.
    // Primeiro a confirmação (explica e lista os que serão pulados).
    const fechando = col.slug === 'status' && value === 'Fechado' && !!valorFechCol
    if (fechando && !idsConfirmados) {
      const { aplicar, pulados } = separarFechamentoEmMassa(rows, ids, { status: statusCol?.id, proposta: valorCol?.id, cliente: clienteCol?.id })
      setConfirmaFechMassa({ col, value, aplicar, pulados })
      return
    }
    if (!supabaseReady || !activeEmpresaId) {
      setRows(prev => prev.map(r => {
        if (!ids.includes(r.id)) return r
        const extra = efeitoStatusNaDataFech(r, col, value)
        if (fechando && !temValor(r[valorFechCol.id])) extra[valorFechCol.id] = numeroOuNulo(r[valorCol?.id])
        return { ...r, [col.id]: value, ...extra }
      }))
      return
    }
    setBulkSalvando(true)
    const { data: n, error } = await supabase.rpc('crm_linhas_atualizar_em_massa', {
      p_ids: ids, p_patch: { [col.id]: value }, p_hoje: todayISO(),
    })
    if (error) {
      console.error('[crm] ação em massa falhou', error)
      toast('Não foi possível atualizar os registros')
      setBulkSalvando(false)
      return
    }
    await recarregarLinhas(ids)
    setFechVersao(v => v + 1)
    setBulkSalvando(false)
    toast(n === ids.length
      ? `${n} ${n === 1 ? 'registro atualizado' : 'registros atualizados'}`
      : `${n} de ${ids.length} registros atualizados — os demais você não tem permissão para editar`)
  }

  async function excluirEmMassa() {
    const ids = idsSelecionados
    if (!ids.length) return
    if (!supabaseReady || !activeEmpresaId) {
      setRows(prev => prev.filter(r => !ids.includes(r.id)))
      limparSelecao()
      return
    }
    setBulkSalvando(true)
    // .select('id') devolve só o que a RLS deixou de fato apagar
    const res = await Promise.all(emLotes(ids).map(lote => supabase.from('crm_linhas').delete().in('id', lote).select('id')))
    const apagados = new Set(res.flatMap(r => (r.data || []).map(x => x.id)))
    const erro = res.find(r => r.error)?.error
    if (erro) console.error('[crm] exclusão em massa falhou', erro)
    setRows(prev => prev.filter(r => !apagados.has(r.id)))
    if (drawerRowId && apagados.has(drawerRowId)) setDrawerRowId(null)
    limparSelecao()
    setFechVersao(v => v + 1)
    setBulkSalvando(false)
    const n = apagados.size
    toast(n === ids.length
      ? `${n} ${n === 1 ? 'registro excluído' : 'registros excluídos'}`
      : `${n} de ${ids.length} registros excluídos — os demais não puderam ser excluídos`)
  }

  // Config de colunas (oculta/largura) é do escritório: grava em crm_colunas.
  async function salvarConfigColunas(ids, patch) {
    setColumns(prev => prev.map(c => ids.includes(c.id) ? { ...c, ...patch } : c))
    if (!supabaseReady || !activeEmpresaId || !ids.length) return
    const dbPatch = {}
    if ('oculta' in patch) dbPatch.oculta = patch.oculta
    if ('width' in patch) dbPatch.largura = patch.width
    const { error } = await supabase.from('crm_colunas').update(dbPatch).in('id', ids)
    if (error) toast('Não foi possível salvar a configuração das colunas')
  }

  function toggleColVis(colId) {
    const col = columns.find(c => c.id === colId)
    if (col) salvarConfigColunas([colId], { oculta: !col.oculta })
  }

  // ── largura: arrastar a borda direita do cabeçalho (só desktop/tabela) ──
  const COL_MIN_W = 60, COL_MAX_W = 800
  function startColResize(e, col) {
    e.preventDefault()
    e.stopPropagation()
    const th = e.currentTarget.parentElement
    const inicioX = e.clientX
    const inicioW = th.getBoundingClientRect().width
    let largura = Math.round(inicioW)
    const handle = e.currentTarget
    handle.setPointerCapture?.(e.pointerId)
    document.body.classList.add('crm-col-resizing')
    function mover(ev) {
      largura = Math.min(COL_MAX_W, Math.max(COL_MIN_W, Math.round(inicioW + ev.clientX - inicioX)))
      setColumns(prev => prev.map(c => c.id === col.id ? { ...c, width: largura } : c))
    }
    function soltar() {
      handle.removeEventListener('pointermove', mover)
      handle.removeEventListener('pointerup', soltar)
      handle.removeEventListener('pointercancel', soltar)
      document.body.classList.remove('crm-col-resizing')
      salvarConfigColunas([col.id], { width: largura })
    }
    handle.addEventListener('pointermove', mover)
    handle.addEventListener('pointerup', soltar)
    handle.addEventListener('pointercancel', soltar)
  }

  function changeDensity(d) {
    setDensity(d)
    try { localStorage.setItem('crm_density', d) } catch {}
  }

  function reorderColumns(draggedId, targetId, position) {
    if (draggedId === targetId) return
    const fromIdx = columns.findIndex(c => c.id === draggedId)
    if (fromIdx === -1 || !columns.some(c => c.id === targetId)) return
    const list = [...columns]
    const [moved] = list.splice(fromIdx, 1)
    let insertIdx = list.findIndex(c => c.id === targetId)
    if (position === 'after') insertIdx += 1
    list.splice(insertIdx, 0, moved)
    const reordered = list.map((c, i) => ({ ...c, ordem: i }))
    setColumns(reordered)
    if (supabaseReady && activeEmpresaId) {
      // await é obrigatório: o query builder do supabase-js só envia a
      // requisição quando é aguardado — antes a ordem nunca era gravada.
      Promise.all(reordered.map(c => supabase.from('crm_colunas').update({ ordem: c.ordem }).eq('id', c.id)))
        .then(res => { if (res.some(r => r.error)) toast('Não foi possível salvar a ordem das colunas') })
    }
  }

  function resetColDrag() {
    setDragColId(null)
    setDragOverColId(null)
    setDragOverPos(null)
  }

  function handleColDragStart(e, colId) {
    setDragColId(colId)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', colId)
  }

  function handleColDragOver(e, colId) {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (colId === dragColId) return
    const rect = e.currentTarget.getBoundingClientRect()
    const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    setDragOverColId(colId)
    setDragOverPos(position)
  }

  function handleColDrop(e, colId) {
    e.preventDefault()
    if (dragColId && dragColId !== colId) reorderColumns(dragColId, colId, dragOverPos || 'before')
    resetColDrag()
  }

  if (loading) return (
    <div className="page-header">
      <div className="page-title">CRM</div>
      <div className="page-sub">Carregando seus registros…</div>
    </div>
  )

  return (
    <>
      <div className="crm-header-fixed" ref={crmHeaderRef}>
      <div className="page-header between">
        <div>
          <div className="page-title">CRM</div>
          <div className="page-sub">Todo pedido de orçamento, em um lugar só.</div>
        </div>
        <button className="btn-primary crm-new-btn" onClick={openNewDraft}><IconPlus /> Novo registro</button>
      </div>

      <div className="crm-toolbar">
        <div className="crm-toolbar-left">
          <div className="crm-search">
            <IconSearch />
            <input placeholder="Buscar…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          {hasColFilters && (
            <button className="crm-clear-filters-btn" onClick={clearColFilters}>
              <IconClose /> Limpar filtros
            </button>
          )}
        </div>
        <div className="crm-toolbar-right">
          <div className="crm-col-vis-wrap">
            <button className={`crm-addcol-btn crm-col-vis-btn${colVisOpen ? ' active' : ''}`} onClick={() => setColVisOpen(v => !v)}>
              <svg viewBox="0 0 24 24"><path d="M3 9h18M3 15h18M9 3v18M15 3v18" /></svg>
              Colunas{hiddenCols.size > 0 ? ` (${columns.length - hiddenCols.size}/${columns.length})` : ''}
            </button>
            {colVisOpen && (
              <>
                <div className="crm-col-vis-scrim" onClick={() => setColVisOpen(false)} />
                <div className="crm-col-vis-dropdown">
                  <div className="crm-col-vis-title">Colunas visíveis</div>
                  {columns.map(c => {
                    const visible = !hiddenCols.has(c.id)
                    return (
                      <div
                        key={c.id}
                        className={[
                          'crm-colpanel-row',
                          visible ? '' : 'hidden-col',
                          dragColId === c.id ? 'dragging' : '',
                          dragOverColId === c.id && dragOverPos === 'before' ? 'drag-over-before' : '',
                          dragOverColId === c.id && dragOverPos === 'after' ? 'drag-over-after' : '',
                        ].filter(Boolean).join(' ')}
                        draggable
                        onDragStart={e => handleColDragStart(e, c.id)}
                        onDragOver={e => handleColDragOver(e, c.id)}
                        onDrop={e => handleColDrop(e, c.id)}
                        onDragEnd={resetColDrag}
                      >
                        <span className="crm-col-vis-grip" aria-hidden="true"><IconGrip /></span>
                        <span className="crm-col-vis-name">{c.name}</span>
                        <button
                          type="button"
                          className="crm-col-vis-eye"
                          onClick={() => toggleColVis(c.id)}
                          aria-label={visible ? 'Ocultar coluna' : 'Mostrar coluna'}
                        >
                          {visible ? <IconEye /> : <IconEyeOff />}
                        </button>
                        {/* só colunas personalizadas; aparece no hover da linha (fixas não se excluem) */}
                        {!c.fixed && (
                          <button
                            type="button"
                            className="crm-col-vis-del"
                            onClick={() => setDeleteConfirm({ type: 'col', id: c.id, nome: c.name })}
                            title="Excluir coluna"
                            aria-label={`Excluir coluna ${c.name}`}
                          >
                            <IconTrash />
                          </button>
                        )}
                        {c.fixed && <span className="crm-col-vis-del-espaco" aria-hidden="true" />}
                      </div>
                    )
                  })}
                  {hiddenCols.size > 0 && (
                    <button className="crm-col-vis-reset" onClick={() => salvarConfigColunas([...hiddenCols], { oculta: false })}>
                      Mostrar todas
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
          <button className="crm-addcol-btn" onClick={openNewColumn}><IconPlus /> Nova coluna</button>
          <div className="crm-density-toggle" role="group" aria-label="Densidade da tabela">
            {[['compact', 'Compacto', IconDensityCompact], ['default', 'Padrão', IconDensityDefault]].map(([d, lbl, Icon]) => (
              <button
                key={d}
                type="button"
                className={`crm-density-btn${density === d ? ' active' : ''}`}
                onClick={() => changeDensity(d)}
                aria-pressed={density === d}
                title={lbl}
              >
                <Icon />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* DESKTOP: tabela */}
      <div className={`crm-table-wrap density-${density}${idsSelecionados.length ? ' crm-has-selection' : ''}`} ref={tableRef}>
        <table
          className="crm-table"
          style={{ width: LARGURA_SEL + LARGURA_ACOES + visibleCols.reduce((s, c) => s + larguraColuna(c, density), 0) }}
        >
          <thead>
            <tr>
              <th className="th-sel">
                <input
                  type="checkbox"
                  ref={el => { if (el) el.indeterminate = algunsMarcados }}
                  checked={todosMarcados}
                  onChange={toggleTodos}
                  aria-label="Selecionar todos os registros visíveis"
                  title="Selecionar todos os registros visíveis"
                />
              </th>
              {visibleCols.map(c => {
                const isSelectFilter = SELECT_FILTER_SLUGS.includes(c.slug)
                const isDateFilter = DATE_FILTER_SLUGS.includes(c.slug)
                const hasFilter = isSelectFilter || isDateFilter
                const active = isSelectFilter
                  ? (colSelectFilters[c.id]?.size > 0)
                  : !!(colDateFilters[c.id]?.start && colDateFilters[c.id]?.end)
                return (
                  <th key={c.id} data-col={c.slug || undefined} className={`th-resizable${c.width ? ' th-has-width' : ''}`}
                    style={(w => ({ width: w, minWidth: w, maxWidth: w }))(larguraColuna(c, density))}>
                    <div className="th-content">
                      {c.fixed ? (
                        <span className="th-label th-fixed">{c.name}</span>
                      ) : (
                        <span className="th-label" onClick={e => { e.stopPropagation(); openEditColumn(c) }}>
                          {c.name}
                          <IconEdit className="th-edit-icon" />
                        </span>
                      )}
                      {hasFilter && (
                        <ColFilterButton
                          col={c}
                          isSelectFilter={isSelectFilter}
                          isDateFilter={isDateFilter}
                          active={active}
                          isOpen={openColFilter === c.id}
                          options={colFilterOptions[c.id] || []}
                          selectedSet={colSelectFilters[c.id]}
                          draft={colDateDraft[c.id] || { start: '', end: '' }}
                          onToggleOpen={() => toggleColFilterOpen(c.id, isDateFilter)}
                          onClose={() => setOpenColFilter(null)}
                          onClearSelect={() => clearColSelectFilter(c.id)}
                          onToggleValue={value => toggleColSelectValue(c.id, value)}
                          onDraftChange={next => setColDateDraft(d => ({ ...d, [c.id]: next }))}
                          onApplyDate={() => applyColDateFilter(c.id)}
                          onClearDate={() => clearColDateFilter(c.id)}
                        />
                      )}
                    </div>
                    {/* arrastar ajusta a largura; duplo clique volta pra automática */}
                    <span
                      className="th-resize-handle"
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`Ajustar largura da coluna ${c.name}`}
                      title="Arraste para ajustar a largura · duplo clique para automática"
                      onPointerDown={e => startColResize(e, c)}
                      onClick={e => e.stopPropagation()}
                      onDoubleClick={e => { e.stopPropagation(); salvarConfigColunas([c.id], { width: null }) }}
                    />
                  </th>
                )
              })}
              <th className="th-actions" />
            </tr>
          </thead>
          <tbody>
            {filtered.map(row => (
              <tr key={row.id} className={selecionados.has(row.id) ? 'is-selected' : undefined}>
                <td className="td-sel">
                  <input type="checkbox" checked={selecionados.has(row.id)} onChange={() => toggleSelecionado(row.id)} aria-label="Selecionar registro" />
                </td>
                {visibleCols.map(col => (
                  <td key={col.id} data-col={col.slug || undefined} data-tipo={col.type}>
                    <InlineCell
                      row={row}
                      col={col}
                      isEditing={activeCell?.rowId === row.id && activeCell?.colId === col.id}
                      onActivate={() => setActiveCell({ rowId: row.id, colId: col.id })}
                      onCommit={v => { updateCell(row.id, col, v); setActiveCell(null) }}
                      onSaveImmediate={v => updateCell(row.id, col, v)}
                      clientes={clientes}
                      activeEmpresaId={activeEmpresaId}
                      onClientCreate={newClient => setClientes(prev => [...prev, newClient].sort((a, b) => a.nome.localeCompare(b.nome)))}
                      onEditOptions={col => { setActiveCell(null); openOptionsModal(col) }}
                    />
                  </td>
                ))}
                <td className="td-actions">
                  <div className="row-actions">
                    <button
                      className="row-open-btn"
                      onClick={() => setDrawerRowId(row.id)}
                      aria-label="Abrir detalhes"
                      title="Abrir detalhes"
                    >
                      <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6" /></svg>
                    </button>
                    <button
                      className="row-del-btn"
                      onClick={e => {
                        e.stopPropagation()
                        const nome = clienteCol ? row[clienteCol.id] : null
                        setDeleteConfirm({ type: 'row', id: row.id, nome })
                      }}
                      aria-label="Excluir"
                    >
                      <svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" /></svg>
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {/* Linha fantasma */}
            {!search && !hasColFilters && (
              <tr className="crm-phantom-row" onClick={addRow} title="Clique para adicionar registro">
                <td className="td-sel" />
                {visibleCols.map(col => (
                  <td key={col.id} data-col={col.slug || undefined}>
                    {col.slug === 'data_entrada' && (
                      <span className="cell-phantom">{fmtDate(todayISO())}</span>
                    )}
                  </td>
                ))}
                <td className="td-actions" />
              </tr>
            )}
          </tbody>
        </table>
        {filtered.length === 0 && <div className="crm-empty">Nenhum registro encontrado.</div>}
      </div>

      {/* Resumo do ano atual (YTD), independente dos filtros da tabela */}
      <div className="crm-summary-card">
        <span className="crm-summary-badge">Ano atual · {currentYear}</span>
        <div className="crm-summary-item">
          <span className="crm-summary-label">Pedidos</span>
          <span className="crm-summary-dot">·</span>
          <span className="crm-summary-value">{ytdSummary.count > 0 ? ytdSummary.count : '—'}</span>
        </div>
        <div className="crm-summary-item">
          <span className="crm-summary-label">Fechamentos</span>
          <span className="crm-summary-dot">·</span>
          <span className="crm-summary-value">{ytdSummary.total !== null ? fmtMoney(ytdSummary.total) : '—'}</span>
        </div>
        <div className="crm-summary-item">
          <span className="crm-summary-label">Ticket médio</span>
          <span className="crm-summary-dot">·</span>
          <span className="crm-summary-value">{ytdSummary.avg !== null ? fmtMoney(ytdSummary.avg) : '—'}</span>
        </div>
      </div>
      </div>

      {/* MOBILE: cards */}
      <div className={`crm-cards${idsSelecionados.length ? ' crm-has-selection' : ''}`}>
        {(isMobile ? mobileRows : filtered).map(row => (
          <div className="crm-card" key={row.id} onClick={() => setDrawerRowId(row.id)}>
            <button
              className="crm-card-del"
              onClick={e => { e.stopPropagation(); removeRow(row.id) }}
              aria-label="Excluir"
            >
              <svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" /></svg>
            </button>
            <div className="crm-card-row1">
              <label className="crm-card-sel" onClick={e => e.stopPropagation()}>
                <input type="checkbox" checked={selecionados.has(row.id)} onChange={() => toggleSelecionado(row.id)} aria-label="Selecionar registro" />
              </label>
              <span className="crm-card-name">{(clienteCol ? row[clienteCol.id] : null) || 'Sem nome'}</span>
              {statusCol && renderCellValue(row, statusCol)}
            </div>
            <div className="crm-card-row2">
              <span className="crm-card-date">{dataEntradaCol ? (fmtDate(row[dataEntradaCol.id]) || '—') : ''}</span>
              <span className="crm-card-value">
                {valorCol ? (temValor(row[valorCol.id]) ? fmtMoney(row[valorCol.id]) : '—') : ''}
                {valorFechCol && temValor(row[valorFechCol.id]) && (
                  <span className="crm-card-fech"> · fechou {fmtMoney(row[valorFechCol.id])}</span>
                )}
              </span>
            </div>
            {origemCol && (
              <div className="crm-card-row3">{renderCellValue(row, origemCol)}</div>
            )}
          </div>
        ))}
        {filtered.length === 0 && <div className="crm-empty">Nenhum registro encontrado.</div>}
        {isMobile && hasMoreMobile && (
          <div ref={loadMoreRef} className="crm-cards-sentinel">
            {loadingMoreMobile && <span className="crm-cards-spinner" aria-label="Carregando mais" />}
          </div>
        )}
      </div>

      {idsSelecionados.length === 0 && (
        <button className="fab" onClick={openNewDraft} aria-label="Novo registro"><IconPlus /></button>
      )}

      {idsSelecionados.length > 0 && (
        <>
          <div className="crm-bulk-spacer" />
          {bulkMenu && <div className="crm-bulk-scrim" onClick={() => setBulkMenu(null)} />}
          <div className="crm-bulk-bar" role="toolbar" aria-label="Ações em massa">
            <span className="crm-bulk-count">
              <strong>{idsSelecionados.length}</strong> {idsSelecionados.length === 1 ? 'selecionado' : 'selecionados'}
            </span>
            {[
              { key: 'status', label: 'Status', cols: [statusCol] },
              { key: 'proposta', label: 'Recebeu proposta?', cols: [columns.find(c => c.slug === 'proposta')] },
              { key: 'classificar', label: 'Classificar', cols: ['segmento', 'tipo_projeto', 'origem'].map(sl => columns.find(c => c.slug === sl)) },
            ].map(({ key, label, cols }) => {
              const lista = cols.filter(c => c && (c.options || []).length)
              if (!lista.length) return null
              return (
                <div className="crm-bulk-wrap" key={key}>
                  <button
                    type="button"
                    className={`crm-bulk-btn${bulkMenu === key ? ' open' : ''}`}
                    onClick={() => setBulkMenu(m => m === key ? null : key)}
                    disabled={bulkSalvando}
                    aria-expanded={bulkMenu === key}
                  >
                    {label}
                  </button>
                  {bulkMenu === key && (
                    <div className="crm-bulk-menu" role="menu">
                      {lista.map(col => (
                        <div key={col.id}>
                          {lista.length > 1 && <div className="crm-bulk-menu-title">{col.name}</div>}
                          {col.options.map(o => (
                            <button key={o.value} type="button" role="menuitem" className="crm-bulk-opt" onClick={() => aplicarEmMassa(col, o.value)}>
                              <span className={`pill ${pillClass(col, o.value)}`}>{o.value}</span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
            <button
              type="button"
              className="crm-bulk-btn danger"
              onClick={() => { setBulkMenu(null); setDeleteConfirm({ type: 'bulk', count: idsSelecionados.length }) }}
              disabled={bulkSalvando}
            >
              Excluir
            </button>
            <button type="button" className="crm-bulk-close" onClick={limparSelecao} aria-label="Limpar seleção" title="Limpar seleção">
              <IconClose />
            </button>
          </div>
        </>
      )}

      {/* Drawer de detalhe */}
      {drawerRow && (
        <CRMDrawer
          row={drawerRow}
          columns={columns}
          isNew={isDraft}
          onClose={closeDrawer}
          onSave={isDraft ? saveDraft : closeDrawer}
          onUpdateCell={(col, value) => {
            if (isDraft) {
              if (precisaPopupFechamento(drawerRow, col, value)) {
                setPedidoFechamento({ row: drawerRow, aplicar: (campos) => setDraftValues(prev => ({ ...prev, ...campos })) })
              } else setDraftValues(prev => ({ ...prev, [col.id]: value, ...efeitoStatusNaDataFech(prev, col, value) }))
            } else updateCell(drawerRow.id, col, value)
          }}
          onAddOption={openOptionsModal}
          onDelete={() => {
            if (isDraft) { setDrawerRowId(null); setDraftValues({}) }
            else removeRow(drawerRow.id)
          }}
          clientes={clientes}
          user={user}
          activeEmpresaId={activeEmpresaId}
          onClientCreate={newClient => setClientes(prev => [...prev, newClient].sort((a, b) => a.nome.localeCompare(b.nome)))}
        />
      )}

      {/* Modal editar opções de select */}
      {optionsModal && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setOptionsModal(null) }}>
          <div className="modal">
            <div className="modal-title">Opções — {optionsModal.name}</div>
            <div className="modal-field">
              <label className="modal-label">Opções atuais</label>
              <div className="col-options-list">
                {optionsForm.length === 0 && (
                  <span style={{ color: 'var(--ink-40)', fontSize: 13 }}>Nenhuma opção</span>
                )}
                {optionsForm.map((o, i) => (
                  <span key={i} className={`pill pill-${o.color} col-option-pill`}>
                    <span className="dot" />{o.value}
                    <button onClick={() => setOptionsForm(f => f.filter((_, j) => j !== i))}><IconClose /></button>
                  </span>
                ))}
              </div>
            </div>
            <div className="modal-field">
              <label className="modal-label">Adicionar opção</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="modal-input"
                  placeholder="Nome da opção…"
                  value={newOptName}
                  onChange={e => setNewOptName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') addToOptionsForm() }}
                  style={{ flex: 1 }}
                />
                <button className="col-option-add" onClick={addToOptionsForm} style={{ flexShrink: 0 }}>
                  <IconPlus /> Adicionar
                </button>
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setOptionsModal(null)}>Cancelar</button>
              <button className="btn-confirm" onClick={confirmSaveOptions}>Salvar</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal coluna */}
      {colModal && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setColModal(null) }}>
          <div className="modal">
            <div className="modal-title">{isEditingColumn ? 'Editar coluna' : 'Nova coluna'}</div>
            <div className="modal-field">
              <label className="modal-label">Nome da coluna</label>
              <input className="modal-input" value={colForm.name} onChange={e => setColForm({ ...colForm, name: e.target.value })} placeholder="Ex: Telefone, Responsável…" autoFocus />
            </div>
            <div className="modal-field">
              <label className="modal-label">Tipo de dado</label>
              <div className="col-type-pills">
                {Object.entries(TYPE_LABELS).map(([t, lbl]) => (
                  <button key={t} className={`unit-pill${colForm.type === t ? ' selected' : ''}`} onClick={() => setColForm({ ...colForm, type: t })}>{lbl}</button>
                ))}
              </div>
            </div>
            {colForm.type === 'select' && (
              <div className="modal-field">
                <label className="modal-label">Opções</label>
                <div className="col-options-list">
                  {colForm.options.map(o => (
                    <span key={o.value} className={`pill pill-${o.color} col-option-pill`}>
                      <span className="dot" />{o.value}
                      <button onClick={() => removeOptionFromForm(o.value)}><IconClose /></button>
                    </span>
                  ))}
                </div>
                <div className="col-opt-adder">
                  <div className="col-opt-colors">
                    {COLOR_OPTS.map(c => (
                      <button key={c} type="button"
                        className={`col-opt-dot${addOptColor === c ? ' sel' : ''}`}
                        style={{ background: COLOR_VARS[c] }}
                        onClick={() => setAddOptColor(c)}
                        title={c}
                      />
                    ))}
                  </div>
                  <div className="col-opt-row">
                    <input
                      className="modal-input col-opt-input"
                      placeholder="Nome da opção…"
                      value={addOptInput}
                      onChange={e => setAddOptInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOptionToForm() } }}
                    />
                    <button className="btn-confirm col-opt-add-btn" type="button" onClick={addOptionToForm} disabled={!addOptInput.trim()}>
                      Adicionar
                    </button>
                  </div>
                </div>
              </div>
            )}
            <div className="modal-actions">
              {isEditingColumn ? (
                <>
                  <button className="btn-cancel col-delete-btn" onClick={() => setDeleteConfirm({ type: 'col', id: colModal, nome: colForm.name })}>
                    <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', strokeWidth: 2, fill: 'none' }}><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" /></svg>
                  </button>
                  <button className="btn-cancel" onClick={() => setColModal(null)}>Cancelar</button>
                  <button className="btn-confirm" onClick={confirmEditColumn}>Salvar</button>
                </>
              ) : (
                <>
                  <button className="btn-cancel" onClick={() => setColModal(null)}>Cancelar</button>
                  <button className="btn-confirm" onClick={confirmNewColumn}>Criar coluna</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Popup ao passar para "Fechado" (migration_069) */}
      {pedidoFechamento && statusCol && (
        <FechamentoModal
          nome={(clienteCol && pedidoFechamento.row[clienteCol.id]) || ''}
          proposta={valorCol ? pedidoFechamento.row[valorCol.id] : null}
          dataInicial={todayISO()}
          onCancelar={() => setPedidoFechamento(null)}
          onConfirmar={(v) => {
            const campos = camposDoFechamento(idsFechamento, statusCol.id, v)
            const pedido = pedidoFechamento
            setPedidoFechamento(null)
            if (campos) pedido.aplicar(campos)
          }}
        />
      )}
      {confirmaFechMassa && (
        <FechamentoMassaModal
          qtd={confirmaFechMassa.aplicar.length}
          pulados={confirmaFechMassa.pulados}
          onCancelar={() => setConfirmaFechMassa(null)}
          onConfirmar={() => {
            const { col, value, aplicar } = confirmaFechMassa
            setConfirmaFechMassa(null)
            aplicarEmMassa(col, value, aplicar)
          }}
        />
      )}

      {/* Modal de confirmação de exclusão (linha ou coluna) */}
      {deleteConfirm && (
        <div className="modal-overlay" style={{ zIndex: 100 }} onClick={e => { if (e.target === e.currentTarget) setDeleteConfirm(null) }}>
          <div className="modal">
            <div className="modal-title">
              {deleteConfirm.type === 'row' ? 'Excluir registro' : deleteConfirm.type === 'bulk' ? 'Excluir registros' : 'Excluir coluna'}
            </div>
            {deleteConfirm.nome && (
              <p className="modal-delete-name">{deleteConfirm.nome}</p>
            )}
            <p className="modal-delete-warn">
              {deleteConfirm.type === 'col'
                ? 'Todos os dados desta coluna em todos os registros serão perdidos.'
                : deleteConfirm.type === 'bulk'
                  ? `Excluir ${deleteConfirm.count} ${deleteConfirm.count === 1 ? 'registro selecionado' : 'registros selecionados'}? Essa ação não pode ser desfeita.`
                  : 'Essa ação não pode ser desfeita.'}
            </p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setDeleteConfirm(null)}>Cancelar</button>
              <button className="btn-danger" onClick={() => {
                if (deleteConfirm.type === 'row') removeRow(deleteConfirm.id)
                else if (deleteConfirm.type === 'bulk') excluirEmMassa()
                else removeColumn(deleteConfirm.id)
                setDeleteConfirm(null)
              }}>{deleteConfirm.type === 'bulk' ? `Excluir ${deleteConfirm.count}` : 'Excluir'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
