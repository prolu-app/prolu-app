import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase, supabaseReady } from '../../services/supabaseClient.js'
import { AvatarPessoa } from '../SeletorPessoa.jsx'
import AnotacaoLeitura from './AnotacaoLeitura.jsx'
import {
  ATIVIDADES_POR_PAGINA, FILTROS_ATIVIDADE, SELECT_ATIVIDADE, agruparLogs, fmtDataHora, fmtDataHoraCompleta,
  nomeAutor, permissoesAtividade, textoLog,
} from '../../utils/atividades.js'
import './Atividade.css'

// Atividade do item (migration_067): caixa de comentário no topo e, abaixo,
// comentários e histórico do mais novo para o mais antigo, 20 por vez.
// O histórico é gravado pelos gatilhos do banco; aqui só se lê. Permissões:
// permissoesAtividade (o banco confere tudo pela RLS).
//
//   item: o item da página (para o nível nos textos)
//   perm/papel/usuario: permissoesProjeto, papel e quem está logado
//   comentar: pode comentar (= edita o item)
//   versao: muda quando o item ou os itens dentro mudam → relê a 1ª página
//     (o gatilho já gravou o registro novo)

const ComentarioEditor = lazy(() => import('./ComentarioEditor.jsx'))

export default function Atividade({ item, perm, papel, usuario, pessoas, comentar, versao }) {
  const [filtro, setFiltro] = useState('tudo')
  const [lista, setLista] = useState([])
  const [estado, setEstado] = useState('carregando') // carregando | pronto | erro
  const [temMais, setTemMais] = useState(false)
  const [carregandoMais, setCarregandoMais] = useState(false)
  const [excluindo, setExcluindo] = useState(null)
  const pedido = useRef(0)

  const buscar = useCallback(async (de, tipo) => {
    let q = supabase.from('projeto_atividades').select(SELECT_ATIVIDADE).eq('item_id', item.id)
    if (tipo !== 'tudo') q = q.eq('tipo', tipo)
    // pede 1 a mais para saber se há outra página
    const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(de, de + ATIVIDADES_POR_PAGINA)
    if (error) return { erro: true }
    return { linhas: (data || []).slice(0, ATIVIDADES_POR_PAGINA), mais: (data || []).length > ATIVIDADES_POR_PAGINA }
  }, [item.id])

  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!supabaseReady) { setEstado('pronto'); return }
    const n = ++pedido.current
    if (!silencioso) setEstado('carregando')
    const r = await buscar(0, filtro)
    if (n !== pedido.current) return
    if (r.erro) { if (!silencioso) setEstado('erro'); return }
    setLista(r.linhas)
    setTemMais(r.mais)
    setEstado('pronto')
  }, [buscar, filtro])

  useEffect(() => { carregar() }, [carregar])
  // o item mudou (nome, status, horas…): o gatilho gravou; relê sem piscar
  const primeira = useRef(true)
  useEffect(() => {
    if (primeira.current) { primeira.current = false; return }
    const t = setTimeout(() => carregar({ silencioso: true }), 700)
    return () => clearTimeout(t)
  }, [versao]) // eslint-disable-line react-hooks/exhaustive-deps

  async function verMais() {
    setCarregandoMais(true)
    const r = await buscar(lista.length, filtro)
    setCarregandoMais(false)
    if (r.erro) return
    setLista(l => [...l, ...r.linhas.filter(x => !l.some(y => y.id === x.id))])
    setTemMais(r.mais)
  }

  async function enviarComentario(corpo) {
    const { data, error } = await supabase.from('projeto_atividades')
      .insert({ item_id: item.id, tipo: 'comentario', corpo }).select(SELECT_ATIVIDADE).single()
    if (error || !data) return false
    if (filtro !== 'log') setLista(l => [data, ...l])
    return true
  }
  async function salvarComentario(id, corpo) {
    const { data, error } = await supabase.from('projeto_atividades')
      .update({ corpo }).eq('id', id).select(SELECT_ATIVIDADE).maybeSingle()
    if (error || !data) return false
    setLista(l => l.map(x => (x.id === id ? data : x)))
    return true
  }
  async function excluirComentario(id) {
    const { data, error } = await supabase.from('projeto_atividades').delete().eq('id', id).select('id').maybeSingle()
    if (error || !data) return false
    setLista(l => l.filter(x => x.id !== id))
    return true
  }

  const mostrados = agruparLogs(lista)

  return (
    <section className="pj-item-secao pj-at" aria-labelledby="pj-at-titulo">
      <div className="pj-secao-topo">
        <h2 className="pj-secao-titulo" id="pj-at-titulo">Atividade</h2>
      </div>

      {comentar && <CaixaComentario usuario={usuario} onEnviar={enviarComentario} />}

      <div className="pj-at-filtro" role="group" aria-label="Mostrar">
        {FILTROS_ATIVIDADE.map(f => (
          <button key={f.value} type="button" className={`pj-at-filtro-btn${filtro === f.value ? ' pj-at-filtro-on' : ''}`}
            aria-pressed={filtro === f.value} onClick={() => setFiltro(f.value)}>
            {f.label}
          </button>
        ))}
      </div>

      {estado === 'carregando' ? (
        <div className="pj-at-esqueleto" aria-busy="true" aria-label="Carregando atividade">
          <span /><span /><span />
        </div>
      ) : estado === 'erro' ? (
        <p className="pj-at-aviso" role="alert">
          Não foi possível carregar a atividade.{' '}
          <button type="button" className="pj-link pj-tentar" onClick={() => carregar()}>Tentar de novo</button>
        </p>
      ) : mostrados.length === 0 ? (
        <p className="pj-at-aviso">
          {filtro === 'log' ? 'Nenhum registro no histórico ainda.'
            : filtro === 'comentario' ? 'Nenhum comentário ainda.'
              : 'Nenhuma atividade ainda. Seja o primeiro a comentar.'}
        </p>
      ) : (
        <ol className="pj-at-lista">
          {mostrados.map(a => (
            <li key={a.id}>
              {a.tipo === 'log'
                ? <LinhaHistorico a={a} nivel={item.nivel} pessoas={pessoas} />
                : (
                  <Comentario
                    a={a}
                    pessoas={pessoas}
                    pode={permissoesAtividade(perm, papel, usuario?.id, a)}
                    onSalvar={(corpo) => salvarComentario(a.id, corpo)}
                    onExcluir={() => setExcluindo(a)}
                  />
                )}
            </li>
          ))}
        </ol>
      )}

      {estado === 'pronto' && temMais && (
        <button type="button" className="btn-cancel pj-at-mais" onClick={verMais} disabled={carregandoMais}>
          {carregandoMais ? 'Carregando…' : 'Ver mais atividades'}
        </button>
      )}

      {excluindo && (
        <ConfirmarExclusaoComentario
          onCancelar={() => setExcluindo(null)}
          onConfirmar={async () => {
            const ok = await excluirComentario(excluindo.id)
            if (ok) setExcluindo(null)
            return ok
          }}
        />
      )}
    </section>
  )
}

// Caixa "Escreva um comentário…": fechada é um botão; ao clicar vira o editor.
function CaixaComentario({ usuario, onEnviar }) {
  const [aberta, setAberta] = useState(false)
  const botaoRef = useRef(null)
  const fechar = () => { setAberta(false); requestAnimationFrame(() => botaoRef.current?.focus()) }
  return (
    <div className="pj-at-novo">
      <AvatarPessoa nome={usuario?.nome || usuario?.email} />
      <div className="pj-at-novo-corpo">
        {aberta ? (
          <Suspense fallback={<p className="pj-nt-carregando">Carregando editor…</p>}>
            <ComentarioEditor
              focar
              limparAoEnviar
              rotulo="Novo comentário"
              rotuloEnviar="Comentar"
              onEnviar={async (corpo) => { const ok = await onEnviar(corpo); if (ok) fechar(); return ok }}
              onCancelar={fechar}
            />
          </Suspense>
        ) : (
          <button ref={botaoRef} type="button" className="pj-at-novo-btn" onClick={() => setAberta(true)}>
            Escreva um comentário…
          </button>
        )}
      </div>
    </div>
  )
}

function Quando({ iso, editado }) {
  return (
    <span className="pj-at-quando">
      <time dateTime={iso} title={fmtDataHoraCompleta(iso)}>{fmtDataHora(iso)}</time>
      {editado && <span className="pj-at-editado" title={`Editado em ${fmtDataHoraCompleta(editado)}`}> (editado)</span>}
    </span>
  )
}

function Comentario({ a, pessoas, pode, onSalvar, onExcluir }) {
  const [editando, setEditando] = useState(false)
  const editarRef = useRef(null)
  const nome = nomeAutor(a, pessoas)
  const migrada = !!a.dados?.anotacao_anterior
  const fechar = () => { setEditando(false); requestAnimationFrame(() => editarRef.current?.focus()) }
  return (
    <article className="pj-at-com" aria-label={`Comentário de ${nome}`}>
      <AvatarPessoa nome={migrada || !a.autor_id ? null : nome} vazio={migrada || !a.autor_id} />
      <div className="pj-at-com-corpo">
        <div className="pj-at-cab">
          <strong className={`pj-at-nome${migrada ? ' pj-at-nome-migrada' : ''}`}>{nome}</strong>
          <Quando iso={a.created_at} editado={a.editado_em} />
        </div>
        {editando ? (
          <Suspense fallback={<p className="pj-nt-carregando">Carregando editor…</p>}>
            <ComentarioEditor
              focar
              inicial={a.corpo}
              rotulo="Editar comentário"
              rotuloEnviar="Salvar"
              onEnviar={async (corpo) => { const ok = await onSalvar(corpo); if (ok) fechar(); return ok }}
              onCancelar={fechar}
            />
          </Suspense>
        ) : (
          <div className="pj-at-bloco"><AnotacaoLeitura doc={a.corpo} vazio="(comentário vazio)" className="pj-at-texto" /></div>
        )}
        {!editando && (pode.editar || pode.excluir) && (
          <div className="pj-at-acoes">
            {pode.editar && <button ref={editarRef} type="button" className="pj-at-acao" onClick={() => setEditando(true)}>Editar</button>}
            {pode.excluir && <button type="button" className="pj-at-acao" onClick={onExcluir}>Excluir</button>}
          </div>
        )}
      </div>
    </article>
  )
}

function LinhaHistorico({ a, nivel, pessoas }) {
  const nome = nomeAutor(a, pessoas)
  return (
    <p className="pj-at-log">
      <span className="pj-at-log-bola" aria-hidden="true">{a.autor_id ? <AvatarPessoa nome={nome} /> : <AvatarPessoa vazio />}</span>
      <span className="pj-at-log-texto"><strong>{nome}</strong> {textoLog(a, nivel)}</span>
      <Quando iso={a.created_at} />
    </p>
  )
}

function ConfirmarExclusaoComentario({ onConfirmar, onCancelar }) {
  const [excluindo, setExcluindo] = useState(false)
  const [falhou, setFalhou] = useState(false)
  const cancelarRef = useRef(null)
  const id = useId()
  useEffect(() => {
    cancelarRef.current?.focus()
    const tecla = (e) => { if (e.key === 'Escape' && !excluindo) onCancelar() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [excluindo, onCancelar])

  async function confirmar() {
    setExcluindo(true)
    setFalhou(false)
    const ok = await onConfirmar()
    setExcluindo(false)
    if (!ok) setFalhou(true)
  }

  return createPortal(
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !excluindo) onCancelar() }}>
      <div className="modal pj-confirmar-modal" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-t`}>
        <h2 className="modal-title" id={`${id}-t`}>Excluir este comentário?</h2>
        {falhou && <p className="pj-confirmar-texto" role="alert">Não foi possível excluir. Tente de novo.</p>}
        <div className="modal-actions">
          <button ref={cancelarRef} type="button" className="btn-cancel" onClick={onCancelar} disabled={excluindo}>Cancelar</button>
          <button type="button" className="btn-danger" onClick={confirmar} disabled={excluindo}>
            {excluindo ? 'Excluindo…' : 'Excluir comentário'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
