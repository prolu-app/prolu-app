import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useToast } from '../contexts/ToastContext.jsx'
import { supabase, supabaseReady } from '../services/supabaseClient.js'
import { useSomenteLeitura } from '../components/BloqueioPlano.jsx'
import { PageContainer } from '../components/PageHeader.jsx'
import { useEquipe } from '../components/SeletorPessoa.jsx'
import {
  IconBack, IconAlert, IconChevronRight, IconClock, IconPasta, IconCaixaSelecao, IconSubitem,
} from '../components/Icons.jsx'
import ItensTabela from '../components/projetos/ItensTabela.jsx'
import useItensProjeto from '../components/projetos/useItensProjeto.js'
import Atividade from '../components/projetos/Atividade.jsx'
import {
  CampoHoras, CampoPrazo, CampoResponsavel, CampoStatus, CirculoConcluir, ConfirmarExclusao, MenuAcoes, TextoEmLinha,
} from '../components/projetos/ItemLinha.jsx'
import {
  NIVEL_ROTULO, permissoesProjeto, permissoesItem, montarArvore, horasPorItem, caminhoDoItem, rotuloSubir,
  itemAtrasado, passaDoPrazo, fmtData, fmtHoras, hojeSP, progressoDoGrupo,
} from '../utils/projetos.js'
import { SELECT_PROJETO } from './Projetos.jsx'
import '../components/estilosCompartilhados.css'
import './Projetos.css'

// Página de uma etapa, tarefa ou subtarefa (/projetos/:id/itens/:itemId),
// no lugar da antiga gaveta. Caminho (Projeto > Etapa > Tarefa) clicável,
// botão de subir um nível, cabeçalho com os mesmos controles da linha da
// tabela, "Itens dentro" (a mesma ItensTabela) e Atividade (comentários em
// texto rico + histórico automático, migration_067).
// Permissões: a mesma matriz (permissoesProjeto/permissoesItem); o servidor
// confere tudo (RLS e gatilhos da 063, restrições da 065).

export default function ProjetoItem() {
  const { id, itemId } = useParams()
  const navigate = useNavigate()
  const { user, activeEmpresaId, impersonatedEmpresaId } = useAuth()
  const toast = useToast()
  const somenteLeitura = useSomenteLeitura()
  const { pessoas } = useEquipe(activeEmpresaId)
  const { itens, estado: estadoItens, atualizar, criar, excluir, mover } = useItensProjeto(id, toast)

  const [projeto, setProjeto] = useState(null)
  const [estadoProjeto, setEstadoProjeto] = useState('carregando')
  const [renomeando, setRenomeando] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const nomeRef = useRef(null)

  useEffect(() => {
    let vivo = true
    if (!supabaseReady || !id) { setEstadoProjeto('pronto'); return }
    setEstadoProjeto('carregando')
    supabase.from('projetos').select(SELECT_PROJETO).eq('id', id).maybeSingle().then(({ data, error }) => {
      if (!vivo) return
      setProjeto(data || null)
      setEstadoProjeto(error ? 'erro' : 'pronto')
    })
    return () => { vivo = false }
  }, [id, activeEmpresaId])

  // ao trocar de item: sai do modo renomear e sobe a página
  useEffect(() => {
    setRenomeando(false)
    setExcluindo(false)
    document.querySelector('.main')?.scrollTo?.({ top: 0 })
  }, [itemId])

  const perm = permissoesProjeto({
    papel: user?.role,
    arquivado: projeto?.situacao === 'arquivado',
    somenteLeitura,
    outroEscritorio: !!impersonatedEmpresaId,
  })

  const hoje = hojeSP()
  const arvore = useMemo(() => montarArvore(itens), [itens])
  const horas = useMemo(() => horasPorItem(itens), [itens])
  const caminho = useMemo(() => caminhoDoItem(itens, itemId), [itens, itemId])
  const item = caminho[caminho.length - 1] || null
  const pai = caminho.length > 1 ? caminho[caminho.length - 2] : null
  const hrefItem = useCallback((iid) => `/projetos/${id}/itens/${iid}`, [id])
  const acoes = useMemo(() => ({ atualizar, criar, excluir, mover }), [atualizar, criar, excluir, mover])

  // nó do item na árvore (com .filhos) e posição entre os irmãos
  const no = useMemo(() => {
    const achar = (lista) => {
      for (const n of lista) {
        if (n.id === itemId) return n
        const f = achar(n.filhos)
        if (f) return f
      }
      return null
    }
    return achar(arvore)
  }, [arvore, itemId])
  const irmaos = useMemo(() => (item ? itens.filter(i => (i.parent_id || null) === (item.parent_id || null))
    .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || String(a.created_at).localeCompare(String(b.created_at))) : []), [itens, item])
  const pos = item ? irmaos.findIndex(i => i.id === item.id) : -1

  const hrefProjeto = `/projetos/${id}`
  const hrefPai = pai ? hrefItem(pai.id) : hrefProjeto

  // ── estados ──
  if (estadoProjeto === 'carregando' || (estadoItens === 'carregando' && !itens.length)) {
    return <PageContainer className="pj-pagina pj-item-pagina"><p className="pj-vazio">Carregando…</p></PageContainer>
  }
  if (estadoProjeto === 'erro' || estadoItens === 'erro') {
    return (
      <PageContainer className="pj-pagina pj-item-pagina">
        <Link to={hrefProjeto} className="pj-voltar"><IconBack /> Voltar ao projeto</Link>
        <div className="pj-vazio">
          <p className="pj-vazio-titulo">Não foi possível carregar.</p>
          <button type="button" className="btn-cancel pj-vazio-acao" onClick={() => navigate(0)}>Tentar de novo</button>
        </div>
      </PageContainer>
    )
  }
  if (!projeto || !item) {
    return (
      <PageContainer className="pj-pagina pj-item-pagina">
        <Link to={projeto ? hrefProjeto : '/projetos'} className="pj-voltar"><IconBack /> {projeto ? 'Voltar ao projeto' : 'Projetos'}</Link>
        <div className="pj-vazio">
          <p className="pj-vazio-titulo">{projeto ? 'Item não encontrado.' : 'Projeto não encontrado.'}</p>
          <p>Ele pode ter sido excluído{projeto ? '' : ' ou arquivado'}.</p>
        </div>
      </PageContainer>
    )
  }

  const pi = permissoesItem(perm, item.nivel)
  const rotulo = NIVEL_ROTULO[item.nivel]
  const filhoRotulo = NIVEL_ROTULO[item.nivel + 1]
  const h = horas.get(item.id)
  const editaTrab = pi.editarHoras && h.editavel        // folha: quem edita o item
  const editaEst = pi.editarEstimadas && h.editavel     // folha: só o master
  const onde = item.nivel === 1 ? 'nesta etapa' : 'nesta tarefa'
  const prazoPai = pai ? pai.prazo : projeto.prazo_final
  const rotuloPai = pai ? (pai.nivel === 1 ? 'da etapa' : 'da tarefa') : 'do projeto'
  const progresso = item.nivel < 3 ? progressoDoGrupo(itens, item.id, hoje) : null
  const salvar = (campos) => atualizar(item.id, campos)
  // muda quando algo que entra no histórico muda (no item ou nos itens dentro)
  const versaoAtividade = [item.nome, item.status, item.responsavel_id, item.prazo, item.data_inicio,
    item.horas_realizadas, item.horas_estimadas, no?.filhos.map(f => f.id).join(',')].join('|')
  const concluidoEm = item.status === 'concluido' && item.concluido_em
    ? new Date(item.concluido_em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : null

  const menu = [
    pi.renomear && { rotulo: 'Renomear', onClick: () => setRenomeando(true), semFoco: true },
    pi.reordenar && pos > 0 && { rotulo: 'Mover para cima', onClick: () => mover(item.id, -1) },
    pi.reordenar && pos >= 0 && pos < irmaos.length - 1 && { rotulo: 'Mover para baixo', onClick: () => mover(item.id, 1) },
    pi.excluir && { rotulo: `Excluir ${rotulo.toLowerCase()}`, onClick: () => setExcluindo(true), perigo: true, semFoco: true },
  ].filter(Boolean)

  return (
    <PageContainer className="pj-pagina pj-item-pagina">
      {/* caminho */}
      <nav className="pj-caminho" aria-label="Caminho">
        <ol>
          <li><Link to={hrefProjeto} className="pj-caminho-link">{projeto.nome}</Link></li>
          {caminho.map((c, i) => (
            <li key={c.id}>
              <IconChevronRight className="pj-caminho-sep" aria-hidden="true" />
              {i === caminho.length - 1
                ? <span className="pj-caminho-atual" aria-current="page">{c.nome}</span>
                : <Link to={hrefItem(c.id)} className={`pj-caminho-link pj-caminho-n${c.nivel}`}
                  title={`${NIVEL_ROTULO[c.nivel]}: ${c.nome}`}>{c.nome}</Link>}
            </li>
          ))}
        </ol>
      </nav>

      <Link to={hrefPai} className="pj-subir"><IconBack /> {rotuloSubir(item, pai)}</Link>

      {/* folha do item: coluna única (máx. ~960 px) — título com a pílula de
          horas, linha de campos, Itens dentro, Anotações, Atividade */}
      <div className={`pj-item-folha pj-item-n${item.nivel}`}>
        <header className="pj-item-cab">
          <SeloNivel nivel={item.nivel} />
          <div className="pj-item-titulo-linha">
            <CirculoConcluir item={item} editavel={pi.editarCampos} onChange={(status) => salvar({ status })} />
            <h1 className="pj-item-titulo">
              {renomeando ? (
                <TextoEmLinha
                  key={item.id}
                  valorInicial={item.nome}
                  ariaLabel={`Nome da ${rotulo.toLowerCase()}`}
                  className="pj-item-titulo-cx"
                  onSalvar={(nome) => salvar({ nome })}
                  onFechar={({ foco }) => { setRenomeando(false); if (foco) requestAnimationFrame(() => nomeRef.current?.focus()) }}
                />
              ) : pi.renomear ? (
                <button ref={nomeRef} type="button" className="pj-cx pj-cx-editavel pj-item-titulo-cx" onClick={() => setRenomeando(true)}
                  aria-label={`${rotulo} ${item.nome}. Renomear`}>
                  <span className="pj-item-titulo-texto">{item.nome}</span>
                </button>
              ) : (
                <span className="pj-cx pj-cx-leitura pj-item-titulo-cx"><span className="pj-item-titulo-texto">{item.nome}</span></span>
              )}
            </h1>
            <div className="pj-item-titulo-acoes">
              <PilulaHoras h={h} item={item} pi={pi} editaTrab={editaTrab} editaEst={editaEst} onde={onde} salvar={salvar} />
              {menu.length > 0 && <MenuAcoes rotulo={`Ações da ${rotulo.toLowerCase()}`} itens={menu} />}
            </div>
          </div>

          {/* campos numa linha (rótulo ao lado do valor), entre duas linhas finas */}
          <dl className="pj-item-campos">
            <div className="pj-item-campo pj-item-campo-status">
              <dt>Status</dt>
              <dd title={concluidoEm ? `Concluído em ${concluidoEm}` : undefined}>
                <CampoStatus status={item.status} editavel={pi.editarCampos} onChange={(status) => salvar({ status })} />
              </dd>
              {concluidoEm && <dd className="pj-item-concl">Concluído em {concluidoEm}</dd>}
            </div>
            <div className="pj-item-campo">
              <dt>Responsável</dt>
              <dd><CampoResponsavel responsavelId={item.responsavel_id} pessoas={pessoas} editavel={pi.editarCampos}
                onChange={(v) => v !== item.responsavel_id && salvar({ responsavel_id: v })} /></dd>
            </div>
            <div className="pj-item-campo">
              <dt>Início</dt>
              <dd><CampoPrazo item={item} campo="data_inicio" rotulo="Início" editavel={pi.editarCampos} hoje={hoje}
                onChange={(data_inicio) => salvar({ data_inicio })} /></dd>
            </div>
            <div className="pj-item-campo">
              <dt>Prazo</dt>
              <dd><CampoPrazo item={item} editavel={pi.editarCampos} hoje={hoje} onChange={(prazo) => salvar({ prazo })} /></dd>
            </div>
            {/* horas: editadas só no popover da pílula (um lugar só) */}
          </dl>

          {(passaDoPrazo(item, prazoPai) || itemAtrasado(item, hoje) || (projeto.situacao === 'arquivado' && !pi.editarCampos)) && (
            <div className="pj-item-avisos">
              {itemAtrasado(item, hoje) && <span className="pj-chip-atrasado"><IconAlert /> Atrasado</span>}
              {passaDoPrazo(item, prazoPai) && (
                <span className="pj-item-dica pj-item-dica-aviso"><IconAlert /> Passa do prazo {rotuloPai} ({fmtData(prazoPai)})</span>
              )}
              {projeto.situacao === 'arquivado' && !pi.editarCampos && <span className="pj-item-dica">Projeto arquivado: só leitura.</span>}
            </div>
          )}
        </header>

        {/* itens dentro: etapa → "Tarefas", tarefa → "Subtarefas";
            subtarefa não tem itens abaixo, então não mostra a seção */}
        {item.nivel < 3 && no && (
          <section className="pj-item-secao" aria-labelledby="pj-dentro-titulo">
            <div className="pj-secao-topo">
              <h2 className="pj-secao-titulo" id="pj-dentro-titulo">{item.nivel === 1 ? 'Tarefas' : 'Subtarefas'}</h2>
              {progresso.total > 0 && (
                <span className="pj-progresso-num">{progresso.pct}% · {progresso.concluidos} de {progresso.total}</span>
              )}
            </div>
            <ItensTabela
              variante="embutida"
              rotulo={`${item.nivel === 1 ? 'Tarefas' : 'Subtarefas'} de “${item.nome}”`}
              raizes={no.filhos}
              itens={itens}
              perm={perm}
              hoje={hoje}
              pessoas={pessoas}
              horas={horas}
              hrefItem={hrefItem}
              acoes={acoes}
              novaRaiz={pi.criarFilho ? { parentId: item.id, nivel: item.nivel + 1 } : null}
              vazio={{
                titulo: `Nenhuma ${filhoRotulo.toLowerCase()} ainda.`,
                texto: pi.criarFilho ? `Use “+ ${filhoRotulo}” para criar.` : null,
              }}
            />
          </section>
        )}

        {/* Atividade: comentários + histórico (migration_067). Substitui as
            antigas Anotações, que viraram comentários "Anotação anterior". */}
        <Atividade
          key={item.id}
          item={item}
          perm={perm}
          papel={user?.role}
          usuario={user}
          pessoas={pessoas}
          comentar={pi.editarCampos}
          versao={versaoAtividade}
        />
      </div>

      {excluindo && (
        <ConfirmarExclusao
          item={item}
          itens={itens}
          onCancelar={() => setExcluindo(false)}
          onConfirmar={async () => {
            const ok = await excluir(item.id)
            if (ok) navigate(hrefPai, { replace: true })
            return ok
          }}
        />
      )}
    </PageContainer>
  )
}

// Selo do nível acima do título: pílula com fundo tint e texto do mesmo matiz.
const SELO = {
  1: { texto: 'Etapa', Icone: IconPasta },
  2: { texto: 'Tarefa', Icone: IconCaixaSelecao },
  3: { texto: 'Subtarefa', Icone: IconSubitem },
}
function SeloNivel({ nivel }) {
  const s = SELO[nivel]
  if (!s) return null
  return <span className="pj-selo"><s.Icone aria-hidden="true" />{s.texto}</span>
}

// Pílula "4 h de 8 h" (somas) no título; ao clicar, um popover pequeno com
// Trabalhadas, Estimadas e (só master, em item com itens dentro) a
// "Estimativa própria (opcional)". Regras de edição: as da linha da tabela.
// Fecha com Esc, clique fora ou no próprio botão; o foco volta à pílula.
function PilulaHoras({ h, item, pi, editaTrab, editaEst, onde, salvar }) {
  const [aberto, setAberto] = useState(false)
  const caixaRef = useRef(null)
  const botaoRef = useRef(null)
  const id = useId()

  useEffect(() => {
    if (!aberto) return
    // 'click' (e não pointerdown): o campo em edição perde o foco e salva antes
    // composedPath() é fixado no início do disparo: continua valendo mesmo se o
    // React já trocou o alvo (ex.: botão de horas → campo) antes deste ouvinte
    // rodar. Com contains(e.target) o alvo já desligado do DOM parecia "fora"
    // e o popover fechava no mesmo clique que abria o campo.
    const fora = (e) => { if (caixaRef.current && !e.composedPath().includes(caixaRef.current)) setAberto(false) }
    const tecla = (e) => { if (e.key === 'Escape') { setAberto(false); botaoRef.current?.focus() } }
    document.addEventListener('click', fora)
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('click', fora); document.removeEventListener('keydown', tecla) }
  }, [aberto])

  const trab = fmtHoras(h.realizadas || 0)
  const est = h.estimadas ? fmtHoras(h.estimadas) : null
  const texto = est ? `${trab} h de ${est} h` : `${trab} h`

  return (
    <div className="pj-ph" ref={caixaRef}>
      <button ref={botaoRef} type="button" className="pj-ph-botao" aria-expanded={aberto} aria-controls={id}
        aria-label={`Horas: ${trab} trabalhadas${est ? ` de ${est} estimadas` : ''}. Detalhes`}
        onClick={() => setAberto(a => !a)}>
        <IconClock aria-hidden="true" /> {texto}
      </button>
      {aberto && (
        <div className="pj-ph-pop" id={id} role="group" aria-label="Horas">
          {/* campo (com setas) só quando a pessoa edita ali; senão, texto simples */}
          <div className="pj-ph-linha">
            <span>Trabalhadas</span>
            {editaTrab ? (
              <CampoHoras valor={h.realizadas || 0} vazioVira={0} mostrarZero editavel ariaLabel="Horas trabalhadas"
                onSalvar={(v) => salvar({ horas_realizadas: v })} className="pj-item-hnum" unidade="h" />
            ) : (
              <span className="pj-ph-valor">{trab}<span className="pj-unid">h</span></span>
            )}
          </div>
          <div className="pj-ph-linha">
            <span>Estimadas</span>
            {editaEst ? (
              <CampoHoras valor={item.horas_estimadas} editavel ariaLabel="Horas estimadas"
                onSalvar={(v) => salvar({ horas_estimadas: v })} className="pj-item-hnum" unidade="h" />
            ) : (
              <span className="pj-ph-valor">{est ? <>{est}<span className="pj-unid">h</span></> : '—'}</span>
            )}
          </div>
          {pi.editarEstimadas && !h.editavel && (
            <div className="pj-ph-linha pj-ph-propria">
              <span>Estimativa própria (opcional)</span>
              <CampoHoras valor={item.horas_estimadas} editavel ariaLabel={`Estimativa própria ${onde}, somada ao total`}
                onSalvar={(v) => salvar({ horas_estimadas: v })} className="pj-item-hnum" unidade="h" />
            </div>
          )}
          {!h.editavel && <p className="pj-ph-nota">Somas dos itens dentro{h.realizadasProprias > 0 ? `; inclui ${fmtHoras(h.realizadasProprias)} h lançadas antes ${onde}` : ''}.</p>}
        </div>
      )}
    </div>
  )
}
