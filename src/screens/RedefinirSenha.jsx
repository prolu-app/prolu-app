import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useToast } from '../contexts/ToastContext.jsx'
import { PasswordField } from '../components/PasswordField.jsx'
import Logo from '../components/Logo.jsx'
import { SENHA_TEXTOS as T } from '../content/cadastro.js'
import { ROTA_ENTRAR, ROTA_RECUPERAR } from '../utils/rotasAuth.js'
import { errosNovaSenha, mensagemErroNovaSenha } from '../utils/senha.js'
import './Login.css'

// Espera máxima pela sessão de recuperação, contada da abertura da página
export const ESPERA_SESSAO_MS = 4000

// /redefinir-senha. Só funciona com a sessão aberta pelo link de recuperação
// (AuthContext: recuperacao). O App mostra esta tela em qualquer URL enquanto
// a recuperação estiver pendente. Sem sessão de recuperação (link vencido,
// já usado ou aberto direto): espera até 4 s e explica.
// linkVencido: o endereço chegou com erro (otp_expired etc.): explica já.
export default function RedefinirSenha({ linkVencido = false }) {
  const { user, recuperacao, definirNovaSenha, signOut } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const pronta = !!user && recuperacao

  const [esgotou, setEsgotou] = useState(() => linkVencido || performance.now() >= ESPERA_SESSAO_MS)
  useEffect(() => {
    if (pronta || esgotou) return
    const t = setTimeout(() => setEsgotou(true), Math.max(0, ESPERA_SESSAO_MS - performance.now()))
    return () => clearTimeout(t)
  }, [pronta, esgotou])

  const [senha, setSenha] = useState('')
  const [repetir, setRepetir] = useState('')
  const [erros, setErros] = useState({})
  const [tocados, setTocados] = useState({})
  const [erroEnvio, setErroEnvio] = useState('')
  const [busy, setBusy] = useState(false)

  function validarCampo(campo, valores) {
    const todos = errosNovaSenha(valores)
    setErros(e => ({ ...e, [campo]: todos[campo] || '' }))
  }
  function aoDigitar(campo, valor) {
    const valores = { senha, repetir, [campo === 'senha' ? 'senha' : 'repetir']: valor }
    if (campo === 'senha') setSenha(valor); else setRepetir(valor)
    setErroEnvio('')
    // erro some assim que o campo fica certo; só reaparece ao sair do campo
    if (erros[campo]) validarCampo(campo, valores)
    if (campo === 'senha' && erros.senhaRepetida) validarCampo('senhaRepetida', valores)
  }
  function aoSair(campo) {
    setTocados(t => ({ ...t, [campo]: true }))
    if ((campo === 'senha' ? senha : repetir) || tocados[campo]) validarCampo(campo, { senha, repetir })
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (busy) return
    const todos = errosNovaSenha({ senha, repetir })
    setErros(todos)
    setTocados({ senha: true, senhaRepetida: true })
    if (Object.keys(todos).length) return
    setBusy(true)
    setErroEnvio('')
    let error = null
    try {
      ;({ error } = await definirNovaSenha(senha))
    } catch (err) {
      error = err || true
    }
    setBusy(false)
    if (error) { setErroEnvio(mensagemErroNovaSenha(error)); return }
    // a recuperação acabou: o App sai desta tela e abre o início, já logado
    toast(T.redefinirSucesso)
  }

  const cabecalho = (
    <div className="login-logo">
      <Logo variante="positivo" altura={64} />
    </div>
  )

  if (!pronta && !esgotou) {
    return (
      <main className="login-wrap">
        <div className="login-card" aria-busy="true">
          {cabecalho}
          <h1 className="login-title">{T.redefinirTitulo}</h1>
          <p className="login-esperando" role="status">Abrindo o link…</p>
        </div>
      </main>
    )
  }

  if (!pronta) {
    return (
      <main className="login-wrap">
        <div className="login-card">
          {cabecalho}
          <h1 className="login-title">{T.vencidoTitulo}</h1>
          <p className="login-sub">{T.vencidoTexto}</p>
          <Link to={ROTA_RECUPERAR} className="btn-primary login-btn login-btn--link">{T.vencidoBotao}</Link>
        </div>
      </main>
    )
  }

  return (
    <main className="login-wrap">
      <div className="login-card">
        {cabecalho}
        <h1 className="login-title">{T.redefinirTitulo}</h1>
        <p className="login-sub">{T.redefinirSub}</p>

        <form onSubmit={handleSubmit} noValidate>
          {/* campo oculto: o gerenciador de senhas associa a nova senha à conta */}
          <input type="email" name="email" autoComplete="username" value={user.email || ''} readOnly hidden />
          <div className="login-field">
            <label className="modal-label" htmlFor="nova-senha">Nova senha</label>
            <PasswordField
              id="nova-senha"
              name="new-password"
              className="modal-input login-input"
              autoComplete="new-password"
              botaoNoTab
              autoFocus
              value={senha}
              onChange={(e) => aoDigitar('senha', e.target.value)}
              onBlur={() => aoSair('senha')}
              aria-invalid={erros.senha ? 'true' : undefined}
              aria-describedby={erros.senha ? 'nova-senha-erro' : 'nova-senha-dica'}
            />
            {erros.senha
              ? <div id="nova-senha-erro" className="login-campo-erro">{erros.senha}</div>
              : <div id="nova-senha-dica" className="login-campo-dica">Pelo menos 6 caracteres.</div>}
          </div>
          <div className="login-field">
            <label className="modal-label" htmlFor="repetir-senha">Repetir a nova senha</label>
            <PasswordField
              id="repetir-senha"
              name="repetir-senha"
              className="modal-input login-input"
              autoComplete="new-password"
              botaoNoTab
              value={repetir}
              onChange={(e) => aoDigitar('senhaRepetida', e.target.value)}
              onBlur={() => aoSair('senhaRepetida')}
              aria-invalid={erros.senhaRepetida ? 'true' : undefined}
              aria-describedby={erros.senhaRepetida ? 'repetir-senha-erro' : undefined}
            />
            {erros.senhaRepetida && <div id="repetir-senha-erro" className="login-campo-erro">{erros.senhaRepetida}</div>}
          </div>

          {erroEnvio && <div className="login-error" role="alert">{erroEnvio}</div>}

          <button type="submit" className="btn-primary login-btn" disabled={busy}>
            {busy ? 'Salvando…' : T.redefinirBotao}
          </button>
        </form>

        <button type="button" className="login-sair" onClick={async () => { await signOut(); navigate(ROTA_ENTRAR, { replace: true }) }}>{T.redefinirSair}</button>
      </div>
    </main>
  )
}
