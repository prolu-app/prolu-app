// Prolu 30: TODOS os textos da tela /prolu-30 (apresentação e lista de
// ações), da chamada nas vitrines e do Admin. Um lugar só para revisar.
//
// Prolu 30 não é plano: o prolu_admin ativa por escritório (migration_075).
// Regras de texto: sem travessão, frases curtas, sem "não é X, é Y". Sem
// garantia, depoimento, número de vagas ou promessa de resultado.
//
// Próxima turma, preço e WhatsApp NÃO ficam aqui: vêm da vitrine
// (tabela prolu30_vitrine, migration_076), editada em Admin → Vitrine do
// Prolu 30. Vazio na vitrine = a página esconde aquele elemento.

// Página de apresentação (escritório sem o Prolu 30 ativo)
export const PROLU30_APRESENTACAO = {
  selo: 'Prolu 30',
  titulo: 'Mais pedidos de orçamento. Mais projetos fechados.',
  subtitulo: '30 dias para implementar uma estrutura comercial no seu escritório.',
  paragrafo: 'Em 30 dias você sai com o processo de atendimento, o roteiro de reunião, a proposta, a precificação, o perfil do Instagram e o conteúdo de atração prontos e funcionando.',
  turma: (quando) => `Próxima turma: ${quando}`,
  botao: 'Quero participar',
  compraRotulo: 'Participar do Prolu 30',
}

// Mensagem pronta do WhatsApp (número da vitrine); null sem número (sem botão)
export function linkWhatsappProlu30({ escritorio, numero } = {}) {
  const n = String(numero || '').replace(/\D/g, '')
  if (!n) return null
  const partes = ['Olá! Quero participar do Prolu 30.']
  if (escritorio) partes.push(`Escritório: ${escritorio}`)
  partes.push('Origem: tela prolu 30')
  return `https://wa.me/${n}?text=${encodeURIComponent(partes.join('\n'))}`
}

// Tela com o Prolu 30 ativo (lista de ações)
export const PROLU30_LISTA = {
  titulo: 'Prolu 30',
  subtitulo: 'As ações do programa, para você marcar o que já fez.',
  carregando: 'Carregando suas ações…',
  erroCarregar: 'Não foi possível carregar o Prolu 30',
  progressoSub: 'Cada ação concluída é um passo do programa.',
}

// Chamada secundária nas vitrines do Painel Comercial e dos Indicadores
// (components/BloqueioPlano.jsx), só para quem ainda não tem o Prolu 30
export const PROLU30_VITRINE = {
  recursos: ['painel_comercial', 'indicadores'],
  link: 'Ou entre no Prolu 30',
}

// Admin
export const PROLU30_ADMIN = {
  secao: 'Prolu 30',
  naoAtivado: 'Não ativado',
  ativo: 'Ativo',
  desativado: 'Desativado',
  turmaRotulo: 'Turma (opcional)',
  turmaExemplo: 'Ex.: 2027-01',
  turmaAjuda: 'Anotação interna, só deste escritório. A "Próxima turma" que aparece na página de venda fica em Vitrine do Prolu 30.',
  ativar: 'Ativar',
  reativar: 'Reativar',
  desativar: 'Desativar',
  confirmarAtivarTitulo: (nome) => `Ativar o Prolu 30 de ${nome}?`,
  confirmarAtivarPrimeira: 'O master e o gestor passam a ver a tela Prolu 30 com a lista de ações. Nesta primeira ativação, o escritório recebe uma cópia das Tarefas do Prolu 30 como estão agora.',
  confirmarReativar: 'O master e o gestor voltam a ver a tela Prolu 30, com as ações que o escritório já tinha. Nada é copiado de novo.',
  semTarefas: 'Ainda sem as tarefas: o modelo estava vazio na ativação.',
  copiar: 'Copiar as tarefas',
  confirmarCopiarTitulo: (nome) => `Copiar as Tarefas do Prolu 30 para ${nome}?`,
  confirmarCopiar: 'O escritório recebe uma cópia das Tarefas do Prolu 30 como estão agora. A data de ativação e a turma não mudam.',
  modeloVazio: (nome) => `Prolu 30 ativo para ${nome}, ainda sem tarefas: o modelo está vazio. Salve as Tarefas do Prolu 30 e use "Copiar as tarefas".`,
  confirmarDesativarTitulo: (nome) => `Desativar o Prolu 30 de ${nome}?`,
  confirmarDesativar: 'A tela Prolu 30 volta a mostrar a apresentação do programa. As ações do escritório ficam guardadas e voltam se você ativar de novo.',
  tarefasTitulo: 'Tarefas do Prolu 30',
  tarefasDescricao: 'Tags e ações que cada escritório recebe quando o Prolu 30 é ativado.',
  tarefasAviso: 'As alterações valem para as próximas ativações. Escritórios que já receberam as tarefas não são alterados.',
  tarefasVazio: 'Nenhuma ação. Um escritório ativado agora começa com a lista vazia e recebe as tarefas quando você salvar o modelo e usar "Copiar as tarefas" no escritório.',
  tarefasEscritorios: (n) => `${n} ${n === 1 ? 'escritório com o Prolu 30 ativo' : 'escritórios com o Prolu 30 ativo'}`,
  tarefasSalvo: 'Tarefas do Prolu 30 salvas',
  tarefasSairTexto: 'Você tem alterações nas Tarefas do Prolu 30 que ainda não foram salvas.',
  tarefasErro: 'Não foi possível carregar as tarefas. Confira se a migration 075 foi rodada e recarregue a página.',
}

// Admin → Vitrine do Prolu 30 (migration_076): o que a página de
// apresentação mostra perto do botão. Vazio = some da página.
export const PROLU30_VITRINE_ADMIN = {
  titulo: 'Vitrine do Prolu 30',
  descricao: 'Próxima turma, preço e WhatsApp da página de apresentação, para quem ainda não está no Prolu 30.',
  turmaRotulo: 'Próxima turma',
  turmaAjuda: 'Aparece na página de apresentação, perto do botão. Vazio esconde a linha.',
  turmaExemplo: 'Ex.: 15/01',
  precoRotulo: 'Preço',
  precoAjuda: 'Texto livre, como aparece na página. Vazio esconde o preço.',
  precoExemplo: 'Ex.: R$ 997,00',
  whatsRotulo: 'WhatsApp do Prolu 30',
  whatsAjuda: 'Só números, com DDI e DDD. Pode colar com espaços ou traços. Vazio esconde o botão.',
  whatsExemplo: 'Ex.: 5543991115017',
  whatsInvalido: 'WhatsApp: use de 10 a 15 números, com DDI e DDD.',
  previaTitulo: 'Prévia',
  previaSemPreco: 'Sem preço',
  previaSemTurma: 'Sem próxima turma',
  previaBotao: (visivel) => (visivel ? 'Botão "Quero participar" visível' : 'Sem WhatsApp: botão escondido'),
  salvar: 'Salvar',
  salvo: 'Vitrine salva',
  ultimaEdicao: (quando, quem) => `Última edição: ${quando}${quem ? ` por ${quem}` : ''}`,
  erroCarregar: 'Não foi possível carregar a vitrine. Confira se a migration 076 foi rodada e recarregue a página.',
  erroSalvar: 'Não foi possível salvar a vitrine',
  sairTexto: 'Você tem alterações na Vitrine do Prolu 30 que ainda não foram salvas.',
}
