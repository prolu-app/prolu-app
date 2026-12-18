import { useEffect, useState } from 'react'
import { useConta } from '../contexts/ContaContext.jsx'
import { supabase, supabaseReady } from '../services/supabaseClient.js'
import ListaAcoes from '../components/listaAcoes/ListaAcoes.jsx'
import { PROLU30_APRESENTACAO as T, PROLU30_LISTA, linkWhatsappProlu30 } from '../content/prolu30.js'
import './Prolu30.css'

// /prolu-30 (master e gestor; o papel é conferido na rota, App.jsx).
// Prolu 30 ativo no escritório (migration_075, ativado pelo prolu_admin):
// lista de ações do programa. Sem ativação: apresentação do programa, com
// próxima turma, preço e WhatsApp lidos da vitrine (migration_076).
// Substitui o Plano Prático, que fica em src/desativado/plano-pratico/.
export const PROLU30_TABELAS = { tags: 'prolu30_tags', acoes: 'prolu30_acoes' }

export default function Prolu30() {
  const { prolu30Ativo, conta } = useConta()
  if (prolu30Ativo) return <ListaAcoes tabelas={PROLU30_TABELAS} textos={PROLU30_LISTA} />
  return <Prolu30ComVitrine escritorio={conta?.nome} />
}

// Uma leitura simples da vitrine. null = carregando; {} = sem dados (erro ou
// tabela vazia): a página mostra o texto e esconde preço, turma e botão.
export function useVitrineProlu30() {
  const [vitrine, setVitrine] = useState(null)
  useEffect(() => {
    if (!supabaseReady) { setVitrine({}); return undefined }
    let vivo = true
    supabase.from('prolu30_vitrine').select('proxima_turma, preco_texto, whatsapp').maybeSingle()
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) console.error('[prolu 30] vitrine', error)
        setVitrine(data || {})
      })
    return () => { vivo = false }
  }, [])
  return vitrine
}

function Prolu30ComVitrine({ escritorio }) {
  return <Prolu30Apresentacao escritorio={escritorio} vitrine={useVitrineProlu30()} />
}

// vitrine: { proxima_turma, preco_texto, whatsapp } ou null (carregando).
// Enquanto carrega, o espaço do botão e do bloco de compra fica reservado
// (sem pulo de layout quando os dados chegam).
export function Prolu30Apresentacao({ escritorio, vitrine }) {
  const carregando = vitrine == null
  const preco = String(vitrine?.preco_texto || '').trim()
  const turma = String(vitrine?.proxima_turma || '').trim()
  const link = linkWhatsappProlu30({ escritorio, numero: vitrine?.whatsapp })
  const botao = link && (
    <a className="btn-primary p30-cta" href={link} target="_blank" rel="noopener noreferrer">{T.botao}</a>
  )
  const temCompra = !!(preco || turma || link)

  return (
    <article className="p30" aria-labelledby="p30-titulo">
      <header className="p30-topo">
        <span className="p30-selo">{T.selo}</span>
        <h1 className="p30-titulo" id="p30-titulo">{T.titulo}</h1>
        <p className="p30-sub">{T.subtitulo}</p>
        {carregando ? <span className="p30-reserva-cta" aria-hidden="true" /> : botao}
      </header>

      <section className="p30-secao" aria-label={T.selo}>
        <p className="p30-paragrafo">{T.paragrafo}</p>
      </section>

      {carregando ? (
        <section className="p30-secao p30-compra" aria-busy="true" aria-label={T.compraRotulo}>
          <span className="p30-reserva-compra" aria-hidden="true" />
        </section>
      ) : temCompra && (
        <section className="p30-secao p30-compra" aria-label={T.compraRotulo}>
          {preco && <p className="p30-preco">{preco}</p>}
          {turma && <p className="p30-turma">{T.turma(turma)}</p>}
          {botao}
        </section>
      )}
    </article>
  )
}
