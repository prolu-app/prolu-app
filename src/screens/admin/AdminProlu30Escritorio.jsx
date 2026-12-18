import { useEffect, useState } from 'react'
import { supabase } from '../../services/supabaseClient.js'
import { useToast } from '../../contexts/ToastContext.jsx'
import { PROLU30_ADMIN as T } from '../../content/prolu30.js'

// Seção "Prolu 30" do detalhe do escritório (prolu_admin). Lê a linha de
// empresa_prolu30 (só o prolu_admin lê) e ativa/desativa pelas RPCs da
// migration_075, sempre com confirmação que nomeia o escritório.

function fmtDate(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleDateString('pt-BR')
}

function mensagemErro(error, padrao) {
  return ['42501', '22023', 'P0002'].includes(error?.code) && error.message ? error.message : padrao
}

export default function AdminProlu30Escritorio({ escritorio }) {
  const toast = useToast()
  const [linha, setLinha] = useState(undefined) // undefined = carregando; null = nunca ativado
  const [erro, setErro] = useState(false)
  const [confirmar, setConfirmar] = useState(null) // 'ativar' | 'desativar'
  const [turma, setTurma] = useState('')
  const [busy, setBusy] = useState(false)
  const [versao, setVersao] = useState(0)

  useEffect(() => {
    let vivo = true
    setLinha(undefined); setErro(false)
    supabase.from('empresa_prolu30')
      .select('ativo, ativado_em, turma, acoes_copiadas_em')
      .eq('empresa_id', escritorio.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) { console.error('[admin] prolu 30', error); setErro(true); setLinha(null); return }
        setLinha(data || null)
      })
    return () => { vivo = false }
  }, [escritorio.id, versao])

  function abrir(tipo) {
    setTurma(linha?.turma || '')
    setConfirmar(tipo)
  }

  async function aplicar() {
    setBusy(true)
    const { data, error } = confirmar === 'ativar'
      ? await supabase.rpc('ativar_prolu30', { p_empresa_id: escritorio.id, p_turma: turma.trim() || null })
      : await supabase.rpc('desativar_prolu30', { p_empresa_id: escritorio.id })
    setBusy(false)
    if (error) { toast(mensagemErro(error, 'Não foi possível salvar o Prolu 30')); return }
    if (confirmar === 'ativar') {
      const n = Number(data?.acoes_copiadas || 0)
      if (!data?.acoes_copiadas_em) toast(T.modeloVazio(escritorio.nome))
      else toast(`Prolu 30 ativado para ${escritorio.nome}${n ? ` (${n} ${n === 1 ? 'ação copiada' : 'ações copiadas'})` : ''}`)
    } else {
      toast(`Prolu 30 desativado para ${escritorio.nome}`)
    }
    setConfirmar(null)
    setVersao((v) => v + 1)
  }

  const ativo = linha?.ativo === true
  const primeira = !linha?.acoes_copiadas_em
  // ativado com o modelo vazio (migration_075 não grava a marca): pode receber as tarefas depois
  const semTarefas = ativo && primeira
  const tituloAtivar = semTarefas ? T.confirmarCopiarTitulo(escritorio.nome) : T.confirmarAtivarTitulo(escritorio.nome)
  const rotuloAtivar = semTarefas ? T.copiar : linha ? T.reativar : T.ativar

  return (
    <section className="gp-secao" aria-labelledby="gp-prolu30-titulo">
      <div className="gp-secao-head">
        <h3 className="section-title gp-secao-titulo" id="gp-prolu30-titulo">{T.secao}</h3>
      </div>
      {linha === undefined ? (
        <p className="esc-loading">Carregando…</p>
      ) : erro ? (
        <p className="esc-loading">Não foi possível ler o Prolu 30. Confira se a migration 075 foi rodada.</p>
      ) : (
        <div className="gp-acoes">
          <div className="gp-prolu30-estado">
            <span className={`pill ${ativo ? 'pill-green' : 'pill-gray'}`}>
              <span className="dot" />{ativo ? T.ativo : linha ? T.desativado : T.naoAtivado}
            </span>
            {linha && (
              <span className="gp-prolu30-meta">
                Ativado em {fmtDate(linha.ativado_em)}{linha.turma ? ` · Turma ${linha.turma}` : ''}
              </span>
            )}
            {semTarefas && <span className="gp-prolu30-meta">{T.semTarefas}</span>}
          </div>
          <div className="gp-acao-botoes">
            {semTarefas && <button className="btn-confirm" onClick={() => abrir('ativar')}>{T.copiar}</button>}
            {ativo
              ? <button className="btn-cancel" onClick={() => abrir('desativar')}>{T.desativar}</button>
              : <button className="btn-confirm" onClick={() => abrir('ativar')}>{rotuloAtivar}</button>}
          </div>
        </div>
      )}

      {confirmar && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !busy) setConfirmar(null) }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="gp-p30-titulo" aria-describedby="gp-p30-texto">
            <div className="modal-title" id="gp-p30-titulo">
              {confirmar === 'ativar' ? tituloAtivar : T.confirmarDesativarTitulo(escritorio.nome)}
            </div>
            <p className="gp-confirma-texto" id="gp-p30-texto">
              {confirmar === 'desativar' ? T.confirmarDesativar : semTarefas ? T.confirmarCopiar : primeira ? T.confirmarAtivarPrimeira : T.confirmarReativar}
            </p>
            {confirmar === 'ativar' && !semTarefas && (
              <div className="modal-field">
                <label className="modal-label" htmlFor="gp-p30-turma">{T.turmaRotulo}</label>
                <input id="gp-p30-turma" className="modal-input" value={turma} maxLength={40}
                  onChange={(e) => setTurma(e.target.value)} placeholder={T.turmaExemplo} aria-describedby="gp-p30-turma-ajuda" />
                <p className="gp-p30-ajuda" id="gp-p30-turma-ajuda">{T.turmaAjuda}</p>
              </div>
            )}
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setConfirmar(null)} disabled={busy} autoFocus>Cancelar</button>
              <button className={confirmar === 'ativar' ? 'btn-confirm' : 'btn-danger'} onClick={aplicar} disabled={busy}>
                {busy ? 'Salvando…' : confirmar === 'ativar' ? rotuloAtivar : T.desativar}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
