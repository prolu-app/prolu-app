import { useState, useRef, useEffect } from 'react'
import { useToast } from '../../contexts/ToastContext.jsx'
import { useAuth } from '../../contexts/AuthContext.jsx'
import { supabase, supabaseReady } from '../../services/supabaseClient.js'
import { PLANO_TAGS, PLANO_ACOES } from '../../data/seed.js'
import { IconPlus, IconCheck, IconTrash, IconClose } from '../Icons.jsx'
import { DatePicker } from '../DatePicker.jsx'
import { TAG_COLORS, STATUS_ACAO as STATUS } from '../../utils/planoPratico.js'
import './ListaAcoes.css'

// Lista de ações com tags, status e prazo. Nasceu como cópia da tela do Plano
// Prático (src/desativado/plano-pratico/PlanoPratico.jsx, que fica intacta
// como backup), com as tabelas e os textos vindos por parâmetro:
//   tabelas: { tags, acoes } — ex.: { tags: 'prolu30_tags', acoes: 'prolu30_acoes' }
//   textos:  { titulo, subtitulo, carregando, erroCarregar, progressoSub }
// O conteúdo inicial vem do banco (cópia das tarefas-modelo na ativação,
// migration_075): a tela não cria nada sozinha ao abrir.

function parseTag(row) {
  return { id: row.id, name: row.nome, color: row.cor }
}

function parseAcao(row) {
  return { id: row.id, text: row.texto, tag: row.tag_id, status: row.status, prazo: row.prazo || '', ordem: row.ordem ?? 0 }
}

function fmtPrazo(iso) {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

export default function ListaAcoes({ tabelas, textos }) {
  const toast = useToast()
  const { user, activeEmpresaId } = useAuth()
  const [tags, setTags] = useState([])
  const [acoes, setAcoes] = useState([])
  const [loading, setLoading] = useState(true)
  const [activeTag, setActiveTag] = useState('all')
  const [activeStatus, setActiveStatus] = useState('all')
  const [menu, setMenu] = useState(null) // { id, x, y }
  const [tagModal, setTagModal] = useState(false)
  const [tagExcluir, setTagExcluir] = useState(null) // tag a confirmar
  const [excluindoTag, setExcluindoTag] = useState(false)
  const [tagForm, setTagForm] = useState({ name: '', color: TAG_COLORS[0] })
  const lastAddedRef = useRef(null)
  const initial = (user?.nome || 'A').charAt(0).toUpperCase()
  const primeiroNome = (user?.nome || '').split(' ')[0]

  useEffect(() => { carregar() }, [activeEmpresaId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function carregar() {
    if (!supabaseReady || !activeEmpresaId) {
      setTags(PLANO_TAGS)
      setAcoes(PLANO_ACOES)
      setLoading(false)
      return
    }
    setLoading(true)
    const [{ data: tagsData, error: tagsErr }, { data: acoesData, error: acoesErr }] = await Promise.all([
      supabase.from(tabelas.tags).select('*').eq('empresa_id', activeEmpresaId).order('created_at', { ascending: true }),
      supabase.from(tabelas.acoes).select('*').eq('empresa_id', activeEmpresaId).order('ordem', { ascending: true }),
    ])
    if (tagsErr || acoesErr) { toast(textos.erroCarregar); setLoading(false); return }
    setTags((tagsData || []).map(parseTag))
    setAcoes((acoesData || []).map(parseAcao))
    setLoading(false)
  }

  const filtered = acoes.filter((a) => {
    const tagOk = activeTag === 'all' || a.tag === activeTag
    const statusOk = activeStatus === 'all' || a.status === activeStatus
    return tagOk && statusOk
  })

  const doneCount = acoes.filter((a) => a.status === 'done').length
  const pct = acoes.length ? Math.round((doneCount / acoes.length) * 100) : 0
  const circ = 175.9
  const dashoffset = circ - (circ * pct) / 100

  function tagCount(tagId) {
    return acoes.filter((a) => (tagId === 'all' || a.tag === tagId) && (activeStatus === 'all' || a.status === activeStatus)).length
  }

  function persistAcao(id, changes) {
    if (!supabaseReady || !activeEmpresaId) return
    supabase.from(tabelas.acoes).update({ ...changes, updated_at: new Date().toISOString() }).eq('id', id)
      .then(({ error }) => { if (error) toast('Não foi possível salvar') })
  }

  function toggleDone(id) {
    const atual = acoes.find((a) => a.id === id)
    if (!atual) return
    const novoStatus = atual.status === 'done' ? 'pend' : 'done'
    setAcoes((prev) => prev.map((a) => (a.id === id ? { ...a, status: novoStatus } : a)))
    toast(novoStatus === 'done' ? 'Ação concluída' : 'Reaberta')
    persistAcao(id, { status: novoStatus })
  }

  function setStatus(id, status) {
    setAcoes((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)))
    setMenu(null)
    toast('Status atualizado')
    persistAcao(id, { status })
  }

  function updateText(id, text) {
    const atual = acoes.find((a) => a.id === id)
    if (atual && atual.text === text) return
    setAcoes((prev) => prev.map((a) => (a.id === id ? { ...a, text } : a)))
    persistAcao(id, { texto: text })
  }

  function updatePrazo(id, prazo) {
    setAcoes((prev) => prev.map((a) => (a.id === id ? { ...a, prazo } : a)))
    persistAcao(id, { prazo: prazo || null })
  }

  async function addAction() {
    const tagId = activeTag === 'all' ? (tags[0]?.id ?? null) : activeTag
    if (!supabaseReady || !activeEmpresaId) {
      const id = 'a' + Date.now()
      setAcoes((prev) => [...prev, { id, text: '', tag: tagId, status: 'pend', prazo: '' }])
      setActiveTag(tagId ?? 'all')
      setActiveStatus('all')
      lastAddedRef.current = id
      return
    }
    const { data, error } = await supabase.from(tabelas.acoes).insert({
      empresa_id: activeEmpresaId, tag_id: tagId, texto: '', status: 'pend', ordem: acoes.length,
    }).select('*').single()
    if (error) { toast('Não foi possível criar a ação'); return }
    setAcoes((prev) => [...prev, parseAcao(data)])
    setActiveTag(tagId ?? 'all')
    setActiveStatus('all')
    lastAddedRef.current = data.id
  }

  async function removeAction(id) {
    setAcoes((prev) => prev.filter((a) => a.id !== id))
    if (!supabaseReady || !activeEmpresaId) return
    const { error } = await supabase.from(tabelas.acoes).delete().eq('id', id)
    if (error) { toast('Não foi possível excluir'); carregar() }
    else toast('Ação excluída')
  }

  // foca no card recém-criado
  useEffect(() => {
    if (lastAddedRef.current) {
      const el = document.querySelector(`[data-action="${lastAddedRef.current}"] .action-text`)
      if (el) {
        el.focus()
        const range = document.createRange()
        range.selectNodeContents(el)
        range.collapse(false)
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(range)
      }
      lastAddedRef.current = null
    }
  })

  async function criarTag() {
    const nome = tagForm.name.trim()
    if (!nome) return
    if (!supabaseReady || !activeEmpresaId) {
      const id = 't' + Date.now()
      setTags((prev) => [...prev, { id, name: nome, color: tagForm.color }])
      setActiveTag(id)
      setTagModal(false)
      setTagForm({ name: '', color: TAG_COLORS[0] })
      toast('Tag criada')
      return
    }
    const { data, error } = await supabase.from(tabelas.tags).insert({
      empresa_id: activeEmpresaId, nome, cor: tagForm.color,
    }).select('*').single()
    // 23505: índice único de nome de tag por escritório
    if (error) { toast(error.code === '23505' ? 'Já existe uma tag com esse nome' : 'Não foi possível criar a tag'); return }
    setTags((prev) => [...prev, parseTag(data)])
    setActiveTag(data.id)
    setTagModal(false)
    setTagForm({ name: '', color: TAG_COLORS[0] })
    toast('Tag criada')
  }

  // tag_id é "on delete set null": as ações da tag continuam, só ficam sem tag
  async function excluirTag() {
    const tag = tagExcluir
    if (!tag) return
    const removerLocal = () => {
      setTags((prev) => prev.filter((t) => t.id !== tag.id))
      setAcoes((prev) => prev.map((a) => (a.tag === tag.id ? { ...a, tag: null } : a)))
      if (activeTag === tag.id) setActiveTag('all')
      setTagExcluir(null)
      toast('Tag excluída')
    }
    if (!supabaseReady || !activeEmpresaId) { removerLocal(); return }
    setExcluindoTag(true)
    const { error } = await supabase.from(tabelas.tags).delete().eq('id', tag.id)
    setExcluindoTag(false)
    if (error) { toast('Não foi possível excluir a tag'); return }
    removerLocal()
  }

  function openMenu(e, id) {
    e.stopPropagation()
    const r = e.currentTarget.getBoundingClientRect()
    let x = r.left
    if (x + 200 > window.innerWidth - 12) x = Math.max(12, window.innerWidth - 212)
    setMenu({ id, x, y: r.bottom + 6 })
  }

  useEffect(() => {
    const close = () => setMenu(null)
    const esc = (e) => { if (e.key === 'Escape') setMenu(null) }
    document.addEventListener('click', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc) }
  }, [])

  const tagOf = (id) => tags.find((t) => t.id === id)

  if (loading) return (
    <div className="page-header">
      <div className="page-title">{textos.titulo}</div>
      <div className="page-sub">{textos.carregando}</div>
    </div>
  )

  return (
    <div className="lista-acoes">
      <div className="page-header">
        <h1 className="page-title">{textos.titulo}</h1>
        <div className="page-sub">{textos.subtitulo}</div>
      </div>

      {/* progresso */}
      <div className="progress-card">
        <svg className="progress-ring" width="68" height="68" viewBox="0 0 68 68" aria-hidden="true">
          <circle cx="34" cy="34" r="28" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="6" />
          <circle cx="34" cy="34" r="28" fill="none" stroke="#CBE921" strokeWidth="6" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={dashoffset} transform="rotate(-90 34 34)" style={{ transition: 'stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)' }} />
          <text x="34" y="39" textAnchor="middle" fill="white" fontFamily="Abhaya Libre, serif" fontSize="16" fontWeight="600">{pct}%</text>
        </svg>
        <div className="progress-text">
          <div className="progress-label">Progresso geral</div>
          <div className="progress-value"><span>{doneCount}</span> de {acoes.length} ações concluídas</div>
          <div className="progress-sub">{textos.progressoSub}</div>
        </div>
      </div>

      {/* toolbar: tags */}
      <div className="toolbar">
        <div className="tags-wrap">
          <button className={`tag-chip ${activeTag === 'all' ? 'active' : 'inactive'}`} onClick={() => setActiveTag('all')} aria-pressed={activeTag === 'all'}>
            Todas <span className="tag-count">{tagCount('all')}</span>
          </button>
          {tags.map((t) => (
            <span key={t.id} className={`tag-chip tag-chip-grupo ${activeTag === t.id ? 'active' : 'inactive'}`}>
              <button className="tag-chip-main" onClick={() => setActiveTag(t.id)} aria-pressed={activeTag === t.id}>
                <span className="tag-dot" style={{ background: t.color }} />
                {t.name}
                <span className="tag-count">{tagCount(t.id)}</span>
              </button>
              <button className="tag-chip-del" onClick={() => setTagExcluir(t)} aria-label={`Excluir tag ${t.name}`} title="Excluir tag">
                <IconClose />
              </button>
            </span>
          ))}
          <button className="btn-new-tag" onClick={() => setTagModal(true)}><IconPlus /> Nova tag</button>
        </div>
        <button className="btn-primary plano-new-btn" onClick={addAction}><IconPlus /> Nova ação</button>
      </div>

      {/* filtro status */}
      <div className="filter-bar">
        {[['all', 'Todas', null], ['pend', 'Pendente', 'var(--ink-40)'], ['prog', 'Em andamento', 'var(--blue-ink)'], ['done', 'Concluído', 'var(--green-deep)']].map(([f, lbl, dot]) => (
          <button key={f} className={`status-filter${activeStatus === f ? ' active' : ''}`} onClick={() => setActiveStatus(f)} aria-pressed={activeStatus === f}>
            {dot && <span className="dot" style={{ background: dot }} />}{lbl}
          </button>
        ))}
        <span className="filter-count"><strong>{filtered.length}</strong> de {acoes.length}</span>
      </div>

      {/* lista */}
      <div className="action-list">
        {filtered.length === 0 ? (
          <div className="empty-state">
            <IconCheck style={{ width: 40, height: 40, stroke: 'var(--ink-40)', strokeWidth: 1.5, fill: 'none' }} />
            <p>{acoes.length === 0 ? 'Nenhuma ação ainda.' : 'Nenhuma ação com esses filtros.'}<br />{acoes.length === 0 ? 'Crie a primeira em "Nova ação".' : 'Crie uma nova ou mude os filtros.'}</p>
          </div>
        ) : filtered.map((a) => {
          const tag = tagOf(a.tag)
          const st = STATUS[a.status]
          const feita = a.status === 'done'
          return (
            <div className={`action-card${feita ? ' done' : ''}`} data-action={a.id} key={a.id}>
              <button
                type="button" className="la-check" onClick={() => toggleDone(a.id)}
                role="checkbox" aria-checked={feita}
                aria-label={feita ? `Reabrir: ${a.text || 'ação sem texto'}` : `Concluir: ${a.text || 'ação sem texto'}`}
              >
                <span className={`checkbox${feita ? ' checked' : ''}`}><IconCheck /></span>
              </button>
              <div className="action-body">
                <div
                  className="action-text"
                  contentEditable
                  suppressContentEditableWarning
                  role="textbox"
                  aria-label="Texto da ação"
                  data-ph="Descreva a ação…"
                  onBlur={(e) => updateText(a.id, e.currentTarget.textContent)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
                >{a.text}</div>
                <DatePicker
                  value={a.prazo || ''}
                  onChange={(iso) => updatePrazo(a.id, iso)}
                  placeholder="+ Definir prazo"
                  className={`dp-plano${a.prazo ? '' : ' dp-plano-empty'}`}
                  renderValue={(v) => v ? `Prazo: ${fmtPrazo(v)}` : <span className="dp-placeholder">+ Definir prazo</span>}
                />
                <div className="action-meta">
                  <button type="button" className="la-status" onClick={(e) => openMenu(e, a.id)} aria-haspopup="menu" aria-label={`Status: ${st.label}. Mudar status`}>
                    <span className={`pill ${st.cls}`}><span className="dot" />{st.label}</span>
                  </button>
                  {tag && <span className="tag-pill"><span className="d" style={{ background: tag.color }} />{tag.name}</span>}
                  {primeiroNome && <span className="resp-pill"><span className="resp-avatar">{initial}</span>{primeiroNome}</span>}
                </div>
              </div>
              <button className="action-del" onClick={() => removeAction(a.id)} aria-label={`Excluir ação: ${a.text || 'sem texto'}`}><IconTrash /></button>
            </div>
          )
        })}
      </div>

      <button className="fab" onClick={addAction} aria-label="Nova ação"><IconPlus /></button>

      {/* dropdown status */}
      {menu && (
        <div className="status-menu open" role="menu" style={{ top: menu.y, left: menu.x }} onClick={(e) => e.stopPropagation()}>
          {Object.entries(STATUS).map(([key, s]) => (
            <button key={key} role="menuitem" className="menu-item" onClick={() => setStatus(menu.id, key)}>
              <span className={`pill ${s.cls}`}><span className="dot" />{s.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* confirmar exclusão de tag */}
      {tagExcluir && (() => {
        const emUso = acoes.filter((a) => a.tag === tagExcluir.id).length
        return (
          <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !excluindoTag) setTagExcluir(null) }}>
            <div className="modal" role="dialog" aria-modal="true" aria-labelledby="la-excluir-tag">
              <div className="modal-title" id="la-excluir-tag">Excluir a tag "{tagExcluir.name}"?</div>
              <p className="pp-confirma-texto">
                {emUso === 0
                  ? 'Nenhuma ação usa esta tag.'
                  : <>{emUso === 1 ? '1 ação usa' : `${emUso} ações usam`} esta tag. {emUso === 1 ? 'Ela continua' : 'Elas continuam'} na lista, só que sem tag (aparecem em "Todas").</>}
              </p>
              <div className="modal-actions">
                <button className="btn-cancel" onClick={() => setTagExcluir(null)} disabled={excluindoTag} autoFocus>Cancelar</button>
                <button className="btn-danger" onClick={excluirTag} disabled={excluindoTag}>{excluindoTag ? 'Excluindo…' : 'Excluir tag'}</button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* modal nova tag */}
      {tagModal && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setTagModal(false) }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="la-nova-tag">
            <div className="modal-title" id="la-nova-tag">Nova tag</div>
            <div className="modal-field">
              <label className="modal-label" htmlFor="la-nova-tag-nome">Nome da tag</label>
              <input id="la-nova-tag-nome" className="modal-input" value={tagForm.name} onChange={(e) => setTagForm({ ...tagForm, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') criarTag() }} placeholder="Ex.: Conteúdo, Proposta, Financeiro" autoFocus />
            </div>
            <div className="modal-field">
              <span className="modal-label" id="la-cor">Cor</span>
              <div className="color-picks" role="radiogroup" aria-labelledby="la-cor">
                {TAG_COLORS.map((c) => (
                  <button
                    key={c} type="button" role="radio" aria-checked={tagForm.color === c} aria-label={`Cor ${c}`}
                    className={`color-pick${tagForm.color === c ? ' selected' : ''}`} style={{ background: c }}
                    onClick={() => setTagForm({ ...tagForm, color: c })}
                  />
                ))}
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setTagModal(false)}>Cancelar</button>
              <button className="btn-confirm" onClick={criarTag}>Criar tag</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
