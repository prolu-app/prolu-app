import { useEffect, useState } from 'react'
import { IconPlus, IconChevronDown, IconTrash } from './Icons.jsx'
import PrazoEtapaCampos from './PrazoEtapaCampos.jsx'
import './EtapasEditor.css'

const MOBILE_BREAKPOINT = 860

// Texto padrão que um item recém-criado assume se o usuário clicar fora
// sem digitar nada — funciona como indicador visual de "precisa renomear"
// (ver criarEtapa/criarTarefa/criarSubtarefa e os onBlur dos inputs de nome).
const NOME_VAZIO = { etapa: '(etapa sem nome)', tarefa: '(tarefa sem nome)', subtarefa: '(subtarefa sem nome)' }

// Se o nome ainda é o placeholder (ou está vazio, caso de item recém-criado
// antes do primeiro blur), o clique pra editar deve selecionar tudo — dá
// pra digitar direto por cima sem apagar manualmente.
function ehNomePlaceholder(nome, tipo) { return !nome || nome === NOME_VAZIO[tipo] }

function IconGripDots() {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
      <circle cx="2" cy="2" r="1.5" />
      <circle cx="8" cy="2" r="1.5" />
      <circle cx="2" cy="7" r="1.5" />
      <circle cx="8" cy="7" r="1.5" />
      <circle cx="2" cy="12" r="1.5" />
      <circle cx="8" cy="12" r="1.5" />
    </svg>
  )
}

// Onde o mouse está sobre o item (metade de cima/baixo), pra saber se o
// item arrastado deve cair antes ou depois dele.
function posicaoDrag(ev) {
  const rect = ev.currentTarget.getBoundingClientRect()
  return ev.clientY < rect.top + rect.height / 2 ? 'top' : 'bottom'
}

// Editor de árvore etapa → tarefa → subtarefa, com horas somadas e
// reordenação por drag and drop (HTML5 nativo, só desktop). Controlado
// pelo pai: toda mutação passa por uma callback (o pai grava no Supabase e
// devolve a árvore atualizada via prop `etapas`). onAddEtapa/onAddTarefa/
// onAddSubtarefa devem retornar o id do item recém-criado (ou uma Promise
// que resolve pra ele), pra abrir o nome já em edição com foco automático.
// Usado na aba "Etapas" de PrecificacaoDetalhe, em ModelosEtapas e em
// AdminModelosPrecificacao.
// onSetEtapaPrazo(etapaId, campos): opcional; quando vem (só a precificação),
// cada etapa mostra os campos de prazo (dias, úteis/corridos, referência).
export default function EtapasEditor({
  etapas,
  onAddEtapa, onRenameEtapa, onDeleteEtapa, onReorderEtapas,
  onAddTarefa, onRenameTarefa, onSetTarefaHoras, onDeleteTarefa, onReorderTarefas,
  onAddSubtarefa, onRenameSubtarefa, onSetSubtarefaHoras, onDeleteSubtarefa, onReorderSubtarefas,
  onImportModelo, onSetEtapaPrazo, readOnly = false,
}) {
  const [collapsed, setCollapsed] = useState(() => new Set())
  const [editando, setEditando] = useState(null) // `${tipo}:${id}`
  const [confirmDeleteEtapa, setConfirmDeleteEtapa] = useState(null) // { id, nome }
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT)
  const [dragEtapa, setDragEtapa] = useState(null)
  const [dragOverEtapa, setDragOverEtapa] = useState(null) // { id, position: 'top' | 'bottom' }
  const [dragTarefa, setDragTarefa] = useState(null)
  const [dragOverTarefa, setDragOverTarefa] = useState(null)
  const [dragSubtarefa, setDragSubtarefa] = useState(null)
  const [dragOverSubtarefa, setDragOverSubtarefa] = useState(null)

  useEffect(() => {
    function onResize() { setIsMobile(window.innerWidth <= MOBILE_BREAKPOINT) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function toggleCollapse(id) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function subtotalTarefa(t) {
    return (t.horas || 0) + (t.subtarefas || []).reduce((s, st) => s + (st.horas || 0), 0)
  }
  function subtotalEtapa(e) {
    return (e.tarefas || []).reduce((s, t) => s + subtotalTarefa(t), 0)
  }

  // onReorderX espera 'before'/'after' — traduz do 'top'/'bottom' do indicador visual.
  function paraAntesOuDepois(position) { return position === 'bottom' ? 'after' : 'before' }

  function resetEtapaDrag() { setDragEtapa(null); setDragOverEtapa(null) }
  function resetTarefaDrag() { setDragTarefa(null); setDragOverTarefa(null) }
  function resetSubtarefaDrag() { setDragSubtarefa(null); setDragOverSubtarefa(null) }

  async function criarEtapa() {
    const novoId = await onAddEtapa()
    if (novoId) setEditando(`etapa:${novoId}`)
  }
  async function criarTarefa(etapaId) {
    const novoId = await onAddTarefa(etapaId)
    if (novoId) setEditando(`tarefa:${novoId}`)
  }
  async function criarSubtarefa(tarefaId) {
    const novoId = await onAddSubtarefa(tarefaId)
    if (novoId) setEditando(`subtarefa:${novoId}`)
  }

  return (
    <div className="ee-wrap">
      {!readOnly && onImportModelo && (
        <div className="ee-toolbar">
          <button className="ee-btn-secondary" onClick={onImportModelo}>Importar modelo</button>
        </div>
      )}

      {etapas.length === 0 && <p className="ee-empty">Nenhuma etapa cadastrada ainda.</p>}

      {/* cabeçalho das colunas, uma vez só (some no mobile) */}
      {etapas.length > 0 && (
        <div className={`ee-cabecalho${onSetEtapaPrazo ? ' ee-com-prazo' : ''}`} aria-hidden="true">
          <span className="ee-cab-nome">Etapa</span>
          {onSetEtapaPrazo && <span className="ee-cab-prazo">Prazo da etapa</span>}
          <span className="ee-cab-horas">Horas estimadas</span>
        </div>
      )}

      <div className={`ee-etapas${onSetEtapaPrazo ? ' ee-com-prazo' : ''}`}>
        {etapas.map((e) => {
          const isCollapsed = collapsed.has(e.id)
          const overEtapa = dragOverEtapa?.id === e.id ? dragOverEtapa.position : null
          return (
            <div
              key={e.id}
              className={`ee-etapa etapa-row${dragEtapa === e.id ? ' dragging' : ''}${overEtapa ? ` drag-over-${overEtapa}` : ''}`}
              draggable={!readOnly && !isMobile}
              onDragStart={() => setDragEtapa(e.id)}
              onDragOver={(ev) => {
                if (readOnly || isMobile) return
                ev.preventDefault()
                if (e.id === dragEtapa) return
                setDragOverEtapa({ id: e.id, position: posicaoDrag(ev) })
              }}
              onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) setDragOverEtapa(null) }}
              onDrop={(ev) => {
                ev.preventDefault()
                if (dragEtapa && dragEtapa !== e.id) onReorderEtapas(dragEtapa, e.id, paraAntesOuDepois(dragOverEtapa?.position))
                resetEtapaDrag()
              }}
              onDragEnd={resetEtapaDrag}
            >
              <div className="ee-etapa-head">
                {!isMobile && <span className="drag-handle"><IconGripDots /></span>}
                <button className="ee-collapse-btn" onClick={() => toggleCollapse(e.id)}>
                  <IconChevronDown className={isCollapsed ? 'ee-chevron-collapsed' : ''} />
                </button>
                {editando === `etapa:${e.id}` ? (
                  <input
                    className="ee-name-input"
                    autoFocus
                    placeholder="Nome da etapa"
                    defaultValue={e.nome}
                    onFocus={(ev) => { if (ehNomePlaceholder(e.nome, 'etapa')) ev.target.select() }}
                    onBlur={(ev) => { const v = ev.target.value.trim(); onRenameEtapa(e.id, v || NOME_VAZIO.etapa); setEditando(null) }}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') ev.target.blur(); if (ev.key === 'Escape') setEditando(null) }}
                  />
                ) : (
                  <span
                    className={`ee-etapa-nome${readOnly ? '' : ' ee-etapa-nome-editable'}`}
                    onClick={() => !readOnly && setEditando(`etapa:${e.id}`)}
                    title={readOnly ? undefined : 'Clique para editar'}
                  >
                    {e.nome
                      ? (e.nome === NOME_VAZIO.etapa ? <span className="ee-nome-vazio">{e.nome}</span> : e.nome)
                      : <span className="ee-nome-vazio">Sem nome</span>}
                  </span>
                )}
                {onSetEtapaPrazo && (
                  <PrazoEtapaCampos etapa={e} etapas={etapas} readOnly={readOnly} onSalvar={(campos) => onSetEtapaPrazo(e.id, campos)} />
                )}
                <span className="ee-soma" title="Soma das horas das tarefas (calculada)"><span className="ee-soma-rotulo">Total</span> {subtotalEtapa(e)}h</span>
                {!readOnly && (
                  <button
                    className="ee-del-btn btn-delete"
                    onClick={() => setConfirmDeleteEtapa({ id: e.id, nome: e.nome || 'Sem nome' })}
                    aria-label="Excluir etapa"
                    title="Excluir etapa"
                  >
                    <IconTrash />
                  </button>
                )}
              </div>

              {!isCollapsed && (
                <div className="ee-tarefas">
                  {(e.tarefas || []).map((t) => {
                    const overTarefa = dragOverTarefa?.id === t.id ? dragOverTarefa.position : null
                    return (
                    <div
                      key={t.id}
                      className={`ee-tarefa tarefa-row${dragTarefa === t.id ? ' dragging' : ''}${overTarefa ? ` drag-over-${overTarefa}` : ''}`}
                      draggable={!readOnly && !isMobile}
                      onDragStart={() => setDragTarefa(t.id)}
                      onDragOver={(ev) => {
                        if (readOnly || isMobile) return
                        ev.preventDefault()
                        if (t.id === dragTarefa) return
                        setDragOverTarefa({ id: t.id, position: posicaoDrag(ev) })
                      }}
                      onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) setDragOverTarefa(null) }}
                      onDrop={(ev) => {
                        ev.preventDefault()
                        if (dragTarefa && dragTarefa !== t.id) onReorderTarefas(e.id, dragTarefa, t.id, paraAntesOuDepois(dragOverTarefa?.position))
                        resetTarefaDrag()
                      }}
                      onDragEnd={resetTarefaDrag}
                    >
                      <div className="ee-tarefa-head">
                        {!isMobile && <span className="drag-handle"><IconGripDots /></span>}
                        {editando === `tarefa:${t.id}` ? (
                          <input
                            className="ee-name-input"
                            autoFocus
                            placeholder="Nome da tarefa"
                            defaultValue={t.nome}
                            onFocus={(ev) => { if (ehNomePlaceholder(t.nome, 'tarefa')) ev.target.select() }}
                            onBlur={(ev) => { const v = ev.target.value.trim(); onRenameTarefa(t.id, v || NOME_VAZIO.tarefa); setEditando(null) }}
                            onKeyDown={(ev) => { if (ev.key === 'Enter') ev.target.blur(); if (ev.key === 'Escape') setEditando(null) }}
                          />
                        ) : (
                          <span
                            className={`ee-tarefa-nome${readOnly ? '' : ' ee-etapa-nome-editable'}`}
                            onClick={() => !readOnly && setEditando(`tarefa:${t.id}`)}
                            title={readOnly ? undefined : 'Clique para editar'}
                          >
                            {t.nome
                              ? (t.nome === NOME_VAZIO.tarefa ? <span className="ee-nome-vazio">{t.nome}</span> : t.nome)
                              : <span className="ee-nome-vazio">Sem nome</span>}
                          </span>
                        )}
                        <span className="ee-tarefa-horas">
                          <label className="ee-campo ee-campo-horas">
                            <input
                              type="number" min="0" step="0.5"
                              className="ee-campo-input"
                              defaultValue={t.horas || 0}
                              disabled={readOnly}
                              aria-label={`Horas estimadas da tarefa “${t.nome || 'sem nome'}”`}
                              onFocus={(ev) => { if (!t.horas) ev.target.select() }}
                              onBlur={(ev) => onSetTarefaHoras(t.id, Number(ev.target.value) || 0)}
                            />
                            <span className="ee-campo-unidade" aria-hidden="true">h</span>
                          </label>
                          {(t.subtarefas || []).length > 0 && (
                            <span className="ee-tarefa-sub-total"> + {(t.subtarefas || []).reduce((s, st) => s + (st.horas || 0), 0)}h sub = {subtotalTarefa(t)}h</span>
                          )}
                        </span>
                        {!readOnly && (
                          <button
                            className="ee-del-btn btn-delete"
                            onClick={() => onDeleteTarefa(t.id)}
                            aria-label="Excluir tarefa"
                            title="Excluir tarefa"
                          >
                            <IconTrash />
                          </button>
                        )}
                      </div>

                      {(t.subtarefas || []).length > 0 && (
                        <div className="ee-subtarefas">
                          {t.subtarefas.map((st) => {
                            const overSub = dragOverSubtarefa?.id === st.id ? dragOverSubtarefa.position : null
                            return (
                            <div
                              className={`ee-subtarefa subtarefa-row${dragSubtarefa === st.id ? ' dragging' : ''}${overSub ? ` drag-over-${overSub}` : ''}`}
                              key={st.id}
                              draggable={!readOnly && !isMobile}
                              onDragStart={() => setDragSubtarefa(st.id)}
                              onDragOver={(ev) => {
                                if (readOnly || isMobile) return
                                ev.preventDefault()
                                if (st.id === dragSubtarefa) return
                                setDragOverSubtarefa({ id: st.id, position: posicaoDrag(ev) })
                              }}
                              onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) setDragOverSubtarefa(null) }}
                              onDrop={(ev) => {
                                ev.preventDefault()
                                if (dragSubtarefa && dragSubtarefa !== st.id) onReorderSubtarefas(t.id, dragSubtarefa, st.id, paraAntesOuDepois(dragOverSubtarefa?.position))
                                resetSubtarefaDrag()
                              }}
                              onDragEnd={resetSubtarefaDrag}
                            >
                              {!isMobile && <span className="drag-handle drag-handle-sub"><IconGripDots /></span>}
                              <span className="ee-sub-branch">└──</span>
                              {editando === `subtarefa:${st.id}` ? (
                                <input
                                  className="ee-name-input"
                                  autoFocus
                                  placeholder="Nome da subtarefa"
                                  defaultValue={st.nome}
                                  onFocus={(ev) => { if (ehNomePlaceholder(st.nome, 'subtarefa')) ev.target.select() }}
                                  onBlur={(ev) => { const v = ev.target.value.trim(); onRenameSubtarefa(st.id, v || NOME_VAZIO.subtarefa); setEditando(null) }}
                                  onKeyDown={(ev) => { if (ev.key === 'Enter') ev.target.blur(); if (ev.key === 'Escape') setEditando(null) }}
                                />
                              ) : (
                                <span
                                  className={`ee-subtarefa-nome${readOnly ? '' : ' ee-etapa-nome-editable'}`}
                                  onClick={() => !readOnly && setEditando(`subtarefa:${st.id}`)}
                                  title={readOnly ? undefined : 'Clique para editar'}
                                >
                                  {st.nome
                                    ? (st.nome === NOME_VAZIO.subtarefa ? <span className="ee-nome-vazio">{st.nome}</span> : st.nome)
                                    : <span className="ee-nome-vazio">Sem nome</span>}
                                </span>
                              )}
                              <label className="ee-campo ee-campo-horas">
                                <input
                                  type="number" min="0" step="0.5"
                                  className="ee-campo-input"
                                  defaultValue={st.horas || 0}
                                  disabled={readOnly}
                                  aria-label={`Horas estimadas da subtarefa “${st.nome || 'sem nome'}”`}
                                  onFocus={(ev) => { if (!st.horas) ev.target.select() }}
                                  onBlur={(ev) => onSetSubtarefaHoras(st.id, Number(ev.target.value) || 0)}
                                />
                                <span className="ee-campo-unidade" aria-hidden="true">h</span>
                              </label>
                              {!readOnly && (
                                <button
                                  className="ee-del-btn btn-delete"
                                  onClick={() => onDeleteSubtarefa(st.id)}
                                  aria-label="Excluir subtarefa"
                                  title="Excluir subtarefa"
                                >
                                  <IconTrash />
                                </button>
                              )}
                            </div>
                          )})}
                        </div>
                      )}
                      {!readOnly && (
                        <button className="btn-add-subtarefa" onClick={() => criarSubtarefa(t.id)}>
                          + Adicionar subtarefa
                        </button>
                      )}
                    </div>
                  )})}
                  {!readOnly && (
                    <button className="ee-add-tarefa-btn" onClick={() => criarTarefa(e.id)}><IconPlus /> Nova tarefa</button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {!readOnly && (
        <button className="btn-add-etapa" onClick={criarEtapa}>
          + Adicionar etapa
        </button>
      )}

      {confirmDeleteEtapa && (
        <div className="modal-overlay" onClick={(ev) => { if (ev.target === ev.currentTarget) setConfirmDeleteEtapa(null) }}>
          <div className="modal">
            <div className="modal-title">Excluir etapa</div>
            <p className="modal-delete-warn">
              Excluir etapa "{confirmDeleteEtapa.nome}"? Todas as tarefas e subtarefas serão removidas.
            </p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setConfirmDeleteEtapa(null)}>Cancelar</button>
              <button
                className="btn-danger"
                onClick={() => { onDeleteEtapa(confirmDeleteEtapa.id); setConfirmDeleteEtapa(null) }}
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
