import { useEffect, useState } from 'react'
import { supabase } from '../../services/supabaseClient.js'
import { useToast } from '../../contexts/ToastContext.jsx'
import { BONUS, ADMIN_BONUS as T } from '../../content/boasvindas.js'
import { BONUS_CHAVES } from '../../utils/bonus.js'

// Seção "Bônus do cadastro" do detalhe do escritório (prolu_admin), da
// migration_077: estado dos 3 bônus (data e origem) e "Ativar tudo", que
// chama ativar_todos_bonus com confirmação que nomeia o escritório e lista
// os bônus que faltam. Só ativa o que falta; nada é criado nas telas.

function fmtDate(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleDateString('pt-BR')
}

export default function AdminBonusEscritorio({ escritorio }) {
  const toast = useToast()
  const [linhas, setLinhas] = useState(undefined) // undefined = carregando
  const [erro, setErro] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [busy, setBusy] = useState(false)
  const [versao, setVersao] = useState(0)

  useEffect(() => {
    let vivo = true
    setLinhas(undefined); setErro(false)
    supabase.from('empresa_bonus')
      .select('bonus, ativado_em, origem')
      .eq('empresa_id', escritorio.id)
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) { console.error('[admin] bônus', error); setErro(true); setLinhas([]); return }
        setLinhas(data || [])
      })
    return () => { vivo = false }
  }, [escritorio.id, versao])

  const porChave = Object.fromEntries((linhas || []).map((l) => [l.bonus, l]))
  const faltam = BONUS_CHAVES.filter((k) => !porChave[k])

  async function ativarTudo() {
    setBusy(true)
    const { error } = await supabase.rpc('ativar_todos_bonus', { p_empresa_id: escritorio.id })
    setBusy(false)
    if (error) {
      console.error('[admin] ativar todos os bônus', error)
      toast(['42501', '22023'].includes(error.code) && error.message ? error.message : T.erro)
      return
    }
    toast(T.feito(escritorio.nome))
    setConfirmar(false)
    setVersao((v) => v + 1)
  }

  return (
    <section className="gp-secao" aria-labelledby="gp-bonus-titulo">
      <div className="gp-secao-head">
        <h3 className="section-title gp-secao-titulo" id="gp-bonus-titulo">{T.titulo}</h3>
      </div>
      {linhas === undefined ? (
        <p className="esc-loading">Carregando…</p>
      ) : erro ? (
        <p className="esc-loading">{T.erroCarregar}</p>
      ) : (
        <div className="gp-acoes">
          <ul className="gp-bonus-lista">
            {BONUS_CHAVES.map((k) => {
              const l = porChave[k]
              return (
                <li key={k} className="gp-bonus-item">
                  <span className={`pill ${l ? 'pill-green' : 'pill-gray'}`}><span className="dot" />{BONUS[k].titulo}</span>
                  <span className="gp-prolu30-meta">
                    {l ? T.ativadoEm(fmtDate(l.ativado_em), T.origem[l.origem] || l.origem) : T.naoAtivado}
                  </span>
                </li>
              )
            })}
          </ul>
          <div className="gp-acao-botoes">
            {faltam.length > 0
              ? <button className="btn-confirm" onClick={() => setConfirmar(true)}>{T.ativarTudo}</button>
              : <span className="gp-prolu30-meta">{T.todos}</span>}
          </div>
        </div>
      )}

      {confirmar && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !busy) setConfirmar(false) }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="gp-bonus-conf-titulo" aria-describedby="gp-bonus-conf-texto">
            <div className="modal-title" id="gp-bonus-conf-titulo">{T.confirmarTitulo}</div>
            <p className="gp-confirma-texto" id="gp-bonus-conf-texto">
              {T.confirmar(escritorio.nome, faltam.map((k) => BONUS[k].titulo).join(', '))}
            </p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setConfirmar(false)} disabled={busy} autoFocus>Cancelar</button>
              <button className="btn-confirm" onClick={ativarTudo} disabled={busy}>{busy ? T.ativando : T.ativarTudo}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
