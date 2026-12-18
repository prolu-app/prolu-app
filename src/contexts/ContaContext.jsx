import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase, supabaseReady } from '../services/supabaseClient.js'
import { useAuth } from './AuthContext.jsx'
import { planoLibera as planoLiberaRecurso } from '../utils/planos.js'
import { BONUS_CHAVES, bonusDaConta, normalizarBonus } from '../utils/bonus.js'

const ContaContext = createContext(null)

// Plano e status da conta (escritório) em uso — lido uma vez por usuário/
// escritório. Para o usuário comum vem de conta_atual() (migration_045), que
// responde mesmo com a conta suspensa. Para o prolu_admin "dentro" de um
// escritório, vem da própria linha de empresas: ele vê o app como aquele
// escritório veria, inclusive as vitrines.
//
// prolu30Ativo (migration_075): o Prolu 30 é uma ativação por escritório, não
// plano. Vem de conta_atual().prolu30_ativo; para o prolu_admin "dentro" de um
// escritório, da linha de empresa_prolu30 daquele escritório (nunca forçado:
// ele vê o que o escritório vê). Qualquer erro nessa leitura = false, sem
// afetar o plano.
//
// bonusAtivos (migration_077): chaves dos bônus do cadastro ativados no
// escritório. Vem de conta_atual().bonus_ativos; sem a coluna (front no ar
// antes da 077) = lista vazia. Para o prolu_admin "dentro" de um escritório,
// lido direto de empresa_bonus (ele vê o que o escritório vê). null quando a
// conta não pôde ser lida: aí nada bloqueia por ativação.
export function ContaProvider({ children }) {
  const { user, impersonatedEmpresaId } = useAuth()
  const [conta, setConta] = useState(null) // { empresaId, nome, plano, statusConta, prolu30Ativo, bonusAtivos }
  const [chaveCarregada, setChaveCarregada] = useState(null)
  const [versao, setVersao] = useState(0)

  const temCadastro = !!user && !user.needsOnboarding
  // Chave do que precisa estar carregado: comparando com a última carga, o
  // app não renderiza nem um instante com a conta de outro usuário/escritório
  // (ex.: piscar as telas antes da tela de conta suspensa).
  const chave = temCadastro ? `${user.id}|${impersonatedEmpresaId || ''}` : null
  const carregando = chave !== null && chaveCarregada !== chave

  useEffect(() => {
    if (!temCadastro) { setConta(null); setChaveCarregada(null); return }
    if (!supabaseReady) {
      setConta({ empresaId: null, nome: user.empresa, plano: 'consultoria', statusConta: 'ativa', prolu30Ativo: true, bonusAtivos: [...BONUS_CHAVES] })
      setChaveCarregada(chave)
      return
    }

    let vivo = true
    const consulta = impersonatedEmpresaId
      ? supabase.from('empresas').select('empresa_id:id, nome, plano, status_conta').eq('id', impersonatedEmpresaId).maybeSingle()
      : supabase.rpc('conta_atual').maybeSingle()
    const consultaProlu30 = impersonatedEmpresaId
      ? supabase.from('empresa_prolu30').select('ativo').eq('empresa_id', impersonatedEmpresaId).maybeSingle()
      : Promise.resolve(null)
    const consultaBonus = impersonatedEmpresaId
      ? supabase.from('empresa_bonus').select('bonus').eq('empresa_id', impersonatedEmpresaId)
      : Promise.resolve(null)
    Promise.all([consulta, consultaProlu30, consultaBonus]).then(([{ data, error }, p30, bon]) => {
      if (!vivo) return
      if (error) console.error('[conta] Erro ao carregar plano da conta:', error)
      if (p30?.error) console.error('[conta] Erro ao ler o Prolu 30:', p30.error)
      if (bon?.error) console.error('[conta] Erro ao ler os bônus:', bon.error)
      const prolu30Ativo = impersonatedEmpresaId ? p30?.data?.ativo === true : data?.prolu30_ativo === true
      const bonusAtivos = impersonatedEmpresaId
        ? normalizarBonus((bon?.data || []).map((b) => b.bonus))
        : bonusDaConta(data)
      setConta(data ? { empresaId: data.empresa_id, nome: data.nome, plano: data.plano, statusConta: data.status_conta, prolu30Ativo, bonusAtivos } : null)
      setChaveCarregada(chave)
    })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, versao])

  const recarregar = useCallback(() => setVersao((v) => v + 1), [])

  // Sem plano conhecido (erro de leitura) o front não bloqueia: quem garante
  // o bloqueio de verdade é o servidor (RLS e Edge Functions).
  const planoLibera = useCallback(
    (recurso) => (conta?.plano ? planoLiberaRecurso(conta.plano, recurso) : true),
    [conta?.plano],
  )

  // null = desconhecido (conta não lida): não bloqueia
  const bonusAtivos = conta ? (conta.bonusAtivos || []) : null
  const moduloAtivo = useCallback(
    (chave) => (bonusAtivos === null ? true : bonusAtivos.includes(chave)),
    [bonusAtivos],
  )

  // Ativa um bônus (só o master; o servidor confere) e atualiza na hora, sem
  // recarregar a conta: a tela abre assim que a RPC responde.
  const ativarBonus = useCallback(async (chave) => {
    if (!supabaseReady) return { error: null }
    const { data, error } = await supabase.rpc('ativar_bonus', { p_bonus: chave })
    if (error) return { error }
    const lista = normalizarBonus(data)
    setConta((c) => (c ? { ...c, bonusAtivos: lista } : c))
    return { error: null, ativos: lista }
  }, [])

  const value = {
    conta,
    carregando,
    plano: conta?.plano || null,
    statusConta: conta?.statusConta || null,
    contaAtiva: !conta || conta.statusConta === 'ativa',
    planoLibera,
    prolu30Ativo: conta?.prolu30Ativo === true,
    bonusAtivos,
    moduloAtivo,
    ativarBonus,
    recarregar,
  }

  return <ContaContext.Provider value={value}>{children}</ContaContext.Provider>
}

export function useConta() {
  const ctx = useContext(ContaContext)
  if (!ctx) throw new Error('useConta precisa estar dentro de ContaProvider')
  return ctx
}
