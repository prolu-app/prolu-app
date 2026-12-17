// Textos de /termos e /privacidade (src/screens/Legal.jsx). Só texto: para
// atualizar, troque as seções, a data e, se o conteúdo mudar de fato, a
// versão. A versão é gravada no cadastro (aceite dos termos, migration_072:
// usuario_contato.termos_versao), então quem aceitou uma versão antiga fica
// registrado com ela.
//
// secoes: [{ titulo, conteudo: [bloco, ...] }]
//   bloco = 'texto do parágrafo'  ou  { lista: ['item', 'item', ...] }
// Sem travessão nos textos.

export const TERMOS_VERSAO = '2026-12'

// AAAA-MM-DD (a página mostra "16 de dezembro de 2026")
export const LEGAL_ATUALIZADO_EM = '2026-12-16'

export const TERMOS = {
  titulo: 'Termos de Uso',
  versao: TERMOS_VERSAO,
  atualizadoEm: LEGAL_ATUALIZADO_EM,
  secoes: [
    {
      titulo: '1. Quem somos',
      conteudo: [
        'O Prolu App é oferecido pela ATBVN Educação e Tecnologia Ltda, nome fantasia Prolu, CNPJ 55.590.807/0001-13, com sede em Londrina, PR. Contato: contato@prolu.com.br.',
      ],
    },
    {
      titulo: '2. O que é o Prolu App',
      conteudo: [
        'É um aplicativo web para escritórios de arquitetura e design, com ferramentas de gestão comercial (CRM, formulários, página de links, precificação, valor-hora, indicadores e gestão de projetos, conforme o plano contratado) e conteúdos de treinamento.',
      ],
    },
    {
      titulo: '3. Aceite e conta',
      conteudo: [
        'Ao criar a conta, você declara que leu e concorda com estes Termos e com a Política de Privacidade. Você deve ter capacidade para contratar e fornecer informações verdadeiras e atualizadas. Você é responsável pela segurança da sua senha e por tudo o que acontece na sua conta e na conta do seu escritório. Avise-nos se suspeitar de uso indevido.',
      ],
    },
    {
      titulo: '4. Planos',
      conteudo: [
        'O plano Starter é gratuito e tem limites de uso informados no próprio app. Os planos pagos, seus preços e condições são informados no app ou combinados diretamente com a Prolu. Podemos alterar recursos e limites de cada plano, com aviso prévio razoável quando a mudança prejudicar quem já usa.',
      ],
    },
    {
      titulo: '5. Uso permitido',
      conteudo: [
        'Você se compromete a usar o app de forma lícita. É proibido:',
        {
          lista: [
            'usar o app para enviar spam, golpes ou conteúdo ilegal, ofensivo ou que viole direitos de terceiros;',
            'inserir dados pessoais de terceiros sem base legal para isso;',
            'tentar burlar limites, acessar dados de outros escritórios ou testar falhas de segurança sem autorização;',
            'copiar, revender, descompilar ou fazer engenharia reversa do app.',
          ],
        },
      ],
    },
    {
      titulo: '6. Seu conteúdo e os dados dos seus clientes',
      conteudo: [
        'Tudo o que você cadastra (contatos, propostas, projetos, páginas, formulários e arquivos) continua sendo seu. Você nos autoriza a armazenar e processar esse conteúdo apenas para fornecer o app. Em relação aos dados pessoais dos seus clientes e contatos, o escritório é o controlador e a Prolu atua como operadora, conforme a Política de Privacidade. Você é responsável por ter base legal para coletá-los e por informar essas pessoas, inclusive nas páginas e formulários públicos que você publicar.',
      ],
    },
    {
      titulo: '7. Propriedade intelectual',
      conteudo: [
        'O app, a marca Prolu, o método Prolu, os cursos, aulas e demais materiais pertencem à Prolu. Você recebe uma licença pessoal, limitada, não exclusiva e revogável para usá-los enquanto tiver conta ativa. É proibido reproduzir, distribuir ou revender os conteúdos sem autorização por escrito.',
      ],
    },
    {
      titulo: '8. Comunicações',
      conteudo: [
        'Podemos enviar e-mails e mensagens de WhatsApp sobre a sua conta, segurança, novidades do app e serviços da Prolu, inclusive ofertas. Você pode pedir para parar de receber comunicações comerciais a qualquer momento, pelo contato@prolu.com.br ou respondendo à própria mensagem. Mensagens essenciais sobre a conta e a segurança continuam sendo enviadas.',
      ],
    },
    {
      titulo: '9. Disponibilidade e mudanças no app',
      conteudo: [
        'Trabalhamos para manter o app disponível, mas não garantimos funcionamento ininterrupto nem ausência de erros. Podemos atualizar, alterar ou descontinuar funcionalidades.',
      ],
    },
    {
      titulo: '10. Suspensão e encerramento',
      conteudo: [
        'Você pode parar de usar o app e pedir o encerramento da conta quando quiser. Podemos suspender ou encerrar contas que violem estes Termos, que usem o app de forma abusiva ou, nos planos pagos, que estejam inadimplentes. Na suspensão, o acesso fica bloqueado e os dados não são apagados de imediato. A exclusão definitiva segue a Política de Privacidade.',
      ],
    },
    {
      titulo: '11. Limitação de responsabilidade',
      conteudo: [
        'O app e os treinamentos são ferramentas de apoio à gestão e não substituem orientação contábil, jurídica, fiscal ou profissional. Não garantimos resultados específicos, como aumento de faturamento ou de fechamentos. Na medida permitida pela lei, a responsabilidade da Prolu se limita a danos diretos comprovados e, no plano gratuito, não há indenização por perdas indiretas, lucros cessantes ou perda de dados decorrentes de fatores fora do nosso controle. Isso não afasta direitos previstos em lei que não possam ser limitados.',
      ],
    },
    {
      titulo: '12. Alterações destes Termos',
      conteudo: [
        'Podemos atualizar estes Termos. Quando a mudança for relevante, avisaremos por e-mail ou no app. Continuar usando o app depois do aviso significa que você concorda com a nova versão.',
      ],
    },
    {
      titulo: '13. Lei aplicável e foro',
      conteudo: [
        'Estes Termos são regidos pelas leis do Brasil. Fica eleito o foro da comarca de Londrina, PR, ressalvado o foro previsto em lei para relações de consumo, quando aplicável.',
      ],
    },
  ],
}

export const PRIVACIDADE = {
  titulo: 'Política de Privacidade',
  versao: TERMOS_VERSAO,
  atualizadoEm: LEGAL_ATUALIZADO_EM,
  secoes: [
    {
      titulo: '1. Quem é o controlador',
      conteudo: [
        'A ATBVN Educação e Tecnologia Ltda (Prolu), CNPJ 55.590.807/0001-13, com sede em Londrina, PR, é a controladora dos dados pessoais tratados para criar e manter a sua conta e para se comunicar com você. Contato sobre privacidade, inclusive para falar com o encarregado: contato@prolu.com.br.',
      ],
    },
    {
      titulo: '2. Quais dados coletamos',
      conteudo: [
        {
          lista: [
            'Dados da conta: nome, e-mail e senha. A senha é guardada de forma protegida pelo serviço de autenticação, e nós não a vemos.',
            'WhatsApp informado no cadastro.',
            'Aceite dos Termos: data e versão.',
            'Origem do cadastro: parâmetros da campanha ou do link de onde você veio (como utm_source) e a página de referência.',
            'Dados do escritório e da equipe: nome do escritório, usuários e papéis.',
            'Conteúdo que você cadastra: contatos e clientes, propostas, valores, precificações, projetos, tarefas, páginas e formulários.',
            'Dados técnicos: endereço IP, navegador, dispositivo e registros de acesso e de erros.',
            'Uso do curso e da Base de Conhecimento: progresso nas aulas.',
          ],
        },
      ],
    },
    {
      titulo: '3. Para que usamos e em que base legal',
      conteudo: [
        {
          lista: [
            'Criar a conta e fornecer o app (execução de contrato).',
            'Segurança, prevenção a fraudes e suporte (legítimo interesse e obrigação legal).',
            'Melhorar o app e medir o uso (legítimo interesse).',
            'Falar com você por e-mail e WhatsApp sobre a sua conta e sobre serviços e ofertas da Prolu (legítimo interesse e, quando exigido, o seu consentimento dado no cadastro).',
            'Cumprir obrigações legais e exercer direitos em processos (obrigação legal e exercício regular de direitos).',
          ],
        },
      ],
    },
    {
      titulo: '4. Com quem compartilhamos',
      conteudo: [
        'Usamos prestadores que tratam dados em nosso nome, como:',
        {
          lista: [
            'Supabase: banco de dados, autenticação e arquivos;',
            'Vercel: hospedagem do app;',
            'Resend: envio de e-mails;',
            'Meta (WhatsApp Business): envio de mensagens de WhatsApp.',
          ],
        },
        'Esses prestadores podem armazenar dados em servidores fora do Brasil. Nesses casos, adotamos as salvaguardas previstas na LGPD. Também podemos compartilhar dados por determinação legal ou de autoridade competente. Não vendemos seus dados pessoais. Se passarmos a usar ferramentas de medição de anúncios, atualizaremos esta Política.',
      ],
    },
    {
      titulo: '5. Dados dos seus clientes e contatos',
      conteudo: [
        'Os dados pessoais que o seu escritório cadastra no app (leads, clientes, formulários recebidos) são tratados por nós como operadora, seguindo as instruções do escritório, que é o controlador desses dados. Pedidos de titulares sobre esses dados devem ser feitos ao escritório.',
      ],
    },
    {
      titulo: '6. Por quanto tempo guardamos',
      conteudo: [
        'Mantemos os dados enquanto a conta estiver ativa e pelo tempo necessário para cumprir obrigações legais e defender direitos. Depois do encerramento, os dados são excluídos ou anonimizados, salvo obrigação legal de guarda. Você pode pedir a exclusão pelo contato@prolu.com.br.',
      ],
    },
    {
      titulo: '7. Seus direitos',
      conteudo: [
        'Nos termos da LGPD, você pode pedir: confirmação de que tratamos seus dados, acesso, correção, anonimização, bloqueio ou eliminação de dados desnecessários, portabilidade, informação sobre compartilhamentos, e a revogação do consentimento. Escreva para contato@prolu.com.br. Se não ficar satisfeito, você pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).',
      ],
    },
    {
      titulo: '8. Segurança',
      conteudo: [
        'Adotamos medidas técnicas e organizacionais para proteger os dados, como criptografia na transmissão, controle de acesso por escritório e por papel e separação dos dados de cada escritório. Nenhum sistema é totalmente seguro, mas agimos para reduzir riscos e, em caso de incidente relevante, comunicaremos as pessoas e a ANPD quando a lei exigir.',
      ],
    },
    {
      titulo: '9. Cookies e armazenamento no navegador',
      conteudo: [
        'Usamos apenas o que é necessário para manter você conectado e o app funcionando. Hoje não usamos cookies de publicidade no app.',
      ],
    },
    {
      titulo: '10. Menores de idade',
      conteudo: [
        'O Prolu App é voltado a profissionais e não é destinado a menores de 18 anos.',
      ],
    },
    {
      titulo: '11. Alterações desta Política',
      conteudo: [
        'Podemos atualizar esta Política. Mudanças relevantes serão informadas por e-mail ou no app, e a data de atualização aparece no topo desta página.',
      ],
    },
  ],
}
