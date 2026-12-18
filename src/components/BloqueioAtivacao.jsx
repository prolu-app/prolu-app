import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useConta } from '../contexts/ContaContext.jsx'
import { BONUS, BLOQUEIO_ATIVACAO as T } from '../content/boasvindas.js'
import { situacaoAtivacao } from '../utils/bonus.js'
import './BloqueioAtivacao.css'

// Terceira camada de uma rota, depois do papel (RotaProtegida) e do plano
// (BloqueioPlano): bônus do cadastro não ativado no escritório mostra só o
// cartão, sem montar a tela (nada é lido nem criado). É camada de UX; o
// servidor não bloqueia nada por causa da ativação (migration_077).
//   master      : botão "Ativar este bônus" (a tela abre na hora)
//   gestor/comum: pede ao responsável, sem botão
//   prolu_admin : caminho do Admin, sem botão
export default function BloqueioAtivacao({ bonus, children }) {
  const { user } = useAuth()
  const { bonusAtivos, ativarBonus } = useConta()
  const [busy, setBusy] = useState(false)
  const [erro, setErro] = useState(false)

  const situacao = situacaoAtivacao({ bonus, ativos: bonusAtivos, role: user?.role })
  if (situacao === 'livre') return children

  const info = BONUS[bonus]

  async function ativar() {
    setBusy(true); setErro(false)
    const { error } = await ativarBonus(bonus)
    setBusy(false)
    if (error) { console.error('[bonus] ativar', error); setErro(true) }
    // sem erro, bonusAtivos já mudou e este componente passa a mostrar a tela
  }

  return (
    <div className="ba-wrap">
      <section className="ba-card" aria-labelledby={`ba-titulo-${bonus}`}>
        <span className="ba-selo">{T.selo}</span>
        <h1 className="ba-titulo" id={`ba-titulo-${bonus}`}>{T.titulo}</h1>
        <p className="ba-bonus">{info.titulo}</p>
        <p className="ba-texto">{info.descricao}</p>
        {situacao === 'ativar' && (
          <button type="button" className="btn-primary ba-btn" onClick={ativar} disabled={busy} aria-busy={busy}>
            {busy ? T.ativando : T.botao}
          </button>
        )}
        {situacao === 'pedir' && <p className="ba-aviso" role="note">{T.pedir}</p>}
        {situacao === 'admin' && <p className="ba-aviso" role="note">{T.admin}</p>}
        {erro && <p className="ba-erro" role="alert">{T.erro}</p>}
      </section>
    </div>
  )
}
