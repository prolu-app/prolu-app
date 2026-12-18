// Ativação dos bônus do cadastro (migration_077): regras puras, sem React,
// para o menu, as rotas, a tela de boas-vindas e o Início usarem as mesmas.
//
// Ordem das camadas numa rota: papel (RotaProtegida / AuthContext.acesso),
// depois plano (BloqueioPlano), depois ativação (BloqueioAtivacao). A
// ativação é só UX: o servidor não bloqueia nada por causa dela.

export const BONUS_CHAVES = ['pagina_formulario', 'crm_precificacao', 'treinamentos']

// Rotas de cada bônus (o prefixo cobre as sub-rotas: /formularios/:id,
// /precificacao/valor-hora, /precificacao/:id etc.). Cursos e aulas abrem
// dentro da Base de Conhecimento, sem rota própria.
export const ROTAS_BONUS = [
  { prefixo: '/minha-pagina', bonus: 'pagina_formulario' },
  { prefixo: '/formularios', bonus: 'pagina_formulario' },
  { prefixo: '/crm', bonus: 'crm_precificacao' },
  { prefixo: '/precificacao', bonus: 'crm_precificacao' },
  { prefixo: '/base-conhecimento', bonus: 'treinamentos' },
]

export function bonusDaRota(pathname) {
  const p = String(pathname || '').replace(/\/+$/, '') || '/'
  const r = ROTAS_BONUS.find(({ prefixo }) => p === prefixo || p.startsWith(prefixo + '/'))
  return r ? r.bonus : null
}

// Lista de chaves válidas, sem repetir, na ordem fixa. Qualquer outra coisa
// (coluna ausente, nulo, formato estranho) vira lista vazia.
export function normalizarBonus(lista) {
  if (!Array.isArray(lista)) return []
  return BONUS_CHAVES.filter((k) => lista.includes(k))
}

// Lê a lista da linha de conta_atual(). Sem a coluna bonus_ativos (front no
// ar antes da 077, ou a 077 desfeita): vazia.
export function bonusDaConta(linha) {
  return normalizarBonus(linha?.bonus_ativos)
}

// O que a tela de um bônus mostra.
//   ativos: lista conhecida, ou null quando a conta não pôde ser lida (aí
//           não bloqueia, como o plano: quem garante é o servidor).
//   'livre' : mostra a tela
//   'ativar': cartão com o botão (master)
//   'admin' : cartão com o caminho do Admin (prolu_admin)
//   'pedir' : cartão pedindo ao responsável (gestor e comum)
export function situacaoAtivacao({ bonus, ativos, role }) {
  if (!bonus || !Array.isArray(ativos) || ativos.includes(bonus)) return 'livre'
  if (role === 'master') return 'ativar'
  if (role === 'prolu_admin') return 'admin'
  return 'pedir'
}

// Marca "ativar" no menu: só para o master, item de bônus não ativado.
export function marcaAtivarNoMenu({ bonus, ativos, role }) {
  return situacaoAtivacao({ bonus, ativos, role }) === 'ativar'
}

export function contarAtivos(ativos) {
  return normalizarBonus(ativos).length
}

// Cartão "Seus bônus" no Início: só o master, enquanto faltar algum.
export function mostrarCartaoBonus({ role, ativos }) {
  return role === 'master' && Array.isArray(ativos) && contarAtivos(ativos) < BONUS_CHAVES.length
}

// Cartão do Prolu 30 no Início: quem acessa /prolu-30, escritório sem o
// Prolu 30 ativo, plano starter ou pro.
export function mostrarCartaoProlu30({ acessoProlu30, plano, prolu30Ativo }) {
  return !!acessoProlu30 && !prolu30Ativo && (plano === 'starter' || plano === 'pro')
}

// Depois de concluir o perfil: escritório novo vai para as boas-vindas;
// convite (escritório que já existe) e cadastro já feito seguem o fluxo de
// sempre (null = não navegar).
export function destinoPosPerfil(resultado) {
  if (!resultado) return null
  return resultado.convite === false && resultado.jaExistia === false ? '/boas-vindas' : null
}
