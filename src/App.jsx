import { Suspense, lazy, useEffect, useState } from 'react'
import { ehDominioCurto } from './utils/slug.js'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { decidirRotaAuth, ehRotaLegal, hashTemTokenAuth, lerRetornoAuth, urlSemErro } from './utils/rotasAuth.js'
import { URL_INICIAL } from './services/supabaseClient.js'
import { useAuth } from './contexts/AuthContext.jsx'
import { useToast } from './contexts/ToastContext.jsx'
import FormularioPublico from './screens/FormularioPublico.jsx'
import MinhaPaginaPublica from './screens/MinhaPaginaPublica.jsx'
import BloqueioPlano from './components/BloqueioPlano.jsx'
import BloqueioAtivacao from './components/BloqueioAtivacao.jsx'
import Logo from './components/Logo.jsx'
import { useConta } from './contexts/ContaContext.jsx'

// Divisão de código (B0): as telas do app só baixam quando abertas, cada uma
// no seu pedaço (JS + CSS). As páginas públicas (Minha Página e formulário)
// ficam no pacote inicial — quem abre prolu.link/<slug> não baixa o app.
const AppLayout = lazy(() => import('./components/AppLayout.jsx'))
const Login = lazy(() => import('./screens/Login.jsx'))
const Onboarding = lazy(() => import('./screens/Onboarding.jsx'))
const AceitarConvite = lazy(() => import('./screens/AceitarConvite.jsx'))
const Legal = lazy(() => import('./screens/Legal.jsx'))
const RecuperarSenha = lazy(() => import('./screens/RecuperarSenha.jsx'))
const RedefinirSenha = lazy(() => import('./screens/RedefinirSenha.jsx'))
const Inicio = lazy(() => import('./screens/Inicio.jsx'))
const BoasVindas = lazy(() => import('./screens/BoasVindas.jsx'))
const BaseConhecimento = lazy(() => import('./screens/BaseConhecimento.jsx'))
const CRM = lazy(() => import('./screens/CRM.jsx'))
const Precificacao = lazy(() => import('./screens/Precificacao.jsx'))
const PrecificacaoDetalhe = lazy(() => import('./screens/PrecificacaoDetalhe.jsx'))
const ModelosEtapas = lazy(() => import('./screens/ModelosEtapas.jsx'))
const PrecificacaoEtiquetas = lazy(() => import('./screens/PrecificacaoEtiquetas.jsx'))
const ValorHora = lazy(() => import('./screens/ValorHora.jsx'))
const Clientes = lazy(() => import('./screens/Clientes.jsx'))
const Formularios = lazy(() => import('./screens/Formularios.jsx'))
const FormularioEditor = lazy(() => import('./screens/FormularioEditor.jsx'))
const MinhaPagina = lazy(() => import('./screens/MinhaPagina.jsx'))
const Dashboard = lazy(() => import('./screens/Dashboard.jsx'))
// Plano Prático: desativado (backup em src/desativado/plano-pratico/); /plano-pratico redireciona
const Prolu30 = lazy(() => import('./screens/Prolu30.jsx'))
const ClienteIdeal = lazy(() => import('./screens/ClienteIdeal.jsx'))
const Indicadores = lazy(() => import('./screens/Indicadores.jsx'))
const AgentePrl = lazy(() => import('./screens/AgentePrl.jsx'))
const Configuracoes = lazy(() => import('./screens/Configuracoes.jsx'))
const Avisos = lazy(() => import('./screens/Avisos.jsx'))
const AdminInicio = lazy(() => import('./screens/admin/AdminInicio.jsx'))
const AdminEscritorios = lazy(() => import('./screens/admin/AdminEscritorios.jsx'))
const AdminModelosPrecificacao = lazy(() => import('./screens/admin/AdminModelosPrecificacao.jsx'))
const AdminModelosFormulario = lazy(() => import('./screens/admin/AdminModelosFormulario.jsx'))
const AdminProlu30Tarefas = lazy(() => import('./screens/admin/AdminProlu30Tarefas.jsx'))
const AdminProlu30Vitrine = lazy(() => import('./screens/admin/AdminProlu30Vitrine.jsx'))
const AdminCursos = lazy(() => import('./screens/admin/AdminCursos.jsx'))
const Planos = lazy(() => import('./screens/Planos.jsx'))
const Projetos = lazy(() => import('./screens/Projetos.jsx'))
const ProjetoDetalhe = lazy(() => import('./screens/ProjetoDetalhe.jsx'))
const ProjetoItem = lazy(() => import('./screens/ProjetoItem.jsx'))
const ProjetosTarefas = lazy(() => import('./screens/ProjetosTarefas.jsx'))
const ProjetosCronograma = lazy(() => import('./screens/ProjetosCronograma.jsx'))
const ContaSuspensa = lazy(() => import('./screens/ContaSuspensa.jsx'))

// enquanto o pedaço de uma tela baixa (fora do AppLayout)
function Carregando() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
      <Logo variante="positivo" altura={72} style={{ position: 'relative', zIndex: 1 }} />
    </div>
  )
}

// Bloqueia o acesso direto a uma rota por URL quando o usuário não tem
// permissão (acesso.<tela> === false): redireciona para / com um toast
// discreto em vez de renderizar a tela.
function RotaProtegida({ children, temAcesso }) {
  const toast = useToast()

  useEffect(() => {
    if (!temAcesso) toast('Você não tem acesso a essa área.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [temAcesso])

  if (!temAcesso) {
    return <Navigate to="/" replace />
  }
  return children
}

export default function App() {
  const { user, loading, recuperacao, isProluAdmin, impersonatedEmpresaId, viewAsUser, acesso } = useAuth()
  const { carregando: carregandoConta, contaAtiva } = useConta()
  const location = useLocation()
  const navigate = useNavigate()

  // Link do e-mail (confirmação de cadastro, convite, recuperação de senha):
  // o Supabase lê o token do hash ao iniciar. Enquanto isso, sem sessão não é
  // motivo para mandar a pessoa a /entrar. Prazo curto: token vencido ou
  // inválido não prende a tela. URL_INICIAL: o endereço antes de o Supabase
  // limpar o hash.
  const [tokenPendente, setTokenPendente] = useState(() => hashTemTokenAuth(URL_INICIAL.hash))
  useEffect(() => {
    if (!tokenPendente) return
    const t = setTimeout(() => setTokenPendente(false), 4000)
    return () => clearTimeout(t)
  }, [tokenPendente])

  // Link do e-mail vencido ou já usado (error=access_denied,
  // error_code=otp_expired…): vale uma vez, na abertura. O /aceitar-convite
  // segue com a lógica própria.
  const [erroLink, setErroLink] = useState(() =>
    !!lerRetornoAuth(URL_INICIAL.hash, URL_INICIAL.search).erro && URL_INICIAL.pathname !== '/aceitar-convite')
  const [linkVencido] = useState(erroLink)

  // Sessão e URL → o que mostrar (utils/rotasAuth.js, testado em
  // scripts/testar_rotas_auth.mjs):
  //   carregando ou token do e-mail sendo lido → espera
  //   logado sem registro em `usuarios` → passo de perfil em qualquer URL
  //   sem sessão → /entrar e /cadastro; qualquer outra URL → /entrar?volta=
  //   logado em /entrar ou /cadastro → ?volta= válido, senão /
  //   recuperação de senha pendente → só /redefinir-senha, nunca o app
  //   link vencido → /entrar com aviso
  // Calculada antes dos desvios abaixo (os hooks não podem vir depois deles);
  // só vale fora deles (usaDecisao).
  const usaDecisao = !ehDominioCurto() && location.pathname !== '/aceitar-convite'
    && !ehRotaLegal(location.pathname) && !location.pathname.startsWith('/e/')
  const rota = decidirRotaAuth({
    pathname: location.pathname,
    search: location.search,
    carregando: loading || carregandoConta,
    usuario: user ? { needsOnboarding: !!user.needsOnboarding } : null,
    tokenPendente,
    recuperacao,
    erroLink,
  })

  // Lido o erro do link: tira as marcas do endereço (sem tocar em tokens) e
  // passa o aviso ao /entrar pelo state da navegação. O redirecionamento
  // (Navigate abaixo) já sai sem o erro; aqui só quando a tela não muda.
  const tipoRota = rota.tipo
  useEffect(() => {
    if (!usaDecisao || !erroLink || tipoRota === 'esperar') return
    setErroLink(false)
    if (tipoRota === 'redirecionar') return
    const limpa = urlSemErro(window.location)
    const atual = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (limpa !== atual || tipoRota === 'entrar') {
      navigate(limpa, { replace: true, state: tipoRota === 'entrar' ? { aviso: rota.aviso } : null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usaDecisao, erroLink, tipoRota])

  // Fora do AppLayout e independente do estado de autenticação: o link do
  // e-mail de convite autentica a pessoa via Supabase Auth, mas ela ainda
  // não tem registro em `usuarios` — sem esse desvio, o fluxo abaixo
  // (needsOnboarding) tentaria te mandar pro cadastro normal em vez da
  // tela de aceite do convite.
  // Domínio curto (prolu.link): só as páginas públicas, sem login nem telas do
  // app — então /:slug não colide com /crm, /configuracoes etc. (que só existem
  // em app.prolu.com.br). /e/… continua valendo aqui também.
  if (ehDominioCurto()) {
    return (
      <Routes>
        <Route path="/e/:slugEscritorio" element={<MinhaPaginaPublica />} />
        <Route path="/e/:slugEscritorio/:slugFormulario" element={<FormularioPublico />} />
        <Route path="/:slugEscritorio" element={<MinhaPaginaPublica />} />
        <Route path="/:slugEscritorio/:slugFormulario" element={<FormularioPublico />} />
        <Route path="*" element={<FormularioPublico />} />
      </Routes>
    )
  }

  if (location.pathname === '/aceitar-convite') return <Suspense fallback={<Carregando />}><AceitarConvite /></Suspense>
  // Termos e Privacidade: públicas com ou sem sessão (abrem em aba nova a
  // partir do cadastro, inclusive do passo de perfil)
  if (ehRotaLegal(location.pathname)) return <Suspense fallback={<Carregando />}><Legal /></Suspense>
  // Páginas públicas, sem login e fora do AppLayout:
  //   /e/:slugEscritorio                 → Minha Página (migration_041)
  //   /e/:slugEscritorio/:slugFormulario → formulário (Edge Function formulario-publico)
  // Qualquer outro endereço em /e/ cai no formulário, que mostra "indisponível".
  if (location.pathname.startsWith('/e/')) {
    return (
      <Routes>
        <Route path="/e/:slugEscritorio" element={<MinhaPaginaPublica />} />
        <Route path="/e/:slugEscritorio/:slugFormulario" element={<FormularioPublico />} />
        <Route path="*" element={<FormularioPublico />} />
      </Routes>
    )
  }

  if (rota.tipo === 'esperar') return <Carregando />
  if (rota.tipo === 'redirecionar') return <Navigate to={rota.para} replace state={rota.aviso ? { aviso: rota.aviso } : null} />
  // nova senha: link de recuperação (em qualquer URL) ou /redefinir-senha
  if (rota.tipo === 'redefinir') return <Suspense fallback={<Carregando />}><RedefinirSenha linkVencido={linkVencido} /></Suspense>
  if (rota.tipo === 'recuperar') return <Suspense fallback={<Carregando />}><RecuperarSenha /></Suspense>
  // key: o passo de perfil monta do zero (não herda o estado do formulário)
  if (rota.tipo === 'perfil') return <Suspense fallback={<Carregando />}><Onboarding key="perfil" initialUser={user} /></Suspense>
  if (rota.tipo === 'entrar') return <Suspense fallback={<Carregando />}><Login /></Suspense>
  if (rota.tipo === 'cadastro') return <Suspense fallback={<Carregando />}><Onboarding key="cadastro" /></Suspense>

  // Conta suspensa/encerrando: tela cheia, nenhuma rota do app. O prolu_admin
  // nunca cai aqui (nem dentro de um escritório suspenso).
  if (!contaAtiva && !isProluAdmin) return <Suspense fallback={<Carregando />}><ContaSuspensa /></Suspense>

  const isAdminMode = isProluAdmin && !impersonatedEmpresaId && !viewAsUser

  // a tela em si suspende dentro do AppLayout (Suspense em volta do Outlet):
  // o menu não pisca ao navegar; este fallback só cobre o primeiro carregamento
  return (
    <Suspense fallback={<Carregando />}>
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={isAdminMode ? <Navigate to="/admin" replace /> : <Inicio />} />
        {/* Bônus do cadastro (migration_077): papel (RotaProtegida), depois plano
            (BloqueioPlano, quando a rota tem), depois ativação (BloqueioAtivacao) */}
        <Route path="/boas-vindas" element={<BoasVindas />} />
        <Route path="/base-conhecimento" element={<RotaProtegida temAcesso={acesso.baseConhecimento}><BloqueioAtivacao bonus="treinamentos"><BaseConhecimento /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/crm" element={<RotaProtegida temAcesso={acesso.crm}><BloqueioAtivacao bonus="crm_precificacao"><CRM /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/precificacao" element={<RotaProtegida temAcesso={acesso.precificacao}><BloqueioAtivacao bonus="crm_precificacao"><Precificacao /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/precificacao/modelos" element={<RotaProtegida temAcesso={acesso.precificacao}><BloqueioAtivacao bonus="crm_precificacao"><ModelosEtapas /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/precificacao/etiquetas" element={<RotaProtegida temAcesso={acesso.precificacao}><BloqueioAtivacao bonus="crm_precificacao"><PrecificacaoEtiquetas /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/precificacao/valor-hora" element={<RotaProtegida temAcesso={acesso.precificacao}><BloqueioAtivacao bonus="crm_precificacao"><ValorHora /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/precificacao/valor-hora/:id" element={<RotaProtegida temAcesso={acesso.precificacao}><BloqueioAtivacao bonus="crm_precificacao"><ValorHora /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/precificacao/:id" element={<RotaProtegida temAcesso={acesso.precificacao}><BloqueioAtivacao bonus="crm_precificacao"><PrecificacaoDetalhe /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/clientes" element={<RotaProtegida temAcesso={acesso.contatos}><Clientes /></RotaProtegida>} />
        <Route path="/formularios" element={<RotaProtegida temAcesso={acesso.formularios}><BloqueioAtivacao bonus="pagina_formulario"><Formularios /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/formularios/:id" element={<RotaProtegida temAcesso={acesso.formularios}><BloqueioAtivacao bonus="pagina_formulario"><FormularioEditor /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/minha-pagina" element={<RotaProtegida temAcesso={acesso.minhaPagina}><BloqueioAtivacao bonus="pagina_formulario"><MinhaPagina /></BloqueioAtivacao></RotaProtegida>} />
        <Route path="/dashboard" element={<RotaProtegida temAcesso={acesso.dashboard}><BloqueioPlano recurso="painel_comercial"><Dashboard /></BloqueioPlano></RotaProtegida>} />
        {/* Prolu 30: ativação por escritório (não é plano, sem BloqueioPlano); sem ativação, a tela mostra a apresentação */}
        <Route path="/prolu-30" element={<RotaProtegida temAcesso={acesso.prolu30}><Prolu30 /></RotaProtegida>} />
        {/* Plano Prático desativado (migration_075): o endereço antigo leva ao Prolu 30 */}
        <Route path="/plano-pratico" element={<Navigate to="/prolu-30" replace />} />
        <Route path="/cliente-ideal" element={<RotaProtegida temAcesso={acesso.clienteIdeal}><BloqueioPlano recurso="ferramentas_mentoria"><ClienteIdeal /></BloqueioPlano></RotaProtegida>} />
        <Route path="/indicadores" element={<RotaProtegida temAcesso={acesso.indicadores}><BloqueioPlano recurso="indicadores"><Indicadores /></BloqueioPlano></RotaProtegida>} />
        <Route path="/agente-prolu" element={<RotaProtegida temAcesso={acesso.agenteProlu}><BloqueioPlano recurso="ferramentas_mentoria"><AgentePrl /></BloqueioPlano></RotaProtegida>} />
        {/* Gestão de Projetos (plano Business; abaixo dele, a vitrine do BloqueioPlano) */}
        <Route path="/projetos/cronograma" element={<RotaProtegida temAcesso={acesso.projetosCronograma}><BloqueioPlano recurso="gestao_projetos"><ProjetosCronograma /></BloqueioPlano></RotaProtegida>} />
        <Route path="/projetos/tarefas" element={<RotaProtegida temAcesso={acesso.projetosTarefas}><BloqueioPlano recurso="gestao_projetos"><ProjetosTarefas /></BloqueioPlano></RotaProtegida>} />
        <Route path="/projetos" element={<RotaProtegida temAcesso={acesso.projetos}><BloqueioPlano recurso="gestao_projetos"><Projetos /></BloqueioPlano></RotaProtegida>} />
        <Route path="/projetos/:id" element={<RotaProtegida temAcesso={acesso.projetos}><BloqueioPlano recurso="gestao_projetos"><ProjetoDetalhe /></BloqueioPlano></RotaProtegida>} />
        <Route path="/projetos/:id/itens/:itemId" element={<RotaProtegida temAcesso={acesso.projetos}><BloqueioPlano recurso="gestao_projetos"><ProjetoItem /></BloqueioPlano></RotaProtegida>} />
        {/* /equipe foi substituída pela aba "Equipe" de /configuracoes */}
        <Route path="/equipe" element={<Navigate to="/configuracoes" replace />} />
        <Route path="/configuracoes" element={<RotaProtegida temAcesso={acesso.configuracoes}><Configuracoes /></RotaProtegida>} />
        <Route path="/planos" element={<Planos />} />
        <Route path="/avisos" element={<Avisos />} />
        <Route path="/admin" element={<AdminInicio />} />
        <Route path="/admin/escritorios" element={<AdminEscritorios />} />
        <Route path="/admin/modelos-precificacao" element={<AdminModelosPrecificacao />} />
        <Route path="/admin/modelos-formulario" element={<AdminModelosFormulario />} />
        <Route path="/admin/prolu30-tarefas" element={<AdminProlu30Tarefas />} />
        <Route path="/admin/prolu30-vitrine" element={<AdminProlu30Vitrine />} />
        {/* "Plano Prático padrão" desativado: o endereço antigo leva às Tarefas do Prolu 30 */}
        <Route path="/admin/plano-pratico-padrao" element={<Navigate to="/admin/prolu30-tarefas" replace />} />
        <Route path="/admin/cursos" element={<AdminCursos />} />
      </Route>
    </Routes>
    </Suspense>
  )
}
