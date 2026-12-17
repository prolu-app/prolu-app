import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import Logo from '../components/Logo.jsx'
import { SENHA_TEXTOS as T } from '../content/cadastro.js'
import { validar } from '../utils/cadastro.js'
import { ROTA_ENTRAR, linkComContexto } from '../utils/rotasAuth.js'
import { resultadoEnvioLink, segundosParaReenvio } from '../utils/senha.js'
import './Login.css'

// /recuperar-senha: pede o link para criar uma nova senha. A resposta é a
// mesma exista a conta ou não (sem enumeração de contas). Depois de enviar,
// o botão espera 60 s, com contagem visível.
export default function RecuperarSenha() {
  const { enviarLinkRecuperacao } = useAuth()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [erroCampo, setErroCampo] = useState('')
  const [resultado, setResultado] = useState(null) // { ok, mensagem }
  const [busy, setBusy] = useState(false)
  const [enviadoEm, setEnviadoEm] = useState(null)
  const [agora, setAgora] = useState(() => Date.now())

  const falta = segundosParaReenvio(enviadoEm, agora)
  useEffect(() => {
    if (!falta) return
    const t = setTimeout(() => setAgora(Date.now()), 1000)
    return () => clearTimeout(t)
  }, [falta, agora])

  async function handleSubmit(e) {
    e.preventDefault()
    if (busy || falta) return
    const erro = validar.email(email)
    setErroCampo(erro)
    if (erro) return
    setBusy(true)
    setResultado(null)
    let error = null
    try {
      ;({ error } = await enviarLinkRecuperacao(email))
    } catch (err) {
      error = err || true
    }
    setBusy(false)
    const r = resultadoEnvioLink(error)
    setResultado(r)
    if (r.ok) { setEnviadoEm(Date.now()); setAgora(Date.now()) }
  }

  const rotulo = busy ? 'Enviando…' : falta ? T.recuperarEspera(falta) : T.recuperarBotao

  return (
    <main className="login-wrap">
      <div className="login-card">
        <div className="login-logo">
          <Logo variante="positivo" altura={64} />
        </div>

        <h1 className="login-title">{T.recuperarTitulo}</h1>
        <p className="login-sub">{T.recuperarSub}</p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="login-field">
            <label className="modal-label" htmlFor="recuperar-email">E-mail</label>
            <input
              id="recuperar-email"
              className="modal-input login-input"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); if (erroCampo) setErroCampo('') }}
              onBlur={() => { if (email) setErroCampo(validar.email(email)) }}
              aria-invalid={erroCampo ? 'true' : undefined}
              aria-describedby={erroCampo ? 'recuperar-email-erro' : undefined}
              autoFocus
            />
            {erroCampo && <div id="recuperar-email-erro" className="login-campo-erro">{erroCampo}</div>}
          </div>

          <button type="submit" className="btn-primary login-btn" disabled={busy || falta > 0}>
            {rotulo}
          </button>
        </form>

        {resultado && (
          <div className={resultado.ok ? 'login-info' : 'login-error login-error--solto'} role={resultado.ok ? 'status' : 'alert'}>
            {resultado.mensagem}
          </div>
        )}

        <p className="login-switch">
          <Link to={linkComContexto(ROTA_ENTRAR, location.search)}>{T.voltarEntrar}</Link>
        </p>
      </div>
    </main>
  )
}
