import { Fragment } from 'react'
import { sanitizarAnotacao } from '../../utils/anotacoes.js'
import './Anotacoes.css'

// Anotação só para leitura (quem não pode editar o item). Monta elementos
// React a partir do JSON limpo — nenhum HTML é injetado (sem
// dangerouslySetInnerHTML); texto é sempre texto. Limpa de novo aqui, mesmo
// que a página já tenha limpado, porque o dado pode ter vindo de fora do app.

function marcar(texto, marks, chave) {
  return (marks || []).reduce((filho, m, i) => {
    const k = `${chave}-${i}`
    switch (m.type) {
      case 'bold': return <strong key={k}>{filho}</strong>
      case 'italic': return <em key={k}>{filho}</em>
      case 'underline': return <u key={k}>{filho}</u>
      case 'link': return <a key={k} href={m.attrs.href} target="_blank" rel="noopener noreferrer nofollow">{filho}</a>
      default: return filho
    }
  }, texto)
}

function inline(nos, chave) {
  return (nos || []).map((n, i) => {
    const k = `${chave}-${i}`
    if (n.type === 'hardBreak') return <br key={k} />
    return <Fragment key={k}>{marcar(n.text, n.marks, k)}</Fragment>
  })
}

function blocos(nos, chave = 'b') {
  return (nos || []).map((n, i) => {
    const k = `${chave}-${i}`
    switch (n.type) {
      case 'paragraph':
        return <p key={k} className={n.attrs?.tamanho === 'pequeno' ? 'pj-nt-pequeno' : undefined}>{n.content ? inline(n.content, k) : <br />}</p>
      case 'heading':
        return <h3 key={k} className="pj-nt-grande">{inline(n.content, k)}</h3>
      case 'bulletList':
        return <ul key={k}>{blocos(n.content, k)}</ul>
      case 'orderedList':
        return <ol key={k} start={n.attrs?.start > 1 ? n.attrs.start : undefined}>{blocos(n.content, k)}</ol>
      case 'listItem':
        return <li key={k}>{blocos(n.content, k)}</li>
      default:
        return null
    }
  })
}

export default function AnotacaoLeitura({ doc, vazio = 'Sem anotações.', className = '' }) {
  const limpo = sanitizarAnotacao(doc)
  if (!limpo) return <p className="pj-nt-vazio">{vazio}</p>
  return <div className={`pj-nt pj-nt-leitura${className ? ` ${className}` : ''}`}>{blocos(limpo.content)}</div>
}
