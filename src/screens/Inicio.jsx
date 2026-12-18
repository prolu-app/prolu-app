import { useMemo, useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useConta } from '../contexts/ContaContext.jsx'
import { QUOTES, ANNOUNCEMENTS, FOLDERS, CRM_ROWS, PLANO_ACOES } from '../data/seed.js'
import { supabase, supabaseReady, fetchAllRows } from '../services/supabaseClient.js'
import { resumoFechamentos, fechamentosLocais, somarFechamentos } from '../services/fechamentos.js'
import {
  IconBolt, IconAgente, IconArrowRight, IconCRM, IconBase, IconMoney, IconClose,
} from '../components/Icons.jsx'
import { INICIO_BONUS, INICIO_PROLU30 } from '../content/boasvindas.js'
import { BONUS_CHAVES, contarAtivos, mostrarCartaoBonus, mostrarCartaoProlu30 } from '../utils/bonus.js'
import './Inicio.css'

const VINTE_QUATRO_H = 24 * 60 * 60 * 1000

function getFechados() {
  try { return JSON.parse(localStorage.getItem('prolu_avisos_fechados') || '{}') }
  catch { return {} }
}

function fmtFat(v) {
  if (!v) return '—'
  if (v >= 1000) return `R$ ${Math.round(v / 1000)}k`
  return `R$ ${v.toLocaleString('pt-BR')}`
}

function melhorCanal(pares) {
  const map = {}
  for (const { origem, fechado } of pares) {
    if (!origem) continue
    if (!map[origem]) map[origem] = { total: 0, fechados: 0 }
    map[origem].total++
    if (fechado) map[origem].fechados++
  }
  const totalFechados = Object.values(map).reduce((s, v) => s + v.fechados, 0)
  if (totalFechados < 3) return null
  let best = null
  for (const [origem, stats] of Object.entries(map)) {
    if (!stats.fechados) continue
    const rate = stats.fechados / stats.total
    if (!best || rate > best.rate) best = { origem, rate: Math.round(rate * 100) }
  }
  return best
}

const INSIGHT_DESC = {
  'Indicação': 'Antes de investir em tráfego pago, crie um processo de pedido de indicação para quem já fechou com você.',
  'Instagram': 'Mantenha conteúdo consistente e qualifique os leads antes da primeira reunião.',
  'Google': 'Cuide das avaliações e mantenha seu perfil atualizado — a busca orgânica está trabalhando por você.',
  'Site': 'Seu site está convertendo — certifique-se de que o posicionamento está claro para atrair o cliente certo.',
}

function saudacao() {
  const h = new Date().getHours()
  if (h < 12) return 'Bom dia'
  if (h < 18) return 'Boa tarde'
  return 'Boa noite'
}

export default function Inicio() {
  const { user, activeEmpresaId, isEmpresaMaster, acesso } = useAuth()
  const { prolu30Ativo, plano, bonusAtivos } = useConta()
  // cartões da migration_077: bônus que faltam (só master) e Prolu 30 (quem
  // acessa /prolu-30, sem o Prolu 30 ativo, plano starter ou pro)
  const cartaoBonus = mostrarCartaoBonus({ role: user?.role, ativos: bonusAtivos })
  const nBonus = contarAtivos(bonusAtivos)
  const cartaoProlu30 = mostrarCartaoProlu30({ acessoProlu30: acesso.prolu30, plano, prolu30Ativo })
  // Prolu 30 no lugar do Plano Prático (desativado): o resumo só mostra o
  // progresso quando o escritório tem o Prolu 30 ativo (migration_075)
  const mostraProlu30 = !!acesso.prolu30 && prolu30Ativo
  const navigate = useNavigate()
  const [avisos, setAvisos] = useState([])

  useEffect(() => {
    let alive = true

    if (!supabaseReady) {
      const fechados = getFechados()
      setAvisos(ANNOUNCEMENTS.filter((a) => {
        const ts = fechados[a.id]
        return !ts || Date.now() - ts >= VINTE_QUATRO_H
      }))
      return
    }

    if (!user?.id) return

    const hoje = new Date().toISOString().slice(0, 10)

    Promise.all([
      supabase
        .from('avisos')
        .select('id, texto, cor, link, link_texto, link_externo')
        .or(`ativo_ate.is.null,ativo_ate.gte.${hoje}`)
        .lte('ativo_de', hoje)
        .order('created_at', { ascending: false }),
      supabase.auth.getUser(),
    ]).then(([{ data: avisoData }, { data: authData }]) => {
      if (!alive) return
      const fechados = authData?.user?.user_metadata?.avisos_fechados || {}
      const agora = Date.now()
      setAvisos(
        (avisoData || [])
          .filter((a) => {
            const ts = fechados[a.id]
            return !ts || agora - Date.parse(ts) >= VINTE_QUATRO_H
          })
          .map((a) => ({
            id: a.id,
            color: a.cor,
            text: a.texto,
            linkText: a.link_texto || '',
            link: a.link || '',
            external: a.link_externo,
          }))
      )
    })

    return () => { alive = false }
  }, [user?.id])

  // Com o Supabase, começa vazio e vem SÓ do banco (aulas visíveis + progresso
  // do próprio usuário). Os dados de demonstração (seed, com aulas já
  // concluídas) valem só sem Supabase — antes eles ficavam na tela quando o
  // escritório não enxergava nenhuma aula, e conta nova aparecia com progresso.
  const [kbStats, setKbStats] = useState(() => {
    if (supabaseReady) return { total: 0, concluidas: 0 }
    const allLessons = FOLDERS.flatMap((f) => f.modules.flatMap((m) => m.lessons))
    return { total: allLessons.length, concluidas: allLessons.filter((l) => l.done).length }
  })

  useEffect(() => {
    if (!supabaseReady || !user?.id) return
    Promise.all([
      supabase.from('kb_aulas').select('*', { count: 'exact', head: true }),
      supabase.from('kb_progresso')
        .select('*', { count: 'exact', head: true })
        .eq('usuario_id', user.id)
        .eq('concluida', true),
    ]).then(([{ count: total }, { count: concluidas }]) => {
      const t = total ?? 0
      setKbStats({ total: t, concluidas: Math.min(concluidas ?? 0, t) })
    })
  }, [user?.id])

  const kbPct = kbStats?.total > 0
    ? Math.round((kbStats.concluidas / kbStats.total) * 100)
    : 0

  const [crmStats, setCrmStats] = useState(null)

  // Dado comercial (alimenta o teaser da tile "Gestão Comercial") — só
  // master/prolu_admin veem essa tile, então nem faz a query pros demais
  // roles (gestor/comum).
  useEffect(() => {
    if (!supabaseReady || !activeEmpresaId || !isEmpresaMaster) return
    const inicioMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()
    supabase
      .from('crm_linhas')
      .select('*', { count: 'exact', head: true })
      .eq('empresa_id', activeEmpresaId)
      .gte('created_at', inicioMes)
      .then(({ count }) => {
        setCrmStats({ leads: count ?? 0 })
      })
  }, [activeEmpresaId, isEmpresaMaster])

  const crmLabel = !crmStats
    ? null
    : crmStats.leads === 0
    ? 'Nenhum pedido de orçamento neste mês'
    : `${crmStats.leads} ${crmStats.leads === 1 ? 'pedido de orçamento' : 'pedidos de orçamento'} neste mês`

  const [resumo, setResumo] = useState(() => {
    if (supabaseReady) return { faturamento: 0, planoDone: 0, planoTotal: 0 }
    const { valor: faturamento } = somarFechamentos(fechamentosLocais(CRM_ROWS, {
      status: '__status', dataFechamento: '__date_close', valor: '__valor', valorFechamento: '__valor_fech',
    }))
    return {
      faturamento,
      planoDone: PLANO_ACOES.filter((a) => a.status === 'done').length,
      planoTotal: PLANO_ACOES.length,
    }
  })

  const [insightCanal, setInsightCanal] = useState(() =>
    supabaseReady
      ? undefined
      : melhorCanal(CRM_ROWS.map((r) => ({ origem: r.__origem, fechado: r.__status === 'Fechado' })))
  )

  // Prolu 30 (fora do perfil comum e só com a ativação), então nem busca sem isso.
  useEffect(() => {
    if (!supabaseReady || !activeEmpresaId || !mostraProlu30) return
    Promise.all([
      supabase.from('prolu30_acoes').select('*', { count: 'exact', head: true }).eq('empresa_id', activeEmpresaId),
      supabase.from('prolu30_acoes').select('*', { count: 'exact', head: true }).eq('empresa_id', activeEmpresaId).eq('status', 'done'),
    ]).then(([{ count: planoTotal }, { count: planoDone }]) => {
      setResumo((prev) => ({ ...prev, planoDone: planoDone ?? 0, planoTotal: planoTotal ?? 0 }))
    })
  }, [activeEmpresaId, mostraProlu30])

  // Faturamento e insight de canal são dados comerciais (derivados do CRM)
  // — só master/prolu_admin veem esses blocos, então nem busca pros
  // demais roles (gestor/comum).
  useEffect(() => {
    if (!supabaseReady || !activeEmpresaId || !isEmpresaMaster) return
    // Faturamento YTD = valor fechado de 01/01 até hoje, da fonte única (fn_fechamentos_periodo)
    resumoFechamentos({ empresaId: activeEmpresaId }).then(({ data }) => {
      setResumo((prev) => ({ ...prev, faturamento: data[activeEmpresaId]?.valor ?? 0 }))
    })
    Promise.all([
      supabase.from('crm_colunas').select('id, nome, tipo').eq('empresa_id', activeEmpresaId),
      fetchAllRows(() => supabase.from('crm_linhas').select('id, valores').eq('empresa_id', activeEmpresaId).order('id')),
    ]).then(([{ data: colunas }, { data: linhas }]) => {
      const statusColId = colunas?.find((c) => c.nome === 'Status')?.id
      const origemColId = colunas?.find((c) => c.nome === 'Origem')?.id
      setInsightCanal(melhorCanal((linhas || []).map((l) => ({
        origem: l.valores?.[origemColId],
        fechado: l.valores?.[statusColId] === 'Fechado',
      }))))
    })
  }, [activeEmpresaId, isEmpresaMaster])

  const quote = useMemo(() => QUOTES[Math.floor(Math.random() * QUOTES.length)], [])
  const primeiroNome = (user?.nome || 'André').split(' ')[0]

  function abrirAviso(a) {
    if (a.external) window.open(a.link, '_blank')
    else navigate(a.link)
  }

  return (
    <>
      {/* avisos */}
      {avisos.length > 0 && (
        <div className="announcements">
          {avisos.map((a) => (
            <div className={`announcement ann-${a.color}`} key={a.id}>
              <span className="ann-dot" />
              <span className="ann-text">{a.text}</span>
              <span className="ann-link" onClick={() => abrirAviso(a)}>{a.linkText}</span>
              <button className="ann-close" onClick={() => {
                setAvisos(avisos.filter((x) => x.id !== a.id))
                if (supabaseReady) {
                  supabase.auth.getUser().then(({ data: { user: au } }) => {
                    const prev = au?.user_metadata?.avisos_fechados || {}
                    supabase.auth.updateUser({
                      data: { avisos_fechados: { ...prev, [a.id]: new Date().toISOString() } },
                    })
                  })
                } else {
                  const fechados = getFechados()
                  fechados[a.id] = Date.now()
                  try { localStorage.setItem('prolu_avisos_fechados', JSON.stringify(fechados)) } catch {}
                }
              }} aria-label="Fechar aviso">
                <IconClose />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* boas-vindas */}
      <div className="welcome">
        <div className="welcome-eyebrow">
          <IconBolt />
          {primeiroNome}, {saudacao().toLowerCase()} — bom te ver por aqui
        </div>
        <h1 className="welcome-title">Seu escritório está em <em>movimento.</em></h1>
        <p className="welcome-quote">
          <span className="welcome-quote-text">{quote.text}</span>
          <span className="quote-author">— {quote.author}</span>
        </p>
      </div>

      {/* bônus do cadastro que faltam ativar (só master; some com os 3 ativos) */}
      {cartaoBonus && (
        <section className="ini-cartao ini-bonus" aria-labelledby="ini-bonus-titulo">
          <div className="ini-cartao-texto">
            <h2 className="ini-cartao-titulo" id="ini-bonus-titulo">{INICIO_BONUS.titulo}</h2>
            <p className="ini-cartao-sub">{INICIO_BONUS.texto(nBonus, BONUS_CHAVES.length)}</p>
            <div className="ini-bonus-barra" aria-hidden="true">
              <div className="ini-bonus-cheia" style={{ width: `${Math.round((nBonus / BONUS_CHAVES.length) * 100)}%` }} />
            </div>
          </div>
          <Link className="ini-cartao-cta" to="/boas-vindas">{INICIO_BONUS.link}<IconArrowRight /></Link>
        </section>
      )}

      {/* Prolu 30: leva à página de venda (/prolu-30), que já tem o WhatsApp */}
      {cartaoProlu30 && (
        <section className="ini-cartao ini-p30" aria-labelledby="ini-p30-titulo">
          <div className="ini-cartao-texto">
            <h2 className="ini-cartao-titulo" id="ini-p30-titulo">{INICIO_PROLU30.titulo}</h2>
            <p className="ini-cartao-sub">{INICIO_PROLU30.texto}</p>
          </div>
          <Link className="ini-cartao-cta" to="/prolu-30">{INICIO_PROLU30.botao}<IconArrowRight /></Link>
        </section>
      )}

      {/* agente prolu — seção Ferramentas, fora do perfil comum */}
      {acesso.agenteProlu && (
      <div className="agent-bar" onClick={() => navigate('/agente-prolu')}>
        <div className="agent-bar-icon"><IconAgente /></div>
        <div className="agent-bar-text">
          <div className="agent-bar-title">Agente Prolu</div>
          <div className="agent-bar-sub">Sua IA particular para vender, atender e organizar o escritório</div>
        </div>
        <div className="agent-bar-cta">
          Conversar
          <IconArrowRight />
        </div>
      </div>
      )}

      {/* resumo: Faturamento YTD é dado comercial (só master/prolu_admin);
          Prolu 30 só para master/gestor com o Prolu 30 ativo; Base de
          Conhecimento para todos. As colunas acompanham quantas métricas há. */}
      <div className="section-title">Resumo do escritório</div>
      <div className={`pulse-card${['', ' pulse-card-1', ' pulse-card-2', ''][(isEmpresaMaster ? 1 : 0) + (mostraProlu30 ? 1 : 0) + 1]}`}>
        {isEmpresaMaster && (
          <>
            <div className="pulse-metric">
              <div className="pulse-label">Faturamento YTD</div>
              <div className={`pulse-val${resumo.faturamento > 0 ? ' highlight' : ''}`}>
                {fmtFat(resumo.faturamento)}
              </div>
              <div className="pulse-trend">
                {resumo.faturamento > 0 ? 'em projetos fechados este ano' : 'Nenhum projeto fechado ainda'}
              </div>
            </div>
            <div className="pulse-divider" />
          </>
        )}
        {mostraProlu30 && (
          <>
        <div className="pulse-metric">
          <div className="pulse-label">Prolu 30</div>
          <div className="pulse-val">
            {resumo.planoTotal > 0 ? `${Math.round((resumo.planoDone / resumo.planoTotal) * 100)}%` : '—'}
          </div>
          <div className="pulse-trend">
            {resumo.planoTotal > 0
              ? `${resumo.planoDone} de ${resumo.planoTotal} ações concluídas`
              : 'Nenhuma ação cadastrada'}
          </div>
        </div>
        <div className="pulse-divider" />
          </>
        )}
        <div className="pulse-metric">
          <div className="pulse-label">Base de Conhecimento</div>
          <div className="pulse-val">
            {kbStats.total > 0 ? `${kbPct}%` : '—'}
          </div>
          <div className="pulse-trend">
            {kbStats.total > 0
              ? `${kbStats.concluidas} de ${kbStats.total} aulas assistidas`
              : 'Nenhuma aula ainda'}
          </div>
        </div>
      </div>

      {/* insight de canal (CRM) — dado comercial, só master/prolu_admin */}
      {isEmpresaMaster && insightCanal && (
        <div className="insight-card">
          <div className="insight-icon"><IconBolt /></div>
          <div className="insight-text">
            <strong>{insightCanal.origem} converte {insightCanal.rate}% dos leads</strong> — seu melhor canal.{' '}
            {INSIGHT_DESC[insightCanal.origem] ?? 'Entenda o que está funcionando nesse canal e replique o processo.'}
          </div>
        </div>
      )}

      {/* ferramentas — "Gestão Comercial" é a porta de entrada pro CRM/
          dashboard/indicadores, já restritos a master/prolu_admin em
          acesso.crm/dashboard/indicadores (AuthContext); escondida aqui
          pelo mesmo motivo pros demais roles. */}
      <div className="section-title">Suas ferramentas</div>
      <div className={`modules-grid${isEmpresaMaster ? '' : ' modules-grid-1'}`}>
        {isEmpresaMaster && (
          <button className="module-tile tile-comercial" onClick={() => navigate('/crm')}>
            <div className="tile-top">
              <div className="tile-icon"><IconCRM /></div>
            </div>
            <div className="tile-body">
              <div className="tile-title">Gestão Comercial</div>
              <div className="tile-sub">CRM, dashboard, cliente ideal e indicadores num só lugar.</div>
              <div className="tile-meta-row">
                <span className="tile-progress-pct">{crmLabel ?? '—'}</span>
              </div>
            </div>
          </button>
        )}

        <button className="module-tile tile-conhecimento" onClick={() => navigate('/base-conhecimento')}>
          <div className="tile-top">
            <div className="tile-icon"><IconBase /></div>
          </div>
          <div className="tile-body">
            <div className="tile-title">Base de Conhecimento</div>
            <div className="tile-sub">O método Prolu em vídeo. Cursos, módulos e materiais extras.</div>
            <div className="tile-meta-row">
              {!kbStats && <span className="tile-progress-pct">—</span>}
              {kbStats?.total === 0 && <span className="tile-progress-pct">Nenhuma aula ainda</span>}
              {kbStats?.total > 0 && (
                <>
                  <div className="tile-progress-track"><div className="tile-progress-fill" style={{ width: `${kbPct}%` }} /></div>
                  <span className="tile-progress-pct">{kbStats.concluidas} de {kbStats.total} aulas · {kbPct}%</span>
                </>
              )}
            </div>
          </div>
        </button>

        {/* Precificação: mesmo perfil da rota (acesso.precificacao = master) */}
        {acesso.precificacao && (
          <button className="module-tile tile-precificacao" onClick={() => navigate('/precificacao')}>
            <div className="tile-top">
              <div className="tile-icon"><IconMoney /></div>
            </div>
            <div className="tile-body">
              <div className="tile-title">Precificação</div>
              <div className="tile-sub">Valor da hora, modelos de etapas e etiquetas para precificar cada projeto.</div>
            </div>
          </button>
        )}
      </div>
    </>
  )
}
