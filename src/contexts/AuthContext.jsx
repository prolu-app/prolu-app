import { createContext, useContext, useEffect, useState } from 'react'
import { supabase, supabaseReady, URL_INICIAL } from '../services/supabaseClient.js'
import { ehLinkRecuperacao, ROTA_REDEFINIR } from '../utils/rotasAuth.js'
import { argsCompletarCadastro, resultadoCompletarCadastro } from '../utils/cadastro.js'

// Recuperação de senha pendente: o link do e-mail (type=recovery) abriu uma
// sessão, mas a nova senha ainda não foi definida. Enquanto valer, o App só
// mostra /redefinir-senha (nunca o app). Fica no localStorage, como a própria
// sessão: recarregar ou abrir outra aba não pula a troca de senha. Sai ao
// trocar a senha, ao sair da conta ou quando não há mais sessão.
const CHAVE_RECUPERACAO = 'prolu:recuperacao-senha'
function lerMarcaRecuperacao() {
  try { return window.localStorage.getItem(CHAVE_RECUPERACAO) === '1' } catch { return false }
}
function gravarMarcaRecuperacao(ativa) {
  try {
    if (ativa) window.localStorage.setItem(CHAVE_RECUPERACAO, '1')
    else window.localStorage.removeItem(CHAVE_RECUPERACAO)
  } catch { /* navegador sem localStorage: vale só o estado em memória */ }
}

const AuthContext = createContext(null)

// Regra de permissão para atribuir papéis a convites/usuários: Master e
// Prolu admin podem atribuir qualquer papel; Gestor pode atribuir Gestor ou
// Colaborador, mas nunca Master. Usada tanto ao criar o convite quanto —
// no backend (policy de `convites`) — ao validar o insert.
export function roleValido(roleCriador, roleConvite) {
  if (roleCriador === 'master' || roleCriador === 'prolu_admin') return true
  if (roleCriador === 'gestor') return roleConvite !== 'master'
  return false
}

/**
 * Usuário de demonstração usado enquanto o Supabase não está configurado
 * (ex: rodando local sem .env). Em produção com as chaves certas, nunca entra aqui.
 */
const DEMO_USER = {
  id: 'demo-andre',
  email: 'andresouzavr@gmail.com',
  nome: 'André Souza',
  empresa: 'Estúdio Exemplo',
  role: 'prolu_admin',
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [impersonatedEmpresaId, setImpersonatedEmpresaId] = useState(null)
  const [impersonatedEmpresaNome, setImpersonatedEmpresaNome] = useState(null)
  const [viewAsUser, setViewAsUser] = useState(false)
  const [recuperacao, setRecuperacao] = useState(() => {
    if (!supabaseReady) return false
    if (ehLinkRecuperacao(URL_INICIAL.hash, URL_INICIAL.search)) { gravarMarcaRecuperacao(true); return true }
    return lerMarcaRecuperacao()
  })
  function marcarRecuperacao(ativa) {
    gravarMarcaRecuperacao(ativa)
    setRecuperacao(ativa)
  }

  useEffect(() => {
    if (!supabaseReady) {
      setUser(DEMO_USER)
      setLoading(false)
      return
    }

    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) hydrateUser(data.session.user)
      else { marcarRecuperacao(false); setLoading(false) }
    })

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // link de recuperação: pede a nova senha antes de abrir o app
      if (event === 'PASSWORD_RECOVERY') marcarRecuperacao(true)
      if (session?.user) hydrateUser(session.user)
      else { marcarRecuperacao(false); setUser(null); setLoading(false) }
    })

    return () => sub?.subscription?.unsubscribe?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Carrega dados do perfil (tabela usuarios) sobre o auth user do Supabase.
  // Se o usuário autenticado ainda não tem registro em `usuarios`
  // (acabou de confirmar o cadastro), devolve needsOnboarding = true.
  async function hydrateUser(authUser) {
    try {
      const { data } = await supabase
        .from('usuarios')
        .select('id, nome, role, empresa_id, empresas(nome)')
        .eq('auth_id', authUser.id)
        .maybeSingle()

      if (!data) {
        setUser({
          id: null,
          email: authUser.email,
          nome: '',
          empresa: '',
          empresaId: null,
          role: null,
          needsOnboarding: true,
          // nome, whatsapp e aceite do /cadastro (passo de perfil)
          metadata: authUser.user_metadata || {},
        })
        return
      }

      setUser({
        id: data.id,
        email: authUser.email,
        nome: data.nome || authUser.email,
        empresa: data.empresas?.nome || '',
        empresaId: data.empresa_id || null,
        role: data.role || 'comum',
      })
    } catch {
      setUser({
        id: null,
        email: authUser.email,
        nome: '',
        empresa: '',
        empresaId: null,
        role: null,
        needsOnboarding: true,
        metadata: authUser.user_metadata || {},
      })
    } finally {
      setLoading(false)
    }
  }

  async function signIn(email, password) {
    if (!supabaseReady) { setUser(DEMO_USER); return { error: null } }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error }
  }

  // Simples e isolado de propósito: só cria a conta no Supabase Auth. Não faz
  // nenhuma checagem de sessão nem toca em `empresas`/`usuarios` — isso é
  // responsabilidade exclusiva de completeOnboarding, chamada depois que a
  // sessão já está confirmada. `dados` vai em options.data (nome, whatsapp,
  // aceite dos termos, origem: utils/cadastro.js dadosDoSignUp). Sem
  // emailRedirectTo: a confirmação volta na Site URL, como sempre.
  async function signUp(email, password, dados) {
    if (!supabaseReady) { setUser(DEMO_USER); return { error: null, session: true } }
    const { data, error } = await supabase.auth.signUp(
      dados ? { email, password, options: { data: dados } } : { email, password },
    )
    if (error) console.error('[signUp] Erro ao criar conta:', error)
    return { error, user: data?.user, session: data?.session }
  }

  // Grava dados do cadastro nos metadados da conta (passo de perfil de quem
  // se cadastrou antes do /cadastro novo: whatsapp e aceite dos termos), para
  // completar_cadastro ler. Não mexe em mais nada.
  async function salvarDadosCadastro(dados) {
    if (!supabaseReady) return { error: null }
    const { error } = await supabase.auth.updateUser({ data: dados })
    return { error }
  }

  // Reenvia o e-mail de confirmação de cadastro (usuário pediu novo link).
  // "Esqueci a senha". A resposta não diz se a conta existe; a tela mostra
  // sempre a mesma frase. O e-mail não vai para o console.
  async function enviarLinkRecuperacao(email) {
    if (!supabaseReady) return { error: null }
    const { error } = await supabase.auth.resetPasswordForEmail(String(email || '').trim(), {
      redirectTo: `${window.location.origin}${ROTA_REDEFINIR}`,
    })
    return { error }
  }

  // /redefinir-senha: grava a nova senha da sessão de recuperação e encerra
  // o estado de recuperação (o App passa a abrir normalmente)
  async function definirNovaSenha(password) {
    if (!supabaseReady) return { error: null }
    const { error } = await supabase.auth.updateUser({ password })
    if (!error) marcarRecuperacao(false)
    return { error }
  }

  async function resendConfirmation(email) {
    if (!supabaseReady) return { error: null }
    const { error } = await supabase.auth.resend({ type: 'signup', email })
    return { error }
  }

  // Completa o cadastro depois do signUp pela RPC completar_cadastro
  // (migration_072), numa transação só: com convite pendente para o e-mail,
  // entra no escritório com o papel do convite (e o convite fica aceito);
  // sem convite, cria a empresa (starter) e o master. Quem decide se há
  // convite é o servidor — empresaNome só é usado quando não há.
  // Chamar de novo com o cadastro já feito não cria nada.
  // aceiteNoPerfil: conta antiga aceitou os termos agora (migration_073)
  // Devolve também convite e jaExistia da RPC. antesDeEntrar(resultado) roda
  // logo depois da RPC e antes de recarregar o perfil: é a hora de escolher
  // o destino (ex.: /boas-vindas para escritório novo, migration_077), antes
  // de o app trocar a tela de perfil pelo app.
  async function completeOnboarding({ nome, empresaNome, whatsapp, aceiteNoPerfil = false, antesDeEntrar }) {
    // A RPC exige auth.uid() não nulo, ou seja, o
    // cliente supabase-js precisa ter uma sessão ativa com o JWT do usuário
    // anexado ao header Authorization de toda requisição PostgREST.
    // getSession() só lê o estado local do cliente — isso não garante que o
    // header das próximas requisições já foi resincronizado com a sessão
    // mais recente, especialmente logo após o redirect de confirmação de
    // e-mail. refreshSession() faz uma chamada real que força essa
    // resincronização antes de tentarmos o insert, então chamamos ela
    // sempre (não só como fallback quando não há sessão nenhuma).
    let { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession()
    if (refreshErr) console.error('[completeOnboarding] refreshSession retornou erro:', refreshErr)
    let session = refreshed?.session

    if (!session) {
      // refreshSession pode falhar mesmo com sessão válida em alguns casos —
      // tenta ler o estado atual antes de desistir.
      const { data: sessionData } = await supabase.auth.getSession()
      session = sessionData?.session
    }

    if (!session?.user) {
      return { error: 'Confirme seu e-mail antes de continuar. Verifique sua caixa de entrada e clique no link de confirmação.' }
    }

    console.log('[completeOnboarding] sessão ok, user id:', session.user.id, '| access_token presente:', !!session.access_token)

    const authUser = session.user

    const { data: rpcData, error: rpcErr } = await supabase.rpc('completar_cadastro',
      argsCompletarCadastro({ nome, empresaNome, whatsapp, aceiteNoPerfil }))
    if (rpcErr) {
      console.error('[completeOnboarding] Erro ao concluir o cadastro:', rpcErr)
      return { error: rpcErr.message }
    }

    const resultado = resultadoCompletarCadastro(rpcData)
    if (antesDeEntrar) {
      try { antesDeEntrar(resultado) } catch (e) { console.error('[completeOnboarding] antesDeEntrar', e) }
    }
    await hydrateUser(authUser)
    return { error: null, ...resultado }
  }

  // Recarrega os dados do perfil (tabela usuarios/empresas) sobre a sessão
  // atual — usado depois de editar nome/empresa em Configurações, para que
  // o resto do app (ex: rodapé da sidebar) reflita a mudança na hora.
  async function refreshUser() {
    if (!supabaseReady) return
    const { data } = await supabase.auth.getSession()
    if (data?.session?.user) await hydrateUser(data.session.user)
  }

  async function findConvitePendente(email) {
    const { data } = await supabase
      .from('convites')
      .select('id, empresa_id, role, nome, empresas(nome)')
      .eq('email', email)
      .eq('status', 'pendente')
      .maybeSingle()
    return data
  }

  async function signOut() {
    if (supabaseReady) await supabase.auth.signOut()
    marcarRecuperacao(false)
    setUser(null)
    setImpersonatedEmpresaId(null)
    setImpersonatedEmpresaNome(null)
    setViewAsUser(false)
  }

  // isMaster/isProluAdmin sempre refletem o usuário real autenticado —
  // nunca a empresa impersonada, para que permissões de prolu_admin não
  // vazem para a visão de outra empresa.
  const isProluAdmin = user?.role === 'prolu_admin'
  const isEmpresaMaster = user?.role === 'prolu_admin' || user?.role === 'master'
  // Mantido por compatibilidade com telas que ainda checam isMaster para
  // ações de conteúdo Prolu (Base de Conhecimento). Aponta para prolu_admin.
  const isMaster = isProluAdmin

  const isGestor = user?.role === 'gestor'
  const isGestorOuSuperior = isGestor || isEmpresaMaster

  // Helpers de acesso por tela
  const acesso = {
    crm:              isEmpresaMaster,
    precificacao:     isEmpresaMaster,
    formularios:      isEmpresaMaster, // seção Comercial: só master/prolu_admin
    minhaPagina:      isEmpresaMaster,
    dashboard:        isEmpresaMaster,
    indicadores:      isEmpresaMaster,
    // seção Ferramentas inteira fica fora do perfil comum
    // Plano Prático DESATIVADO (sem menu nem rota desde a migration_075);
    // a chave fica para o código de backup em src/desativado/plano-pratico/
    planoPratico:     isGestorOuSuperior,
    prolu30:          isGestorOuSuperior, // mesmo papel do Plano Prático; a ativação é por escritório
    clienteIdeal:     isGestorOuSuperior,
    agenteProlu:      isGestorOuSuperior,
    baseConhecimento: true, // todos podem ver
    editarConteudo:   isGestorOuSuperior, // criar/editar na BC
    // Projetos: Visão Geral (/projetos), Todas as tarefas (/projetos/tarefas)
    // e Cronograma (/projetos/cronograma, só visualização)
    // para todos os papéis; o que é R$ (projeto_financeiro) só o master vê, e
    // o que cada um grava é decidido no servidor e em utils/projetos.js.
    projetosVisaoGeral: true,
    projetosTarefas:  true,
    projetosCronograma: true,
    // Gestão de Projetos (/projetos, migration_063): todos os papéis veem;
    // o que cada um grava é decidido no servidor e em utils/projetos.js
    projetos:         true,
    contatos:         isGestorOuSuperior,
    configuracoes:    true, // todos (abas diferentes por role)
    equipe:           isGestorOuSuperior,
    escritorio:       isEmpresaMaster,
  }

  const activeEmpresaId = impersonatedEmpresaId != null ? impersonatedEmpresaId : (user?.empresaId ?? null)

  function enterAsEmpresa(empresaId, empresaNome) {
    setImpersonatedEmpresaId(empresaId)
    setImpersonatedEmpresaNome(empresaNome)
  }

  function exitImpersonation() {
    setImpersonatedEmpresaId(null)
    setImpersonatedEmpresaNome(null)
  }

  function enterUserView() {
    setViewAsUser(true)
  }

  function exitUserView() {
    setViewAsUser(false)
  }

  return (
    <AuthContext.Provider value={{
      user, loading, recuperacao, isMaster, isProluAdmin, isEmpresaMaster, isGestor, isGestorOuSuperior, acesso,
      impersonatedEmpresaId, impersonatedEmpresaNome, viewAsUser, activeEmpresaId,
      enterAsEmpresa, exitImpersonation, enterUserView, exitUserView,
      signIn, signUp, signOut, completeOnboarding, salvarDadosCadastro, findConvitePendente, resendConfirmation, refreshUser,
      enviarLinkRecuperacao, definirNovaSenha,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth precisa estar dentro de AuthProvider')
  return ctx
}
