import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { PasswordField } from '../components/PasswordField.jsx'
import Logo from '../components/Logo.jsx'
import { SENHA_TEXTOS } from '../content/cadastro.js'
import { AVISO_LINK_VENCIDO, ROTA_CADASTRO, ROTA_RECUPERAR, linkComContexto } from '../utils/rotasAuth.js'
import './Login.css'

// /entrar. Depois do login, quem leva para ?volta= (ou para o início) é o
// App.jsx (decidirRotaAuth em utils/rotasAuth.js): aqui só se entra.
export default function Login() {
  const { signIn } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // ?volta= e utm_* que chegaram aqui seguem para o /cadastro e o /recuperar-senha
  const linkCadastro = linkComContexto(ROTA_CADASTRO, location.search)
  const linkRecuperar = linkComContexto(ROTA_RECUPERAR, location.search)

  // link do e-mail vencido ou já usado (App.jsx manda para cá com o aviso no
  // state da navegação). Some ao digitar; trocar de tela já o descarta.
  const aviso = location.state?.aviso === AVISO_LINK_VENCIDO
  function tirarAviso() {
    if (aviso) navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }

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
          <Logo variante="positivo" altura={64} />
        </div>

        <h1 className="login-title">Entrar</h1>

        {aviso && <p className="login-aviso" role="status">{SENHA_TEXTOS.avisoLinkVencido}</p>}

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
              onChange={(e) => { setEmail(e.target.value); tirarAviso() }}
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
              onChange={(e) => { setPassword(e.target.value); tirarAviso() }}
            />
            <div className="login-esqueci"><Link to={linkRecuperar}>{SENHA_TEXTOS.esqueci}</Link></div>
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
