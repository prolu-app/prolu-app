import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useToast } from '../contexts/ToastContext.jsx'
import { PasswordField } from '../components/PasswordField.jsx'
import Logo from '../components/Logo.jsx'
import { IconCRM, IconLayoutTemplate, IconVideo } from '../components/Icons.jsx'
import { CADASTRO_TEXTOS as T } from '../content/cadastro.js'
import { TERMOS_VERSAO } from '../content/legal.js'
import { validar, errosDe, dadosDoSignUp, camposDoPerfil } from '../utils/cadastro.js'
import { ROTA_ENTRAR } from '../utils/rotasAuth.js'
import { destinoPosPerfil } from '../utils/bonus.js'
import './Cadastro.css'

// O seletor de país (react-phone-number-input) só baixa quando o campo aparece
const FormTelefoneField = lazy(() => import('../components/FormTelefoneField.jsx'))

// /cadastro em 3 passos:
//   FORM   nome, e-mail, senha, WhatsApp e aceite → signUp (dados em options.data)
//   CHECK  "Quase lá": confirme o e-mail
//   PERFIL depois da confirmação (o App mostra este passo em qualquer URL
//          enquanto a sessão não tem cadastro): nome, escritório e o que
//          faltar de quem se cadastrou antes desta tela → completar_cadastro
const STEPS = { FORM: 'form', CHECK: 'check', PROFILE: 'profile' }
const ICONES = { pagina: IconLayoutTemplate, crm: IconCRM, treino: IconVideo }

// ── peças ──
function MarcaCadastro({ variante = 'positivo' }) {
  return (
    <div className="cad-logo">
      <Logo variante={variante} altura={64} />
    </div>
  )
}

function PainelMarca() {
  return (
    <section className="cad-painel" aria-labelledby="cad-titulo">
      <MarcaCadastro variante="negativo" />
      <h1 id="cad-titulo" className="cad-painel-titulo">{T.titulo}</h1>
      <p className="cad-painel-sub">{T.subtitulo}</p>
      <p className="cad-painel-resumo">{T.resumoCelular}</p>
      <h2 className="cad-painel-lista-titulo">{T.listaTitulo}</h2>
      <ul className="cad-beneficios">
        {T.beneficios.map((b) => {
          const Icone = ICONES[b.icone] || IconLayoutTemplate
          return (
            <li key={b.titulo} className="cad-beneficio">
              <span className="cad-beneficio-icone" aria-hidden="true"><Icone /></span>
              <span>
                <strong className="cad-beneficio-titulo">{b.titulo}</strong>
                <span className="cad-beneficio-texto">{b.texto}</span>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="cad-gratis">{T.gratis}</p>
    </section>
  )
}

// rótulo visível + campo + apoio + erro (ligados por aria-describedby)
function Campo({ id, rotulo, erro, apoio, children }) {
  return (
    <div className="cad-campo">
      <label className="cad-rotulo" htmlFor={id}>{rotulo}</label>
      {children}
      {apoio && <p className="cad-apoio" id={`${id}-apoio`}>{apoio}</p>}
      {erro && <p className="cad-erro-campo" id={`${id}-erro`}>{erro}</p>}
    </div>
  )
}
const ariaCampo = (id, erro, apoio) => ({
  'aria-invalid': erro ? true : undefined,
  'aria-describedby': [apoio && `${id}-apoio`, erro && `${id}-erro`].filter(Boolean).join(' ') || undefined,
})

function CampoWhatsapp({ id, valor, erro, apoio, onChange, onBlur }) {
  return (
    <Campo id={id} rotulo="WhatsApp" erro={erro} apoio={apoio}>
      <Suspense fallback={<input id={id} className="cad-input" type="tel" disabled aria-busy="true" />}>
        <FormTelefoneField
          id={id}
          prefixo="cad-tel"
          valor={valor}
          onChange={onChange}
          onBlur={onBlur}
          invalido={!!erro}
          describedBy={ariaCampo(id, erro, apoio)['aria-describedby']}
          obrigatorio
        />
      </Suspense>
    </Campo>
  )
}

function CampoTermos({ id, marcado, erro, onChange }) {
  return (
    <div className="cad-campo">
      <div className="cad-termos">
        <input
          id={id}
          type="checkbox"
          className="cad-check"
          checked={marcado}
          onChange={(e) => onChange(e.target.checked)}
          {...ariaCampo(id, erro)}
        />
        <label htmlFor={id}>
          Li e concordo com os{' '}
          <a href="/termos" target="_blank" rel="noopener">Termos de Uso</a>
          {' '}e a{' '}
          <a href="/privacidade" target="_blank" rel="noopener">Política de Privacidade</a>
        </label>
      </div>
      {erro && <p className="cad-erro-campo" id={`${id}-erro`}>{erro}</p>}
    </div>
  )
}

// Estado de um formulário com validação ao sair do campo; o erro some (ou
// se atualiza) assim que o valor muda.
function useFormulario(inicial, opcoes = {}) {
  const [valores, setValores] = useState(inicial)
  const [erros, setErros] = useState({})
  const opcoesRef = useRef(opcoes)
  opcoesRef.current = opcoes

  function revalidar(campo, valor) {
    const msg = validar[campo](valor, opcoesRef.current[campo])
    setErros((e) => {
      if (!msg && !e[campo]) return e
      const n = { ...e }
      if (msg) n[campo] = msg
      else delete n[campo]
      return n
    })
  }
  return {
    valores,
    erros,
    mudar(campo, valor) {
      setValores((v) => ({ ...v, [campo]: valor }))
      if (erros[campo]) revalidar(campo, valor)
    },
    sair(campo) { revalidar(campo, valores[campo]) },
    // todos de uma vez (no envio); devolve true se está tudo certo
    conferir(campos, prefixoId) {
      const e = errosDe(valores, campos, opcoesRef.current)
      setErros(e)
      const primeiro = campos.find((c) => e[c])
      if (primeiro) document.getElementById(`${prefixoId}-${primeiro}`)?.focus()
      return !primeiro
    },
  }
}

// ── tela ──
export default function Onboarding({ initialUser }) {
  const perfil = !!initialUser?.needsOnboarding
  const [step, setStep] = useState(perfil ? STEPS.PROFILE : STEPS.FORM)
  const [emailEnviado, setEmailEnviado] = useState('')

  if (step === STEPS.PROFILE) return <PassoPerfil initialUser={initialUser} />
  if (step === STEPS.CHECK) return <PassoConfirmar email={emailEnviado} />
  return <PassoForm onEnviado={(email) => { setEmailEnviado(email); setStep(STEPS.CHECK) }} />
}

function PassoForm({ onEnviado }) {
  const { signUp } = useAuth()
  const location = useLocation()
  const f = useFormulario({ nome: '', email: '', senha: '', whatsapp: '', termos: false })
  const [erroGeral, setErroGeral] = useState('')
  const [busy, setBusy] = useState(false)
  const { valores: v, erros: e } = f

  async function enviar(ev) {
    ev.preventDefault()
    setErroGeral('')
    if (!f.conferir(['nome', 'email', 'senha', 'whatsapp', 'termos'], 'cad')) return
    setBusy(true)
    const email = v.email.trim()
    const dados = dadosDoSignUp({
      nome: v.nome, whatsapp: v.whatsapp, search: location.search,
      referrer: typeof document !== 'undefined' ? document.referrer : '',
    })
    const { error, session } = await signUp(email, v.senha, dados)
    setBusy(false)
    if (error) {
      setErroGeral(error.message?.includes('already') ? 'Esse e-mail já tem conta. Tente entrar.' : 'Não foi possível criar a conta.')
      return
    }
    // Com sessão (confirmação por e-mail desligada no projeto), o App já
    // mostra o passo de perfil. Sem sessão, falta confirmar o e-mail.
    if (!session) onEnviado(email)
  }

  return (
    <main className="cad cad--duas">
      <PainelMarca />
      <div className="cad-cartao">
        <h2 className="cad-cartao-titulo">{T.formTitulo}</h2>
        <form onSubmit={enviar} noValidate>
          <Campo id="cad-nome" rotulo="Seu nome" erro={e.nome}>
            <input
              id="cad-nome" className="cad-input" type="text" name="name" autoComplete="name"
              value={v.nome} onChange={(x) => f.mudar('nome', x.target.value)} onBlur={() => f.sair('nome')}
              {...ariaCampo('cad-nome', e.nome)}
            />
          </Campo>
          <Campo id="cad-email" rotulo="E-mail" erro={e.email}>
            <input
              id="cad-email" className="cad-input" type="email" name="email" autoComplete="email" inputMode="email"
              value={v.email} onChange={(x) => f.mudar('email', x.target.value)} onBlur={() => f.sair('email')}
              {...ariaCampo('cad-email', e.email)}
            />
          </Campo>
          <Campo id="cad-senha" rotulo="Senha" erro={e.senha} apoio="Mínimo de 6 caracteres.">
            <PasswordField
              id="cad-senha" name="new-password" className="cad-input" autoComplete="new-password" botaoNoTab
              value={v.senha} onChange={(x) => f.mudar('senha', x.target.value)} onBlur={() => f.sair('senha')}
              {...ariaCampo('cad-senha', e.senha, true)}
            />
          </Campo>
          <CampoWhatsapp
            id="cad-whatsapp" valor={v.whatsapp} erro={e.whatsapp} apoio={T.whatsappApoio}
            onChange={(x) => f.mudar('whatsapp', x)} onBlur={() => f.sair('whatsapp')}
          />
          <CampoTermos id="cad-termos" marcado={v.termos} erro={e.termos} onChange={(x) => f.mudar('termos', x)} />

          {erroGeral && <div className="cad-erro" role="alert">{erroGeral}</div>}

          <button type="submit" className="btn-primary cad-btn" disabled={busy}>
            {busy ? 'Criando…' : T.botao}
          </button>
        </form>
        <p className="cad-rodape">
          {T.rodapePergunta} <Link to={ROTA_ENTRAR}>{T.rodapeLink}</Link>
        </p>
      </div>
    </main>
  )
}

function PassoConfirmar({ email }) {
  const { resendConfirmation } = useAuth()
  const toast = useToast()
  const [resending, setResending] = useState(false)

  async function handleResend() {
    setResending(true)
    const { error } = await resendConfirmation(email)
    setResending(false)
    toast(error ? 'Não foi possível reenviar o e-mail.' : 'E-mail reenviado.')
  }

  return (
    <main className="cad">
      <div className="cad-cartao cad-cartao--so">
        <MarcaCadastro />
        <h1 className="cad-cartao-titulo cad-cartao-titulo--grande">Quase lá.</h1>
        <p className="cad-texto">Enviamos um e-mail de confirmação para <strong>{email}</strong>. Clique no link do e-mail para ativar a sua conta.</p>
        <p className="cad-info">Se não encontrar, olhe também a caixa de spam.</p>
        <button type="button" className="btn-cancel cad-btn" onClick={handleResend} disabled={resending}>
          {resending ? 'Reenviando…' : 'Reenviar e-mail'}
        </button>
        <p className="cad-rodape"><Link to={ROTA_ENTRAR}>Já confirmei, entrar</Link></p>
      </div>
    </main>
  )
}

function PassoPerfil({ initialUser }) {
  const { findConvitePendente, completeOnboarding, salvarDadosCadastro, signOut } = useAuth()
  const navigate = useNavigate()
  const metadata = initialUser?.metadata || {}
  // undefined = buscando; null = sem convite
  const [convite, setConvite] = useState(undefined)
  // o que pedir é decidido uma vez (salvar os metadados no envio não pode
  // fazer campos sumirem no meio)
  const [campos, setCampos] = useState(null)
  const f = useFormulario(
    { nome: typeof metadata.nome === 'string' ? metadata.nome : '', escritorio: '', whatsapp: '', termos: false },
    { whatsapp: { obrigatorio: true } },
  )
  const [erroGeral, setErroGeral] = useState('')
  const [busy, setBusy] = useState(false)
  const { valores: v, erros: e } = f

  // busca convite pendente para saber se a pessoa entra num escritório
  // existente em vez de criar um novo
  useEffect(() => {
    let vivo = true
    const email = initialUser?.email
    const busca = email ? findConvitePendente(email) : Promise.resolve(null)
    busca.then((c) => {
      if (!vivo) return
      setConvite(c || null)
      setCampos(camposDoPerfil({ metadata, comConvite: !!c }))
    }).catch(() => {
      if (!vivo) return
      setConvite(null)
      setCampos(camposDoPerfil({ metadata, comConvite: false }))
    })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function concluir(ev) {
    ev.preventDefault()
    setErroGeral('')
    const lista = ['nome', campos.escritorio && 'escritorio', campos.whatsapp && 'whatsapp', campos.termos && 'termos'].filter(Boolean)
    if (!f.conferir(lista, 'perfil')) return
    setBusy(true)

    // cadastro feito antes do /cadastro novo: grava o que faltava nos
    // metadados (completar_cadastro lê o aceite de lá) antes da RPC
    const novos = {}
    if (campos.whatsapp) novos.whatsapp = v.whatsapp
    if (campos.termos) { novos.aceitou_termos = true; novos.termos_versao = TERMOS_VERSAO }
    if (Object.keys(novos).length) {
      const { error } = await salvarDadosCadastro(novos)
      if (error) {
        setBusy(false)
        setErroGeral('Não foi possível concluir o cadastro: ' + (error.message || 'tente de novo.'))
        return
      }
    }

    const { error } = await completeOnboarding({
      nome: v.nome.trim(),
      empresaNome: convite ? '' : v.escritorio.trim(),
      whatsapp: campos.whatsapp ? v.whatsapp : undefined,
      // aceite dado agora: o servidor grava a data de hoje (migration_073)
      aceiteNoPerfil: !!campos.termos,
      // escritório novo (sem convite, cadastro não existia) vai para as
      // boas-vindas com os 3 bônus (migration_077); convite segue para o início
      antesDeEntrar: (resultado) => {
        const destino = destinoPosPerfil(resultado)
        if (destino) navigate(destino, { replace: true })
      },
    })
    setBusy(false)
    if (error) setErroGeral('Não foi possível concluir o cadastro: ' + error)
  }

  return (
    <main className="cad">
      <div className="cad-cartao cad-cartao--so">
        <MarcaCadastro />
        <h1 className="cad-cartao-titulo cad-cartao-titulo--grande">Só mais um passo.</h1>

        {convite === undefined ? (
          <p className="cad-texto" role="status">Carregando…</p>
        ) : (
          <>
            <p className="cad-texto">
              {convite
                ? `Você foi convidado para ${convite.empresas?.nome || 'um escritório'}. Confirme seu nome para entrar.`
                : 'Conte um pouco sobre você e seu escritório.'}
            </p>
            <form onSubmit={concluir} noValidate>
              <Campo id="perfil-nome" rotulo="Seu nome" erro={e.nome}>
                <input
                  id="perfil-nome" className="cad-input" type="text" name="name" autoComplete="name"
                  value={v.nome} onChange={(x) => f.mudar('nome', x.target.value)} onBlur={() => f.sair('nome')}
                  autoFocus {...ariaCampo('perfil-nome', e.nome)}
                />
              </Campo>
              {campos.escritorio && (
                <Campo id="perfil-escritorio" rotulo="Nome do escritório" erro={e.escritorio}>
                  <input
                    id="perfil-escritorio" className="cad-input" type="text" name="organization" autoComplete="organization"
                    value={v.escritorio} onChange={(x) => f.mudar('escritorio', x.target.value)} onBlur={() => f.sair('escritorio')}
                    {...ariaCampo('perfil-escritorio', e.escritorio)}
                  />
                </Campo>
              )}
              {campos.whatsapp && (
                <CampoWhatsapp
                  id="perfil-whatsapp" valor={v.whatsapp} erro={e.whatsapp} apoio={T.whatsappApoio}
                  onChange={(x) => f.mudar('whatsapp', x)} onBlur={() => f.sair('whatsapp')}
                />
              )}
              {campos.termos && (
                <CampoTermos id="perfil-termos" marcado={v.termos} erro={e.termos} onChange={(x) => f.mudar('termos', x)} />
              )}

              {erroGeral && <div className="cad-erro" role="alert">{erroGeral}</div>}

              <button type="submit" className="btn-primary cad-btn" disabled={busy}>
                {busy ? 'Concluindo…' : 'Concluir cadastro'}
              </button>
            </form>
          </>
        )}

        <p className="cad-rodape">
          <button type="button" className="cad-link" onClick={() => signOut()}>Usar outra conta</button>
        </p>
      </div>
    </main>
  )
}
