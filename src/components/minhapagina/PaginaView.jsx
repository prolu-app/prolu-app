// Desenho da Minha Página — o mesmo na página pública (prolu.link/<slug>) e na prévia ao
// vivo do editor. Recebe a configuração JÁ normalizada (normalizarPagina) e os
// links no formato da função pagina_publica: { id, tipo, titulo, url,
// slug_formulario, estilo, imagem_url, imagem_modo }.
// Imagem do link (migration_042): "icone" = pequena à esquerda, texto segue
// centralizado; "banner" = largura total no topo e o link vira card.
// Selo "Feito com Prolu" (migration_054): `selo` vem decidido de fora — na
// página pública, pela função pagina_publica (no Starter é sempre true); na
// prévia, pelo plano da conta. Cores fixas, independentes do estilo da página.

import { useEffect } from 'react'
import Logo from '../Logo.jsx'
import {
  carregarFonte, estiloDoBotao, estiloDoFundo, familiaDaFonte, imagemDoLink, raioDoCard, raioDoIcone,
} from '../../utils/paginaConfig.js'
import { ehDominioCurto } from '../../utils/slug.js'
import './PaginaView.css'

const URL_SELO = 'https://prolu.com.br/?utm_source=selo&utm_medium=minha-pagina'

function hrefDoLink(link, slugEscritorio) {
  // no domínio curto sem /e/ (prolu.link/<escritório>/<formulário>); no app, /e/…
  if (link.tipo === 'formulario') return link.slug_formulario ? `${ehDominioCurto() ? '' : '/e'}/${slugEscritorio}/${link.slug_formulario}` : null
  return link.url || null
}

export default function PaginaView({ config, links, slugEscritorio, escritorio, previa = false, selo }) {
  const mostrarSelo = typeof selo === 'boolean' ? selo : config.rodape_prolu
  useEffect(() => { carregarFonte(config.fonte) }, [config.fonte])

  const nome = config.nome_exibicao.trim() || escritorio || ''
  const comImagem = config.fundo_tipo === 'textura' || config.fundo_tipo === 'sombra'
  const visiveis = links.filter(l => l.titulo.trim() && hrefDoLink(l, slugEscritorio))

  return (
    <div
      className={`mp-pagina${comImagem ? ' mp-pagina--imagem' : ''}${previa ? ' mp-pagina--previa' : ''}`}
      style={{ ...estiloDoFundo(config), fontFamily: familiaDaFonte(config.fonte) }}
    >
      <div className="mp-conteudo">
        {config.banner_url && <img className="mp-banner" src={config.banner_url} alt="" />}
        {config.foto_perfil && (
          <img
            className={`mp-foto mp-foto--${config.foto_perfil_formato}${config.banner_url ? ' mp-foto--sobre-banner' : ''}`}
            src={config.foto_perfil} alt={nome}
          />
        )}
        {nome && <h1 className="mp-nome" style={{ color: config.cor_texto }}>{nome}</h1>}
        {config.bio.trim() && <p className="mp-bio" style={{ color: config.cor_texto_bio }}>{config.bio}</p>}

        {visiveis.length > 0 && (
          <nav className="mp-links" aria-label="Links">
            {visiveis.map(l => {
              const externo = l.tipo === 'link' && /^https?:/i.test(l.url)
              const imagem = imagemDoLink(l)
              const card = imagem?.modo === 'banner'
              const estilo = estiloDoBotao(config, l.estilo)
              return (
                <a
                  key={l.id}
                  className={`mp-link${card ? ' mp-link--card' : imagem ? ' mp-link--icone' : ''}`}
                  href={hrefDoLink(l, slugEscritorio)}
                  style={card ? { ...estilo, borderRadius: raioDoCard(config) } : estilo}
                  {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  {...(previa ? { tabIndex: -1, onClick: e => e.preventDefault() } : {})}
                >
                  {card && <img className="mp-link-banner" src={imagem.url} alt="" />}
                  {imagem && !card && <img className="mp-link-icone" src={imagem.url} alt="" style={{ borderRadius: raioDoIcone(config) }} />}
                  <span className="mp-link-texto">{l.titulo}</span>
                </a>
              )
            })}
          </nav>
        )}

        {mostrarSelo && (
          <div className="mp-selo-wrap">
            <a className="mp-selo" href={URL_SELO} target="_blank" rel="noopener"
              {...(previa ? { tabIndex: -1, onClick: e => e.preventDefault() } : {})}>
              <Logo variante="icone" altura={20} decorativo />
              Feito com Prolu
            </a>
          </div>
        )}
      </div>
    </div>
  )
}
