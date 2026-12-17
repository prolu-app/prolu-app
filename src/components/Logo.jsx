// Logo oficial do Prolu App. Os arquivos ficam em public/brand/ (servidos
// pelo próprio app, sem depender do site):
//   positivo  fundo branco ou claro           prolu-app-logo.png      570 x 401
//   negativo  fundo preto ou escuro           prolu-app-logo-neg.png  570 x 401
//   icone     espaço pequeno, menu recolhido  prolu-app-icon.png      200 x 200
// Largura e altura vão no <img> (sem deslocamento ao carregar); a largura sai
// da altura pela proporção do arquivo. Classe prolu-logo: display block sem
// especificidade (index.css), então o CSS de cada tela continua mandando.
// Testado em scripts/testar_marca.mjs.

export const LOGO_ARQUIVOS = {
  positivo: { src: '/brand/prolu-app-logo.png', largura: 570, altura: 401 },
  negativo: { src: '/brand/prolu-app-logo-neg.png', largura: 570, altura: 401 },
  icone: { src: '/brand/prolu-app-icon.png', largura: 200, altura: 200 },
}

// decorativo: o logo está ao lado de um texto que já diz "Prolu" (selo da
// Minha Página): alt vazio, para o leitor de tela não repetir.
export default function Logo({ variante = 'positivo', altura = 56, className, decorativo = false, ...resto }) {
  const arq = LOGO_ARQUIVOS[variante] || LOGO_ARQUIVOS.positivo
  const largura = Math.round((altura * arq.largura) / arq.altura)
  return (
    <img
      src={arq.src}
      width={largura}
      height={altura}
      alt={decorativo ? '' : 'Prolu App'}
      className={className ? `prolu-logo ${className}` : 'prolu-logo'}
      decoding="async"
      {...resto}
    />
  )
}
