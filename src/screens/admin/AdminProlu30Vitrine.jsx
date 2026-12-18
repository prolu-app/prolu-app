import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext.jsx'
import { useToast } from '../../contexts/ToastContext.jsx'
import { supabase, supabaseReady } from '../../services/supabaseClient.js'
import PageHeader, { PageContainer } from '../../components/PageHeader.jsx'
import { PROLU30_VITRINE_ADMIN as T, PROLU30_APRESENTACAO } from '../../content/prolu30.js'
import './AdminProlu30Vitrine.css'

// Vitrine do Prolu 30 (migration_076): próxima turma, preço e WhatsApp da
// página de apresentação (/prolu-30 sem ativação). Lê prolu30_vitrine direto
// e grava só pela RPC salvar_prolu30_vitrine (só prolu_admin). Campo vazio =
// some da página. Mesmo aviso de "sair sem salvar" das Tarefas do Prolu 30.

const VAZIO = { turma: '', preco: '', whats: '' }
const soDigitos = (v) => String(v || '').replace(/\D/g, '')
const normalizar = (f) => ({ turma: f.turma.trim(), preco: f.preco.trim(), whats: soDigitos(f.whats) })
const whatsValido = (v) => { const d = soDigitos(v); return !d || (d.length >= 10 && d.length <= 15 && !/[^\d\s()+.-]/.test(v)) }

function fmtDataHora(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function AdminProlu30Vitrine() {
  const { isProluAdmin } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState(false)
  const [form, setForm] = useState(VAZIO)
  const [salvo, setSalvo] = useState(VAZIO)
  const [meta, setMeta] = useState({ em: null, por: null })
  const [salvando, setSalvando] = useState(false)
  const [saida, setSaida] = useState(null)

  const alterado = !carregando && !erro && JSON.stringify(normalizar(form)) !== JSON.stringify(normalizar(salvo))
  const whatsErro = !whatsValido(form.whats)

  useEffect(() => { if (isProluAdmin) carregar() }, [isProluAdmin]) // eslint-disable-line react-hooks/exhaustive-deps

  function aplicar(linha) {
    const f = { turma: linha?.proxima_turma || '', preco: linha?.preco_texto || '', whats: linha?.whatsapp || '' }
    setForm(f)
    setSalvo(f)
  }

  async function carregar() {
    if (!supabaseReady) { setCarregando(false); return }
    setCarregando(true)
    setErro(false)
    const { data, error } = await supabase.from('prolu30_vitrine')
      .select('proxima_turma, preco_texto, whatsapp, atualizado_em, atualizado_por').maybeSingle()
    if (error) { console.error('[admin] vitrine prolu 30', error); setErro(true); setCarregando(false); return }
    aplicar(data)
    let por = null
    if (data?.atualizado_por) {
      const { data: u } = await supabase.from('usuarios').select('nome').eq('id', data.atualizado_por).maybeSingle()
      por = u?.nome || null
    }
    setMeta({ em: data?.atualizado_em || null, por })
    setCarregando(false)
  }

  async function salvar() {
    if (!alterado || salvando) return true
    if (whatsErro) { toast(T.whatsInvalido); return false }
    setSalvando(true)
    const { data, error } = await supabase.rpc('salvar_prolu30_vitrine', {
      p_proxima_turma: form.turma, p_preco_texto: form.preco, p_whatsapp: form.whats,
    })
    setSalvando(false)
    if (error) {
      toast(['42501', '22023'].includes(error.code) && error.message ? error.message : T.erroSalvar)
      return false
    }
    aplicar(data)
    setMeta(m => ({ em: data?.atualizado_em || m.em, por: m.por }))
    toast(T.salvo)
    carregar()
    return true
  }

  // ── sair sem salvar ── (mesmo padrão das Tarefas do Prolu 30)
  const salvarRef = useRef(salvar)
  salvarRef.current = salvar
  useEffect(() => {
    if (!alterado) return undefined
    const aviso = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', aviso)
    return () => window.removeEventListener('beforeunload', aviso)
  }, [alterado])
  useEffect(() => {
    if (!alterado) return undefined
    const clique = e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = e.target.closest?.('a[href]')
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const destino = new URL(a.href, window.location.href)
      if (destino.origin !== window.location.origin || destino.pathname === window.location.pathname) return
      e.preventDefault()
      e.stopPropagation()
      setSaida(destino.pathname + destino.search + destino.hash)
    }
    document.addEventListener('click', clique, true)
    return () => document.removeEventListener('click', clique, true)
  }, [alterado])
  useEffect(() => {
    const atalho = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); salvarRef.current() } }
    window.addEventListener('keydown', atalho)
    return () => window.removeEventListener('keydown', atalho)
  }, [])

  if (!isProluAdmin) return null

  const n = normalizar(form)
  const ultima = fmtDataHora(meta.em)
  const mudar = (campo) => (e) => setForm(f => ({ ...f, [campo]: e.target.value }))

  return (
    <PageContainer>
      <PageHeader
        titulo={T.titulo}
        descricao={T.descricao}
        acoes={(
          <button className="btn-primary" onClick={salvar} disabled={!alterado || salvando}>
            {salvando ? 'Salvando…' : alterado ? T.salvar : 'Salvo'}
          </button>
        )}
      />

      {carregando ? (
        <p className="p30v-vazio">Carregando…</p>
      ) : erro ? (
        <p className="p30v-vazio">{T.erroCarregar}</p>
      ) : (
        <div className="p30v">
          <form className="card p30v-form" onSubmit={(e) => { e.preventDefault(); salvar() }} noValidate>
            <div className="modal-field">
              <label className="modal-label" htmlFor="p30v-turma">{T.turmaRotulo}</label>
              <input id="p30v-turma" className="modal-input" value={form.turma} maxLength={60}
                onChange={mudar('turma')} placeholder={T.turmaExemplo} aria-describedby="p30v-turma-ajuda" />
              <p className="p30v-ajuda" id="p30v-turma-ajuda">{T.turmaAjuda}</p>
            </div>
            <div className="modal-field">
              <label className="modal-label" htmlFor="p30v-preco">{T.precoRotulo}</label>
              <input id="p30v-preco" className="modal-input" value={form.preco} maxLength={40}
                onChange={mudar('preco')} placeholder={T.precoExemplo} aria-describedby="p30v-preco-ajuda" />
              <p className="p30v-ajuda" id="p30v-preco-ajuda">{T.precoAjuda}</p>
            </div>
            <div className="modal-field">
              <label className="modal-label" htmlFor="p30v-whats">{T.whatsRotulo}</label>
              <input id="p30v-whats" className="modal-input" value={form.whats} maxLength={25} inputMode="tel"
                onChange={mudar('whats')} placeholder={T.whatsExemplo}
                aria-invalid={whatsErro || undefined} aria-describedby="p30v-whats-ajuda" />
              <p className={`p30v-ajuda${whatsErro ? ' p30v-erro' : ''}`} id="p30v-whats-ajuda" aria-live="polite">
                {whatsErro ? T.whatsInvalido : T.whatsAjuda}
              </p>
            </div>
            <p className="p30v-meta">
              {ultima ? T.ultimaEdicao(ultima, meta.por) : null}
              {alterado && <span className="p30v-pendente">{ultima ? ' · ' : ''}Alterações não salvas</span>}
            </p>
          </form>

          <section className="p30v-previa" aria-labelledby="p30v-previa-titulo">
            <h2 className="section-title p30v-previa-titulo" id="p30v-previa-titulo">{T.previaTitulo}</h2>
            <div className="p30v-previa-cartao">
              {n.preco ? <p className="p30v-previa-preco">{n.preco}</p> : <p className="p30v-previa-vazio">{T.previaSemPreco}</p>}
              {n.turma ? <p className="p30v-previa-turma">{PROLU30_APRESENTACAO.turma(n.turma)}</p> : <p className="p30v-previa-vazio">{T.previaSemTurma}</p>}
              <p className="p30v-previa-botao">{T.previaBotao(!!n.whats && !whatsErro)}</p>
            </div>
          </section>
        </div>
      )}

      {saida && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget && !salvando) setSaida(null) }}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="p30v-sair-titulo" aria-describedby="p30v-sair-texto">
            <div className="modal-title" id="p30v-sair-titulo">Sair sem salvar?</div>
            <p className="p30v-sair-texto" id="p30v-sair-texto">{T.sairTexto}</p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setSaida(null)} disabled={salvando} autoFocus>Continuar editando</button>
              <button className="btn-danger" onClick={() => { const d = saida; setSaida(null); navigate(d) }} disabled={salvando}>Sair sem salvar</button>
              <button className="btn-confirm" disabled={salvando}
                onClick={async () => { const d = saida; if (await salvar()) { setSaida(null); navigate(d) } }}>
                {salvando ? 'Salvando…' : 'Salvar e sair'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  )
}
