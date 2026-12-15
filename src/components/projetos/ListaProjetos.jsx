import { Link } from 'react-router-dom'
import { IconAlert, IconChevronRight } from '../Icons.jsx'
import { SITUACOES, fmtData, textoHorasLista } from '../../utils/projetos.js'

// Lista de projetos em linhas (/projetos), uma coluna só, na mesma família
// visual da tabela de itens. A linha inteira é um link para o projeto.
// Recebe as linhas prontas de linhasListaProjetos (utils/projetos.js): nome,
// cliente, situação, progresso, horas e prazo. NENHUM valor em R$, para
// nenhum papel (valor e margem ficam dentro do projeto, só para o master).
//
// Desktop: colunas Projeto | Situação | Progresso | Horas | Prazo | >.
// Celular: bloco compacto (nome em cima; situação, prazo e progresso embaixo).

function PilulaSituacao({ situacao }) {
  const s = SITUACOES[situacao] || SITUACOES.ativo
  return <span className={`pill pill-${s.cor}`}><span className="dot" />{s.rotulo}</span>
}

const CABECALHO = (
  <div className="pj-pl-cab" aria-hidden="true">
    <span>Projeto</span>
    <span>Situação</span>
    <span>Progresso</span>
    <span>Horas</span>
    <span>Prazo</span>
    <span />
  </div>
)

export default function ListaProjetos({ linhas }) {
  return (
    <div className="pj-pl">
      {CABECALHO}
      <ul className="pj-pl-lista" aria-label="Projetos">
        {linhas.map(l => (
          <li key={l.id}>
            <Link to={`/projetos/${l.id}`} className="pj-pl-linha">
              <span className="pj-pl-nome">
                <span className="pj-pl-nome-texto">{l.nome}</span>
                {l.cliente && <span className="pj-pl-cliente">{l.cliente}</span>}
              </span>
              <span className="pj-pl-meta">
                <span className="pj-pl-sit"><span className="pj-sr">Situação: </span><PilulaSituacao situacao={l.situacao} /></span>
                <span className="pj-pl-prog">
                  <span className="pj-pl-barra" aria-hidden="true"><span style={{ width: `${l.pct}%` }} /></span>
                  <span className="pj-pl-prog-num">
                    {l.total ? <>{l.pct}%<span className="pj-sr"> concluído ({l.concluidos} de {l.total} itens)</span></> : 'Sem itens'}
                  </span>
                  {l.atrasados > 0 && (
                    <span className="pj-pl-atrasados" title={`${l.atrasados} ${l.atrasados === 1 ? 'item atrasado' : 'itens atrasados'}`}>
                      <IconAlert aria-hidden="true" />{l.atrasados}
                      <span className="pj-sr"> {l.atrasados === 1 ? 'atrasado' : 'atrasados'}</span>
                    </span>
                  )}
                </span>
                <span className="pj-pl-horas">
                  <span className="pj-sr">Horas trabalhadas de estimadas: </span>{textoHorasLista(l)}
                </span>
                <span className={`pj-pl-prazo${l.prazoVencido ? ' pj-pl-prazo-vencido' : ''}`}>
                  {l.prazo
                    ? <><span className="pj-pl-prazo-rotulo">Prazo </span>{fmtData(l.prazo)}{l.prazoVencido && <span className="pj-sr"> (vencido)</span>}</>
                    : <span className="pj-pl-vazio">Sem prazo</span>}
                </span>
              </span>
              <IconChevronRight className="pj-pl-seta" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

// carregando: linhas cinza com a mesma altura das de verdade
export function ListaProjetosEsqueleto() {
  return (
    <div className="pj-pl" aria-busy="true">
      {CABECALHO}
      <ul className="pj-pl-lista" aria-hidden="true">
        {[0, 1, 2, 3, 4].map(i => (
          <li key={i}>
            <span className="pj-pl-linha pj-pl-linha-esq">
              <span className="pj-pl-nome">
                <span className="pj-esq pj-esq-nome" style={{ width: `${45 + ((i * 17) % 35)}%` }} />
                <span className="pj-esq pj-pl-esq-cliente" />
              </span>
              <span className="pj-pl-meta">
                <span className="pj-pl-sit"><span className="pj-esq pj-pl-esq-pill" /></span>
                <span className="pj-pl-prog"><span className="pj-esq pj-pl-esq-barra" /></span>
                <span className="pj-pl-horas"><span className="pj-esq pj-pl-esq-curta" /></span>
                <span className="pj-pl-prazo"><span className="pj-esq pj-pl-esq-curta" /></span>
              </span>
              <span />
            </span>
          </li>
        ))}
      </ul>
      <span className="pj-sr" role="status">Carregando projetos…</span>
    </div>
  )
}
