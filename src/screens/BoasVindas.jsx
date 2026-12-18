import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useConta } from '../contexts/ContaContext.jsx'
import { BONUS, BOAS_VINDAS as T } from '../content/boasvindas.js'
import { BONUS_CHAVES, situacaoAtivacao } from '../utils/bonus.js'
import { PARTICULAS, cartaoEmDestaque, celebrarTransicao } from '../utils/boasVindasEstado.js'
import './BoasVindas.css'

// Rota /boas-vindas (migration_077): os 3 bônus do cadastro, cada um com o
// seu botão "Ativar" (só o master). Escritório novo chega aqui depois do
// perfil; qualquer pessoa logada pode abrir, e "Ir para o início" está
// sempre disponível. Gestor e comum veem o estado e o pedido ao responsável;
// o prolu_admin vê o caminho do Admin.
//
// Visual: o contador "n/3" é o centro do hero; o próximo bônus a ativar fica
// em destaque ("Comece por aqui", botão que brilha 3 vezes e descansa);
// cartão ativado fica escuro com o check que se desenha; ao chegar em 3 de 3
// durante a visita, partículas e o título final. Abrir a tela já completa
// mostra o estado final sem animação. prefers-reduced-motion: sem pulso, sem
// partículas e sem desenho de traço (CSS e aqui).

// item de acesso (AuthContext.acesso) da tela de cada bônus, para o "Abrir"
const ACESSO_DO_BONUS = {
  pagina_formulario: 'minhaPagina',
  crm_precificacao: 'crm',
  treinamentos: 'baseConhecimento',
}

function reduzMovimento() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function IconeCheck({ desenhar }) {
  return (
    <svg className={`bv-check${desenhar ? ' bv-check--desenhar' : ''}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" pathLength="1" />
    </svg>
  )
}

export default function BoasVindas() {
  const { user, acesso } = useAuth()
  const { bonusAtivos, ativarBonus } = useConta()
  const [ativando, setAtivando] = useState(null)
  const [erro, setErro] = useState(null)
  // bônus ativados nesta visita: só eles desenham o check
  const [recentes, setRecentes] = useState([])
  const [celebrando, setCelebrando] = useState(false)
  const [focoPendente, setFocoPendente] = useState(false)
  const destaqueRef = useRef(null)
  const inicioRef = useRef(null)

  const ativos = bonusAtivos || []
  const total = BONUS_CHAVES.length
  const n = BONUS_CHAVES.filter((k) => ativos.includes(k)).length
  const completo = n === total
  // quem não é master: a mesma mensagem do cartão de ativação, uma vez só
  const situacaoGeral = situacaoAtivacao({ bonus: 'x', ativos: [], role: user?.role })
  const destaque = cartaoEmDestaque({ ativos, podeAtivar: situacaoGeral === 'ativar' })

  // celebração só na passagem para 3 de 3 durante a visita
  const anteriorRef = useRef(bonusAtivos ? n : null)
  useEffect(() => {
    const anterior = anteriorRef.current
    anteriorRef.current = bonusAtivos ? n : null
    if (!celebrarTransicao(anterior, n, total) || reduzMovimento()) return undefined
    setCelebrando(true)
    const t = setTimeout(() => setCelebrando(false), 1100)
    return () => clearTimeout(t)
  }, [n, total, bonusAtivos])

  // depois de ativar, o foco vai para o próximo passo (ou para o início)
  useEffect(() => {
    if (!focoPendente) return
    setFocoPendente(false);
    (destaqueRef.current || inicioRef.current)?.focus()
  }, [focoPendente, destaque])

  async function ativar(chave) {
    setAtivando(chave); setErro(null)
    const { error } = await ativarBonus(chave)
    setAtivando(null)
    if (error) { console.error('[bonus] ativar', error); setErro(chave); return }
    setRecentes((r) => (r.includes(chave) ? r : [...r, chave]))
    setFocoPendente(true)
  }

  return (
    <div className={`bv${completo ? ' bv--completo' : ''}`}>
      <header className="bv-cabeca">
        <span className="bv-selo">{T.selo}</span>
        <h1 className="bv-titulo">{completo ? T.tituloFinal : T.titulo}</h1>
        {!completo && <p className="bv-subtitulo">{T.subtitulo}</p>}

        <div className="bv-progresso" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={n}
          aria-valuetext={T.progresso(n, total)} aria-label={T.progresso(n, total)}>
          <div className="bv-contador-wrap" aria-hidden="true">
            <span className="bv-contador">{T.contador(n, total)}</span>
            {celebrando && (
              <span className="bv-particulas">
                {PARTICULAS.map((p, i) => (
                  <span key={i} className="bv-particula"
                    style={{ '--dx': `${p.dx}px`, '--dy': `${p.dy}px`, '--atraso': `${p.atraso}ms` }} />
                ))}
              </span>
            )}
          </div>
          <div className="bv-segmentos" aria-hidden="true">
            {BONUS_CHAVES.map((k, i) => (
              <span key={k} className={`bv-segmento${i < n ? ' bv-segmento--cheio' : ''}`}><span className="bv-segmento-luz" /></span>
            ))}
          </div>
        </div>
        <span className="bv-sr" aria-live="polite">{T.progresso(n, total)}</span>

        {situacaoGeral === 'pedir' && !completo && <p className="bv-aviso" role="note">{T.pedir}</p>}
        {situacaoGeral === 'admin' && !completo && <p className="bv-aviso" role="note">{T.admin}</p>}
      </header>

      <div className="bv-cartoes">
        {BONUS_CHAVES.map((chave) => {
          const info = BONUS[chave]
          const ativo = ativos.includes(chave)
          const emDestaque = chave === destaque
          const podeAbrir = ativo && acesso?.[ACESSO_DO_BONUS[chave]]
          const classe = `bv-cartao${ativo ? ' bv-cartao--ativo' : ''}${emDestaque ? ' bv-cartao--destaque' : ''}`
          return (
            <section key={chave} className={classe} aria-labelledby={`bv-${chave}`}>
              {emDestaque && <span className="bv-comece">{T.comece}</span>}
              <h2 className="bv-cartao-titulo" id={`bv-${chave}`}>{info.titulo}</h2>
              <p className="bv-cartao-texto">{info.descricao}</p>
              <div className="bv-cartao-pe">
                {ativo ? (
                  <>
                    <span className="bv-estado"><IconeCheck desenhar={recentes.includes(chave)} />{T.ativado}</span>
                    {podeAbrir && <Link className="bv-abrir" to={info.abrir}>{T.abrir}</Link>}
                  </>
                ) : situacaoGeral === 'ativar' ? (
                  // a key muda quando o destaque chega: o botão remonta e o
                  // brilho roda de novo (3 vezes e para)
                  <button key={emDestaque ? 'destaque' : 'normal'} type="button"
                    ref={emDestaque ? destaqueRef : undefined}
                    className={`btn-primary bv-ativar${emDestaque ? ' bv-ativar--pulso' : ''}`}
                    onClick={() => ativar(chave)} disabled={ativando !== null} aria-busy={ativando === chave}>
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
        <Link ref={inicioRef} className={completo ? 'btn-primary bv-inicio bv-inicio--principal' : 'bv-inicio'} to="/">{T.irInicio}</Link>
      </div>
    </div>
  )
}
