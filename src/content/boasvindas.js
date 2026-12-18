// Textos da ativação dos bônus do cadastro (migration_077): tela de
// boas-vindas, cartão de ativação nas telas, menu, Início e Admin.
// Tudo aqui é visto só dentro do app (nunca nas páginas públicas).

export const BONUS = {
  pagina_formulario: {
    titulo: 'Minha Página e formulário',
    descricao: 'Uma página sua para receber pedidos de orçamento, com formulário que chega direto no seu CRM.',
    abrir: '/minha-pagina',
  },
  crm_precificacao: {
    titulo: 'CRM e Precificação',
    descricao: 'Organize seus contatos e calcule quanto cobrar pelo seu projeto.',
    abrir: '/crm',
  },
  treinamentos: {
    titulo: 'Treinamentos gratuitos',
    descricao: 'Aulas para precificar, receber mais pedidos e fechar mais projetos.',
    abrir: '/base-conhecimento',
  },
}

// cartão no lugar da tela de um bônus não ativado
export const BLOQUEIO_ATIVACAO = {
  selo: 'Bônus do cadastro',
  titulo: 'Ative este bônus para usar',
  botao: 'Ativar este bônus',
  ativando: 'Ativando…',
  pedir: 'Peça ao responsável pelo escritório para ativar.',
  admin: 'Ative em Admin, no escritório, com Ativar tudo.',
  erro: 'Não foi possível ativar agora. Tente de novo em instantes.',
  ativado: (titulo) => `${titulo} ativado.`,
}

// marca no menu (só o master vê)
export const MENU_ATIVAR = {
  marca: 'ativar',
  dica: 'Bônus para ativar',
}

export const BOAS_VINDAS = {
  selo: 'Boas-vindas',
  titulo: 'Seus 3 bônus estão prontos para ativar.',
  subtitulo: 'Ative cada um com um clique e comece a usar.',
  // com os 3 ativos (na hora da celebração ou ao abrir a tela já completa)
  tituloFinal: 'Tudo ativado. Seu escritório está pronto para usar.',
  contador: (n, total) => `${n}/${total}`,
  progresso: (n, total) => `${n} de ${total} ativados`,
  comece: 'Comece por aqui',
  ativar: 'Ativar',
  ativando: 'Ativando…',
  ativado: 'Ativado',
  abrir: 'Abrir',
  pedir: BLOQUEIO_ATIVACAO.pedir,
  admin: BLOQUEIO_ATIVACAO.admin,
  irInicio: 'Ir para o início',
  erro: BLOQUEIO_ATIVACAO.erro,
}

export const INICIO_BONUS = {
  titulo: 'Seus bônus',
  texto: (n, total) => `${n} de ${total} ativados. Ative os que faltam para usar no dia a dia.`,
  link: 'Ver bônus',
}

export const INICIO_PROLU30 = {
  titulo: 'Prolu 30',
  texto: 'Programa de 30 dias em grupo para implementar uma estrutura comercial no seu escritório.',
  botao: 'Conhecer o Prolu 30',
}

export const ADMIN_BONUS = {
  titulo: 'Bônus do cadastro',
  ativarTudo: 'Ativar tudo',
  ativando: 'Ativando…',
  todos: 'Os 3 bônus estão ativados.',
  naoAtivado: 'Não ativado',
  ativadoEm: (data, origem) => `Ativado em ${data}, ${origem}`,
  origem: {
    usuario: 'pelo escritório',
    backfill: 'automático (escritório já existia)',
    admin: 'pela Prolu',
  },
  confirmarTitulo: 'Ativar todos os bônus?',
  confirmar: (nome, faltam) => `O escritório ${nome} vai ganhar: ${faltam}. Nada é criado nas telas; o escritório só passa a usar.`,
  feito: (nome) => `Bônus ativados para ${nome}.`,
  erroCarregar: 'Não foi possível carregar os bônus deste escritório.',
  erro: 'Não foi possível ativar os bônus. Tente de novo.',
}
