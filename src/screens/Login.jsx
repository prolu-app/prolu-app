import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { PasswordField } from '../components/PasswordField.jsx'
import { CHAVES_UTM } from '../utils/cadastro.js'
import { ROTA_CADASTRO } from '../utils/rotasAuth.js'
import './Login.css'

// /entrar. Depois do login, quem leva para ?volta= (ou para o início) é o
// App.jsx (decidirRotaAuth em utils/rotasAuth.js): aqui só se entra.
export default function Login() {
  const { signIn } = useAuth()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // utm_* que chegaram aqui seguem para o /cadastro
  const utm = new URLSearchParams()
  const atual = new URLSearchParams(location.search)
  for (const k of CHAVES_UTM) if (atual.get(k)) utm.set(k, atual.get(k))
  const linkCadastro = utm.toString() ? `${ROTA_CADASTRO}?${utm}` : ROTA_CADASTRO

  async function handleSubmit(e) {
    e.preventDefault()
    if (!email || !password) { setError('Preencha e-mail e senha.'); return }
    setBusy(true)
    setError('')
    const { error } = await signIn(email, password)
    setBusy(false)
    if (error) setError('Não foi possível entrar. Confira seus dados.')
  }

  return (
    <main className="login-wrap">
      <div className="login-card">
        <div className="login-logo">
          <div className="logo-mark"><span>prolu</span></div>
          <div className="logo-sub">app</div>
        </div>

        <h1 className="login-title">Entrar</h1>

        <form onSubmit={handleSubmit} noValidate>
          <div className="login-field">
            <label className="modal-label" htmlFor="entrar-email">E-mail</label>
            <input
              id="entrar-email"
              className="modal-input login-input"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </div>
          <div className="login-field">
            <label className="modal-label" htmlFor="entrar-senha">Senha</label>
            <PasswordField
              id="entrar-senha"
              name="password"
              className="modal-input login-input"
              autoComplete="current-password"
              botaoNoTab
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && <div className="login-error" role="alert">{error}</div>}

          <button type="submit" className="btn-primary login-btn" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>

        <p className="login-switch">
          <Link to={linkCadastro}>Criar conta grátis</Link>
        </p>
      </div>
    </main>
  )
}
