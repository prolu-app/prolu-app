import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useConta } from '../contexts/ContaContext.jsx'
import { BONUS, BOAS_VINDAS as T } from '../content/boasvindas.js'
import { BONUS_CHAVES, situacaoAtivacao } from '../utils/bonus.js'
import './BoasVindas.css'

// Rota /boas-vindas (migration_077): os 3 bônus do cadastro, cada um com o
// seu botão "Ativar" (só o master). Escritório novo chega aqui depois do
// perfil; qualquer pessoa logada pode abrir, e "Ir para o início" está
// sempre disponível. Gestor e comum veem o estado e o pedido ao responsável;
// o prolu_admin vê o caminho do Admin.

// item de acesso (AuthContext.acesso) da tela de cada bônus, para o "Abrir"
const ACESSO_DO_BONUS = {
  pagina_formulario: 'minhaPagina',
  crm_precificacao: 'crm',
  treinamentos: 'baseConhecimento',
}

export default function BoasVindas() {
  const { user, acesso } = useAuth()
  const { bonusAtivos, ativarBonus } = useConta()
  const [ativando, setAtivando] = useState(null)
  const [erro, setErro] = useState(null)

  const ativos = bonusAtivos || []
  const total = BONUS_CHAVES.length
  const n = BONUS_CHAVES.filter((k) => ativos.includes(k)).length
  // quem não é master: a mesma mensagem do cartão de ativação, uma vez só
  const situacaoGeral = situacaoAtivacao({ bonus: 'x', ativos: [], role: user?.role })

  async function ativar(chave) {
    setAtivando(chave); setErro(null)
    const { error } = await ativarBonus(chave)
    setAtivando(null)
    if (error) { console.error('[bonus] ativar', error); setErro(chave) }
  }

  return (
    <div className="bv">
      <header className="bv-cabeca">
        <span className="bv-selo">{T.selo}</span>
        <h1 className="bv-titulo">{T.titulo}</h1>
        <p className="bv-subtitulo">{T.subtitulo}</p>
        <div className="bv-progresso">
          <div className="bv-barra" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={n}
            aria-valuetext={T.progresso(n, total)} aria-label={T.progresso(n, total)}>
            <div className="bv-barra-cheia" style={{ width: `${Math.round((n / total) * 100)}%` }} />
          </div>
          <span className="bv-progresso-texto" aria-live="polite">{T.progresso(n, total)}</span>
        </div>
        {situacaoGeral === 'pedir' && n < total && <p className="bv-aviso" role="note">{T.pedir}</p>}
        {situacaoGeral === 'admin' && n < total && <p className="bv-aviso" role="note">{T.admin}</p>}
      </header>

      <div className="bv-cartoes">
        {BONUS_CHAVES.map((chave) => {
          const info = BONUS[chave]
          const ativo = ativos.includes(chave)
          const podeAbrir = ativo && acesso?.[ACESSO_DO_BONUS[chave]]
          return (
            <section key={chave} className={`bv-cartao${ativo ? ' bv-cartao--ativo' : ''}`} aria-labelledby={`bv-${chave}`}>
              <h2 className="bv-cartao-titulo" id={`bv-${chave}`}>{info.titulo}</h2>
              <p className="bv-cartao-texto">{info.descricao}</p>
              <div className="bv-cartao-pe">
                {ativo ? (
                  <>
                    <span className="bv-estado">{T.ativado}</span>
                    {podeAbrir && <Link className="bv-abrir" to={info.abrir}>{T.abrir}</Link>}
                  </>
                ) : situacaoGeral === 'ativar' ? (
                  <button type="button" className="btn-primary bv-ativar" onClick={() => ativar(chave)}
                    disabled={ativando !== null} aria-busy={ativando === chave}>
                    {ativando === chave ? T.ativando : T.ativar}
                  </button>
                ) : null}
              </div>
              {erro === chave && <p className="bv-erro" role="alert">{T.erro}</p>}
            </section>
          )
        })}
      </div>

      <div className="bv-rodape">
        <Link className="bv-inicio" to="/">{T.irInicio}</Link>
      </div>
    </div>
  )
}
