import { Fragment, Suspense, useCallback, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import {
  IconInicio, IconBase, IconCRM, IconDashboard,
  IconPlano, IconCliente, IconIndicadores, IconBurger, IconClose, IconAgente, IconBell,
  IconBuilding, IconSettings, IconContacts, IconMoney, IconFormulario, IconChevronLeft, IconChevronRight, IconLayoutTemplate,
  IconSparkle, IconUpgrade, IconProjetos, IconTarefas, IconCalendar, IconVideo,
} from './Icons.jsx'
import { useConta } from '../contexts/ContaContext.jsx'
import { planoMinimo, rotuloPlano } from '../utils/planos.js'
import { marcaAtivarNoMenu } from '../utils/bonus.js'
import { MENU_ATIVAR } from '../content/boasvindas.js'
import { PlanoTag } from './PlanoTag.jsx'
import Logo from './Logo.jsx'
import './AppLayout.css'

// `access` referencia uma chave do objeto `acesso` (AuthContext) — o item só
// aparece no menu se `acesso[access]` for true (o PERFIL decide). Itens sem
// `access` são sempre visíveis. `recurso` (src/utils/planos.js) nunca
// esconde: sem o plano, o item mostra uma estrela verde e abre a vitrine.
// Seção `emBreve`: seção inteira futura (chip ao lado do título). Item com
// `soon`: futuro, visível mas desativado, com o chip "em breve" na linha.
// `bonus` (src/utils/bonus.js, migration_077): bônus do cadastro ainda não
// ativado ganha a marca "ativar" (só para o master; sem cadeado, que é do
// plano) e continua clicável, levando ao cartão de ativação.
// `ativo(caminho)`: regra própria de item ativo (ex.: Visão Geral também nas
// páginas de um projeto, mas não em /projetos/tarefas).
const NAV_SECTIONS = [
  {
    key: 'comercial',
    label: 'Comercial',
    items: [
      { to: '/crm', label: 'CRM', Icon: IconCRM, access: 'crm', bonus: 'crm_precificacao' },
      { to: '/minha-pagina', label: 'Minha Página', Icon: IconLayoutTemplate, access: 'minhaPagina', bonus: 'pagina_formulario' },
      { to: '/formularios', label: 'Formulários', Icon: IconFormulario, access: 'formularios', bonus: 'pagina_formulario' },
      { to: '/precificacao', label: 'Precificação', Icon: IconMoney, access: 'precificacao', bonus: 'crm_precificacao' },
      { to: '/dashboard', label: 'Painel Comercial', Icon: IconDashboard, access: 'dashboard', recurso: 'painel_comercial' },
      { to: '/indicadores', label: 'Indicadores', Icon: IconIndicadores, access: 'indicadores', recurso: 'indicadores' },
    ],
  },
  {
    key: 'projetos',
    label: 'Projetos',
    items: [
      {
        to: '/projetos', label: 'Visão Geral', Icon: IconProjetos, access: 'projetosVisaoGeral', recurso: 'gestao_projetos',
        ativo: (c) => c === '/projetos' || (c.startsWith('/projetos/') && !c.startsWith('/projetos/tarefas') && !c.startsWith('/projetos/cronograma')),
      },
      { to: '/projetos/tarefas', label: 'Todas as tarefas', Icon: IconTarefas, access: 'projetosTarefas', recurso: 'gestao_projetos' },
      { to: '/projetos/cronograma', label: 'Cronograma', Icon: IconCalendar, access: 'projetosCronograma', recurso: 'gestao_projetos' },
    ],
  },
  {
    key: 'metodo',
    label: 'Método Prolu',
    items: [
      { to: '/base-conhecimento', label: 'Base de Conhecimento', Icon: IconBase, access: 'baseConhecimento', bonus: 'treinamentos' },
      // Prolu 30 no lugar do Plano Prático (desativado): ativação por escritório, sem recurso de plano
      { to: '/prolu-30', label: 'Prolu 30', Icon: IconPlano, access: 'prolu30' },
      { to: '/cliente-ideal', label: 'Cliente Ideal', Icon: IconCliente, access: 'clienteIdeal', recurso: 'ferramentas_mentoria' },
      { to: '/agente-prolu', label: 'Agente Prolu', Icon: IconAgente, access: 'agenteProlu', recurso: 'ferramentas_mentoria' },
    ],
  },
  {
    key: 'escritorio',
    label: 'Escritório',
    items: [
      { to: '/configuracoes', label: 'Configurações', Icon: IconSettings, access: 'configuracoes' },
      { to: '/clientes', label: 'Contatos', Icon: IconContacts, access: 'contatos' },
      { to: '/planos', label: 'Planos e Upgrade', Icon: IconUpgrade },
    ],
  },
]

const ADMIN_NAV = [
  { to: '/admin', label: 'Início', Icon: IconInicio, end: true },
  { to: '/admin/escritorios', label: 'Escritórios', Icon: IconBuilding },
  { to: '/base-conhecimento', label: 'Base de Conhecimento', Icon: IconBase },
  { to: '/admin/cursos', label: 'Cursos', Icon: IconVideo },
  { to: '/admin/modelos-precificacao', label: 'Modelos de precificação', Icon: IconMoney },
  { to: '/admin/modelos-formulario', label: 'Modelos de formulário', Icon: IconFormulario },
  { to: '/admin/prolu30-tarefas', label: 'Tarefas do Prolu 30', Icon: IconPlano },
  { to: '/admin/prolu30-vitrine', label: 'Vitrine do Prolu 30', Icon: IconLayoutTemplate },
  { to: '/avisos', label: 'Avisos', Icon: IconBell },
  { to: '/agente-prolu', label: 'Agente Prolu', Icon: IconAgente },
]

// Sidebar recolhida (só ícones) — persistida no navegador para não "resetar"
// a cada navegação ou reload.
const COLLAPSED_STORAGE_KEY = 'sidebar_collapsed'

function loadCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function saveCollapsed(value) {
  try {
    localStorage.setItem(COLLAPSED_STORAGE_KEY, value ? '1' : '0')
  } catch {
    // ignora localStorage indisponível
  }
}

export default function AppLayout() {
  const [open, setOpen] = useState(false)
  const {
    user, signOut, isProluAdmin, acesso,
    impersonatedEmpresaId, impersonatedEmpresaNome, viewAsUser,
    enterUserView, exitImpersonation, exitUserView,
  } = useAuth()
  const { plano, contaAtiva, planoLibera, bonusAtivos } = useConta()
  const location = useLocation()
  const navigate = useNavigate()
  const close = () => setOpen(false)
  const closeOnMobile = () => { if (window.innerWidth <= 860) close() }

  // Mede a altura da pilha de banners de contexto (fixa no mobile) e expõe em
  // --context-banner-h, para o navbar e os cabeçalhos fixos empilharem sem
  // sobreposição nem espaço em branco, seja qual for a altura do banner.
  // Callback ref: reobserva o nó a cada remonte do <main key={pathname}>.
  const bannerRoRef = useRef(null)
  const bannerStackRef = useCallback((el) => {
    if (bannerRoRef.current) { bannerRoRef.current.disconnect(); bannerRoRef.current = null }
    if (!el) {
      document.documentElement.style.setProperty('--context-banner-h', '0px')
      return
    }
    const measure = () => {
      document.documentElement.style.setProperty(
        '--context-banner-h', `${Math.ceil(el.getBoundingClientRect().height)}px`,
      )
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    bannerRoRef.current = ro
  }, [])

  const [collapsed, setCollapsed] = useState(loadCollapsed)

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev
      saveCollapsed(next)
      return next
    })
  }

  const initial = (user?.nome || 'U').trim().charAt(0).toUpperCase()

  // Sidebar de administração da Prolu: só aparece quando o admin não está
  // "dentro" de nenhuma empresa (nem impersonando, nem em modo visualização).
  const showAdminSidebar = isProluAdmin && !impersonatedEmpresaId && !viewAsUser

  function goTo(path) {
    navigate(path)
    close()
  }

  return (
    <>
      <header className="topbar">
        <button className="burger" onClick={() => setOpen(true)} aria-label="Abrir menu">
          <IconBurger />
        </button>
        <Logo variante="positivo" altura={28} className="mobile-logo" />
      </header>

      <div className={`scrim${open ? ' show' : ''}`} onClick={close} />

      <div className="app">
        {showAdminSidebar ? (
          <aside className={`sidebar${open ? ' open' : ''}`}>
            <div className="sidebar-header">
              <Logo variante="negativo" altura={44} className="sidebar-logo" />
              <span className="sidebar-header-note">Admin</span>
              <button className="drawer-close" onClick={close} aria-label="Fechar menu">
                <IconClose />
              </button>
            </div>

            <nav className="sidebar-nav">
              {ADMIN_NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={item.label}
                  className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
                  onClick={closeOnMobile}
                >
                  <item.Icon className="nav-icon" />
                  <span className="nav-item-label">{item.label}</span>
                </NavLink>
              ))}
            </nav>

            <div className="sidebar-footer admin-sidebar-footer">
              <div className="sidebar-footer-user" style={{ cursor: 'default' }}>
                <div className="avatar">{initial}</div>
                <div className="sidebar-footer-user-info">
                  <div className="user-name">{user?.nome}</div>
                  <div className="user-co">Prolu admin</div>
                </div>
                <button className="signout-btn" onClick={signOut} aria-label="Sair" title="Sair">
                  <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" /></svg>
                </button>
              </div>
              <button className="view-as-user-btn" onClick={() => { enterUserView(); goTo('/') }}>
                Ver como usuário
              </button>
            </div>
          </aside>
        ) : (
          <aside className={`sidebar${open ? ' open' : ''}${collapsed ? ' collapsed' : ''}`}>
            <div className="sidebar-header">
              <Logo variante="negativo" altura={44} className="sidebar-logo" />
              <Logo variante="icone" altura={32} className="sidebar-icon-logo" />
              <button
                className="sidebar-collapse-btn"
                onClick={toggleCollapsed}
                aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
                title={collapsed ? 'Expandir menu' : 'Recolher menu'}
              >
                {collapsed ? <IconChevronRight /> : <IconChevronLeft />}
              </button>
              <button className="drawer-close" onClick={close} aria-label="Fechar menu">
                <IconClose />
              </button>
            </div>

            <nav className="sidebar-nav">
              <NavLink
                to="/"
                end
                title="Início"
                className={({ isActive }) => `nav-item nav-item-inicio${isActive ? ' active' : ''}`}
                onClick={closeOnMobile}
              >
                <IconInicio className="nav-icon" />
                <span className="nav-item-label">Início</span>
              </NavLink>

              {NAV_SECTIONS.map((section) => {
                const visibleItems = section.items.filter((item) => !item.access || acesso[item.access])
                if (visibleItems.length === 0) return null
                return (
                  <Fragment key={section.key}>
                    <span className="nav-section-label">
                      {section.label}
                      {section.emBreve && <span className="nav-section-breve">em breve</span>}
                    </span>
                    {visibleItems.map((item) => {
                      const bloqueado = !item.soon && item.recurso && !planoLibera(item.recurso)
                      const dica = bloqueado ? `Disponível no plano ${rotuloPlano(planoMinimo(item.recurso))}` : null
                      const ativar = !item.soon && marcaAtivarNoMenu({ bonus: item.bonus, ativos: bonusAtivos, role: user?.role })
                      return item.soon ? (
                        <span className="nav-item disabled" key={item.label} title={`${item.label} — em breve`} aria-disabled="true">
                          <item.Icon className="nav-icon" />
                          <span className="nav-item-label">{item.label}</span>
                          <span className="nav-soon-tag">em breve</span>
                        </span>
                      ) : (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          title={dica ? `${item.label} — ${dica}` : ativar ? `${item.label}: ${MENU_ATIVAR.dica}` : item.label}
                          className={({ isActive }) => `nav-item${(item.ativo ? item.ativo(location.pathname) : isActive) ? ' active' : ''}`}
                          onClick={closeOnMobile}
                        >
                          <item.Icon className="nav-icon" />
                          <span className="nav-item-label">{item.label}</span>
                          {ativar && <span className="nav-ativar" aria-label={MENU_ATIVAR.dica}>{MENU_ATIVAR.marca}</span>}
                          {bloqueado && (
                            <span className="nav-vitrine" aria-label={dica} role="img">
                              <IconSparkle aria-hidden="true" />
                            </span>
                          )}
                        </NavLink>
                      )
                    })}
                  </Fragment>
                )
              })}
            </nav>

            <div className="sidebar-footer">
              <div
                className="sidebar-footer-user"
                onClick={() => { if (acesso.equipe) { navigate('/configuracoes?tab=equipe'); closeOnMobile() } }}
                style={{ cursor: acesso.equipe ? 'pointer' : 'default' }}
                title={acesso.equipe ? 'Gerenciar equipe' : undefined}
              >
                <div className="avatar">{initial}</div>
                <div className="sidebar-footer-user-info">
                  <div className="user-name">{user?.nome}</div>
                  <div className="user-co-linha">
                    <span className="user-co">{user?.empresa || 'Prolu'}</span>
                    {plano && (
                      <button
                        type="button"
                        className="user-plano"
                        onClick={(e) => { e.stopPropagation(); navigate('/planos'); closeOnMobile() }}
                        title={`Plano ${rotuloPlano(plano)} — ver planos`}
                        aria-label={`Plano ${rotuloPlano(plano)}: ver planos`}
                      >
                        <PlanoTag plano={plano} />
                      </button>
                    )}
                  </div>
                </div>
                <button className="signout-btn" onClick={(e) => { e.stopPropagation(); signOut() }} aria-label="Sair" title="Sair">
                  <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" /></svg>
                </button>
              </div>
            </div>
          </aside>
        )}

        <main className="main" key={location.pathname}>
          <div className="context-banner-stack" ref={bannerStackRef}>
            {impersonatedEmpresaId && (
              <div className="context-banner banner-impersonate">
                <span>Vendo como: {impersonatedEmpresaNome}{plano ? ` · plano ${rotuloPlano(plano)}` : ''}{contaAtiva ? '' : ' · conta suspensa'}</span>
                <button onClick={() => { exitImpersonation(); navigate('/admin') }}>Sair</button>
              </div>
            )}
            {viewAsUser && (
              <div className="context-banner banner-viewuser">
                <span>Modo visualização de usuário</span>
                <button onClick={() => { exitUserView(); navigate('/admin') }}>Sair</button>
              </div>
            )}
          </div>
          {/* telas carregadas sob demanda (App.jsx): só a área da tela espera */}
          <Suspense fallback={<div className="app-tela-carregando" aria-busy="true" />}><Outlet /></Suspense>
        </main>
      </div>
    </>
  )
}
