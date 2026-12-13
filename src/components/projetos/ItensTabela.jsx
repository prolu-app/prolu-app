import { Fragment, useEffect, useRef, useState } from 'react'
import { IconPlus } from '../Icons.jsx'
import ItemLinha, { TextoEmLinha } from './ItemLinha.jsx'
import { NIVEL_ROTULO, permissoesItem, progressoDoGrupo } from '../../utils/projetos.js'
import './ItensTabela.css'

// Tabela de itens em árvore, dentro de um quadro próprio:
//   colunas: [círculo] Nome | Responsável | Status | Prazo | Horas (trab. / est.) | ⋯
//   etapa (nível 1) = linha de grupo, recolhível, aberta por padrão
//   tarefa (nível 2) = expande para mostrar as subtarefas (fechada por padrão)
//   "+ Tarefa" / "+ Subtarefa" no fim de cada grupo, criando na própria linha
// Carregando, erro e vazio aparecem dentro do mesmo quadro.
//
//   raizes: nós de montarArvore (com .filhos) a mostrar no primeiro nível
//   novaRaiz: { parentId, nivel } para o "+" do fim da tabela (null = sem)
//   hrefItem(id): endereço da página do item
//   acoes: { atualizar(id, campos), criar(parentId, nome), excluir(id), mover(id, dir) }
//   variante: 'cartao' (página do projeto: cartão branco com sombra, como o
//     Financeiro) | 'embutida' (página do item, que já é um cartão: só borda
//     fina, cabeçalho cinza bem claro)
export default function ItensTabela({
  raizes, itens, perm, hoje, pessoas, horas, hrefItem, acoes,
  estado = 'pronto', onTentarDeNovo, novaRaiz, vazio, rotulo, variante = 'cartao',
}) {
  const [recolhidos, setRecolhidos] = useState(() => new Set())   // etapas fechadas
  const [expandidos, setExpandidos] = useState(() => new Set())   // tarefas abertas
  const [novoEm, setNovoEm] = useState(null)                       // id do pai | 'raiz'
  const alternar = (set, id) => set(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  function abrirNovo(no) {
    if (no.nivel === 1) setRecolhidos(s => { const n = new Set(s); n.delete(no.id); return n })
    else setExpandidos(s => new Set(s).add(no.id))
    setNovoEm(no.id)
  }

  function linhas(lista, profundidade, irmaosVisiveis = lista) {
    return lista.map((no, i) => {
      const pi = permissoesItem(perm, no.nivel)
      const grupo = no.nivel === 1
      const aberto = grupo ? !recolhidos.has(no.id) : expandidos.has(no.id)
      const temFilhos = no.filhos.length > 0
      const expansivel = no.nivel < 3 && (grupo || temFilhos || novoEm === no.id)
      const mostrarFilhos = no.nivel < 3 && aberto && (temFilhos || novoEm === no.id || (grupo && pi.criarFilho))
      const nFilhos = no.filhos.length
      const filhoRotulo = NIVEL_ROTULO[no.nivel + 1]
      return (
        <Fragment key={no.id}>
          <ItemLinha
            item={no}
            href={hrefItem(no.id)}
            profundidade={profundidade}
            horas={horas.get(no.id)}
            pi={pi}
            hoje={hoje}
            pessoas={pessoas}
            itens={itens}
            expansivel={expansivel}
            expandido={aberto}
            onAlternar={() => alternar(grupo ? setRecolhidos : setExpandidos, no.id)}
            grupo={grupo}
            contagem={grupo ? `${nFilhos} ${nFilhos === 1 ? 'tarefa' : 'tarefas'}` : undefined}
            progresso={grupo ? progressoDoGrupo(itens, no.id, hoje) : undefined}
            podeSubir={i > 0}
            podeDescer={i < irmaosVisiveis.length - 1}
            acoes={{
              atualizar: (campos) => acoes.atualizar(no.id, campos),
              excluir: () => acoes.excluir(no.id),
              mover: (direcao) => acoes.mover(no.id, direcao),
              adicionarFilho: no.nivel < 3 ? () => abrirNovo(no) : null,
            }}
          />
          {mostrarFilhos && (
            <>
              {linhas(no.filhos, profundidade + 1)}
              {pi.criarFilho && (
                <LinhaNova
                  key={`novo-${no.id}`}
                  nivel={no.nivel + 1}
                  profundidade={profundidade + 1}
                  ativo={novoEm === no.id}
                  onAbrir={() => setNovoEm(no.id)}
                  onFechar={() => setNovoEm(null)}
                  onCriar={(nome) => acoes.criar(no.id, nome)}
                  rotulo={filhoRotulo}
                />
              )}
            </>
          )}
        </Fragment>
      )
    })
  }

  const corpo = estado === 'carregando'
    ? <LinhaAviso>Carregando…</LinhaAviso>
    : estado === 'erro'
      ? (
        <LinhaAviso>
          <span>Não foi possível carregar os itens.</span>
          {onTentarDeNovo && <button type="button" className="pj-link pj-tentar" onClick={onTentarDeNovo}>Tentar de novo</button>}
        </LinhaAviso>
      )
      : (
        <>
          {raizes.length === 0 && novoEm !== 'raiz' && vazio && (
            <LinhaAviso>
              <span className="pj-tb-vazio-titulo">{vazio.titulo}</span>
              {vazio.texto && <span>{vazio.texto}</span>}
            </LinhaAviso>
          )}
          {linhas(raizes, 0)}
          {novaRaiz && (
            <LinhaNova
              nivel={novaRaiz.nivel}
              profundidade={0}
              ativo={novoEm === 'raiz'}
              onAbrir={() => setNovoEm('raiz')}
              onFechar={() => setNovoEm(null)}
              onCriar={(nome) => acoes.criar(novaRaiz.parentId, nome)}
              rotulo={NIVEL_ROTULO[novaRaiz.nivel]}
              destaque
            />
          )}
        </>
      )

  return (
    <div className={`pj-tb-quadro pj-tb-${variante === 'embutida' ? 'embutida' : 'cartao'}`}>
      <div className="pj-tb-rolagem">
        <div role="table" className="pj-tb" aria-label={rotulo} aria-busy={estado === 'carregando' || undefined}>
          <div role="rowgroup" className="pj-tb-cab">
            <div role="row" className="pj-tr pj-tr-cab">
              <div role="columnheader" className="pj-th pj-td-nome">Nome</div>
              <div role="columnheader" className="pj-th pj-td-resp">Responsável</div>
              <div role="columnheader" className="pj-th pj-td-status">Status</div>
              <div role="columnheader" className="pj-th pj-td-prazo">Prazo</div>
              <div role="columnheader" className="pj-th pj-td-horas"><span title="Horas trabalhadas / estimadas">Horas <span className="pj-th-sub">trab. / est.</span></span></div>
              <div role="columnheader" className="pj-th pj-td-acoes"><span className="pj-sr">Ações</span></div>
            </div>
          </div>
          <div role="rowgroup" className="pj-tb-corpo">{corpo}</div>
        </div>
      </div>
    </div>
  )
}

function LinhaAviso({ children }) {
  return (
    <div role="row" className="pj-tr pj-tr-aviso">
      <div role="cell" className="pj-td pj-td-aviso">{children}</div>
    </div>
  )
}

// "+ Tarefa": vira um campo na mesma linha; Enter cria e deixa o campo
// aberto para a próxima, Esc fecha.
function LinhaNova({ nivel, profundidade, ativo, onAbrir, onFechar, onCriar, rotulo, destaque = false }) {
  const botaoRef = useRef(null)
  const [voltarFoco, setVoltarFoco] = useState(false)
  useEffect(() => {
    if (!ativo && voltarFoco) { botaoRef.current?.focus(); setVoltarFoco(false) }
  }, [ativo, voltarFoco])

  return (
    <div role="row" className={`pj-tr pj-tr-novo${destaque ? ' pj-tr-novo-raiz' : ''}${nivel === 3 && profundidade > 0 ? ' pj-tr-guia' : ''}`}
      style={{ '--pj-recuo': profundidade }}>
      <div role="cell" className="pj-td pj-td-nome pj-td-novo">
        {ativo ? (
          <>
            <span className="pj-circulo pj-circulo-fantasma" aria-hidden="true"><span className="pj-circulo-marca" /></span>
            <TextoEmLinha
              manterAberto
              ariaLabel={`Nome da nova ${rotulo.toLowerCase()}`}
              placeholder={`Nome da ${rotulo.toLowerCase()} e Enter`}
              onFechar={({ foco }) => { if (foco) setVoltarFoco(true); onFechar() }}
              onSalvar={async (nome) => !!(await onCriar(nome))}
              className="pj-nome"
            />
          </>
        ) : (
          <button ref={botaoRef} type="button" className="pj-add-linha" onClick={onAbrir}>
            <IconPlus /> {rotulo}
          </button>
        )}
      </div>
    </div>
  )
}
