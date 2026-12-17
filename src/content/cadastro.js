// Textos de marca da tela /cadastro (src/screens/Onboarding.jsx). Edite aqui,
// sem mexer na tela. Sem travessão nos textos.
//
// beneficios[].icone: 'pagina' | 'crm' | 'treino' (desenho escolhido na tela)

export const CADASTRO_TEXTOS = {
  titulo: 'Crie sua conta grátis',
  subtitulo: 'Ferramentas e treinamentos gratuitos para receber mais pedidos de orçamento e fechar mais projetos.',
  listaTitulo: 'O que você ganha ao criar a conta',
  beneficios: [
    {
      icone: 'pagina',
      titulo: 'Minha Página e formulário',
      texto: 'Receba pedidos de projeto completos, com aviso no seu WhatsApp.',
    },
    {
      icone: 'crm',
      titulo: 'CRM e Precificação',
      texto: 'Organize os pedidos e calcule a sua hora para não pagar para trabalhar.',
    },
    {
      icone: 'treino',
      titulo: 'Treinamentos gratuitos',
      texto: 'Como fechar mais projetos sem baixar o preço e como atrair os pedidos que você quer fazer.',
    },
  ],
  // celular: o painel vira um bloco curto (título + esta linha)
  resumoCelular: 'Minha Página e formulário, CRM e Precificação e treinamentos gratuitos.',
  gratis: 'Grátis. Sem cartão de crédito.',
  // cartão do formulário
  formTitulo: 'Seus dados',
  whatsappApoio: 'Usamos seu WhatsApp para falar sobre a sua conta e sobre o Prolu. Você pode pedir para parar a qualquer momento.',
  botao: 'Criar conta',
  rodapePergunta: 'Já tem conta?',
  rodapeLink: 'Entrar',
}

// Senha: /recuperar-senha, /redefinir-senha e o aviso de link vencido no
// /entrar. Sem travessão.
export const SENHA_TEXTOS = {
  esqueci: 'Esqueci a senha',
  recuperarTitulo: 'Esqueci a senha',
  recuperarSub: 'Informe o e-mail da sua conta. Vamos enviar um link para você criar uma nova senha.',
  recuperarBotao: 'Enviar link',
  recuperarEspera: (s) => `Enviar de novo em ${s} s`,
  // sempre a mesma, exista a conta ou não
  recuperarEnviado: 'Se esse e-mail tiver conta, enviamos um link para criar uma nova senha. Olhe também a caixa de spam.',
  recuperarErro: 'Não foi possível enviar agora. Tente de novo em alguns minutos.',
  voltarEntrar: 'Voltar para entrar',
  redefinirTitulo: 'Crie uma nova senha',
  redefinirSub: 'Escolha a nova senha da sua conta.',
  redefinirBotao: 'Salvar nova senha',
  redefinirSucesso: 'Senha alterada',
  redefinirMesmaSenha: 'A nova senha precisa ser diferente da senha atual.',
  redefinirFraca: 'Essa senha não foi aceita. Use uma senha mais longa, com letras e números.',
  redefinirErro: 'Não foi possível salvar a nova senha. Tente de novo.',
  redefinirSair: 'Sair sem alterar',
  vencidoTitulo: 'Esse link venceu ou já foi usado',
  vencidoTexto: 'Os links para criar uma nova senha valem por pouco tempo e só podem ser usados uma vez. Peça um novo link.',
  vencidoBotao: 'Pedir novo link',
  // aviso acima do formulário do /entrar
  avisoLinkVencido: "Esse link venceu ou já foi usado. Se você acabou de criar a conta, tente entrar. Se não conseguir, use 'Esqueci a senha'.",
}
