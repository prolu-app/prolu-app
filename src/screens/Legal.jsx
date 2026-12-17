import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { TERMOS, PRIVACIDADE } from '../content/legal.js'
import Logo from '../components/Logo.jsx'
import { normalizarCaminho } from '../utils/rotasAuth.js'
import './Legal.css'

// /termos e /privacidade: públicas, com ou sem sessão (o App desvia antes de
// carregar a sessão, como /aceitar-convite). Textos em src/content/legal.js.
const DOCS = { '/termos': TERMOS, '/privacidade': PRIVACIDADE }

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

// '2026-12-16' → '16 de dezembro de 2026'
function dataPorExtenso(iso) {
  const [a, m, d] = String(iso || '').split('-').map(Number)
  return a && m >= 1 && m <= 12 && d ? `${d} de ${MESES[m - 1]} de ${a}` : iso
}

export default function Legal() {
  const location = useLocation()
  const navigate = useNavigate()
  const doc = DOCS[normalizarCaminho(location.pathname)] || TERMOS

  useEffect(() => {
    const antes = document.title
    document.title = `${doc.titulo} · Prolu`
    return () => { document.title = antes }
  }, [doc])

  // aberta em aba nova (link do cadastro): não há para onde voltar → início
  function voltar(e) {
    if (window.history.length > 1) { e.preventDefault(); navigate(-1) }
  }

  return (
    <div className="legal">
      <header className="legal-topo">
        <Logo variante="positivo" altura={48} />
        <Link to="/" className="legal-voltar" onClick={voltar}>Voltar</Link>
      </header>
      <main className="legal-texto">
        <h1>{doc.titulo}</h1>
        <p className="legal-meta">
          Última atualização: {dataPorExtenso(doc.atualizadoEm)} · Versão {doc.versao}
        </p>
        {doc.secoes.map((s, i) => (
          <section key={i}>
            {s.titulo && <h2>{s.titulo}</h2>}
            {s.conteudo.map((b, j) => (typeof b === 'string'
              ? <p key={j}>{b}</p>
              : <ul key={j}>{b.lista.map((item, k) => <li key={k}>{item}</li>)}</ul>))}
          </section>
        ))}
      </main>
    </div>
  )
}
