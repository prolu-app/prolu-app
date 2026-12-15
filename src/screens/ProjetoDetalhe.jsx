import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext.jsx'
import { useToast } from '../contexts/ToastContext.jsx'
import { supabase, supabaseReady } from '../services/supabaseClient.js'
import { useSomenteLeitura } from '../components/BloqueioPlano.jsx'
import { PageContainer } from '../components/PageHeader.jsx'
import Select from '../components/Select.jsx'
import { useEquipe } from '../components/SeletorPessoa.jsx'
import { IconBack, IconEdit, IconAlert } from '../components/Icons.jsx'
import ItensTabela from '../components/projetos/ItensTabela.jsx'
import useItensProjeto from '../components/projetos/useItensProjeto.js'
import {
  SITUACOES, permissoesProjeto, resumoItens, montarArvore, horasPorItem, fmtHoras,
  rotuloCliente, fmtData, hojeSP, parseValorBR, fmtValorBR, valorDivergeDoCrm,
  podeVerFinanceiro, montarResumoProjeto,
} from '../utils/projetos.js'
import {
  SELECT_PROJETO, msgErro, PillSituacao, CamposProjeto, CampoData, formDoProjeto, linhaDoForm, useClientes,
} from './Projetos.jsx'
import { valorEfetivoFechamento } from '../utils/fechamento.js'
import '../components/estilosCompartilhados.css'
import './Projetos.css'

// Gestão de Projetos — detalhe (migration_063). Toda gravação também é
// conferida no servidor; aqui as ações que o papel não pode fazer somem.
// Etapas, tarefas e subtarefas: tabela em linha (ItensTabela), editada na
// própria linha; o nome abre a página do item (/projetos/:id/itens/:itemId).

const SELECT_FIN = 'projeto_id, valor_fechado, data_fechamento, valor_hora_ref, margem_pct, nf_pct, nf_ativo'

export default function ProjetoDetalhe() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, activeEmpresaId, impersonatedEmpresaId } = useAuth()
  const toast = useToast()
  const somenteLeitura = useSomenteLeitura()
  const { pessoas } = useEquipe(activeEmpresaId)
  const { itens, estado: estadoItens, recarregar, atualizar, criar, excluir, mover } = useItensProjeto(id, toast)

  const [projeto, setProjeto] = useState(null)
  const [fin, setFin] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [editando, setEditando] = useState(false)
  const [editandoFin, setEditandoFin] = useState(false)
  const [valorCrm, setValorCrm] = useState(undefined) // valor atual do negócio no CRM (só master)

  const perm = permissoesProjeto({
    papel: user?.role,
    arquivado: projeto?.situacao === 'arquivado',
    somenteLeitura,
    outroEscritorio: !!impersonatedEmpresaId,
  })

  useEffect(() => { carregar() }, [id, activeEmpresaId])

  async function carregar() {
    if (!supabaseReady || !id) { setCarregando(false); return }
    setCarregando(true)
    const [p, f] = await Promise.all([
      supabase.from('projetos').select(SELECT_PROJETO).eq('id', id).maybeSingle(),
      // gestor/comum não pedem o financeiro (o servidor também devolve vazio);
      // prolu_admin só no próprio escritório
      podeVerFinanceiro({ papel: user?.role, outroEscritorio: !!impersonatedEmpresaId })
        ? supabase.from('projeto_financeiro').select(SELECT_FIN).eq('projeto_id', id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    if (p.error) toast('Erro ao carregar o projeto')
    setProjeto(p.data || null)
    setFin(f.data || null)
    setCarregando(false)
  }

  const outroEscritorio = !!impersonatedEmpresaId
  const verFin = podeVerFinanceiro({ papel: user?.role, outroEscritorio })

  // Projeto vindo do CRM: o master compara o valor fechado com o valor de
  // fechamento atual do negócio; vazio → o da proposta (migration_069).
  // Gestor e comum não leem o CRM.
  const crmLinhaId = verFin ? projeto?.crm_linha_id : null
  useEffect(() => {
    setValorCrm(undefined)
    if (!supabaseReady || !crmLinhaId || !activeEmpresaId) return
    let vivo = true
    Promise.all([
      supabase.from('crm_linhas').select('valores').eq('id', crmLinhaId).maybeSingle(),
      supabase.from('crm_colunas').select('id, opcoes').eq('empresa_id', activeEmpresaId).eq('opcoes->>slug', 'valor_fechamento'),
    ]).then(([l, c]) => {
      if (!vivo || !l.data || !c.data) return
      // regra única dos fechamentos (071): só o "Valor de fechamento"; vazio = vazio,
      // sem reserva na proposta (a mesma de fn_fechamentos e da criação do projeto)
      const vfId = c.data[0]?.id
      setValorCrm(valorEfetivoFechamento(vfId ? l.data.valores?.[vfId] : null))
    })
    return () => { vivo = false }
  }, [crmLinhaId, activeEmpresaId])

  const hoje = hojeSP()
  const arvore = useMemo(() => montarArvore(itens), [itens])
  const resumo = useMemo(() => resumoItens(itens, hoje), [itens, hoje])
  const horas = useMemo(() => horasPorItem(itens), [itens])
  const resumoProjeto = useMemo(
    () => montarResumoProjeto({
      papel: user?.role, outroEscritorio, itens, fin,
      situacao: projeto?.situacao, podeEditarProjeto: perm.editarProjeto,
    }),
    [user?.role, outroEscritorio, itens, fin, projeto?.situacao, perm.editarProjeto],
  )
  const [mudandoSituacao, setMudandoSituacao] = useState(false)

  // Avisos do Resumo: muda a situação pelo mesmo update da edição do projeto
  // (o servidor confere a permissão: gatilho projetos_permissao)
  async function mudarSituacao(situacao) {
    setMudandoSituacao(true)
    const { data, error } = await supabase.from('projetos').update({ situacao }).eq('id', id).select(SELECT_PROJETO).maybeSingle()
    setMudandoSituacao(false)
    if (error || !data) { toast(msgErro(error, 'Não foi possível alterar a situação do projeto')); return }
    setProjeto(data)
    toast(situacao === 'concluido' ? 'Projeto marcado como concluído' : 'Projeto reaberto')
  }
  const hrefItem = useCallback((itemId) => `/projetos/${id}/itens/${itemId}`, [id])
  const acoes = useMemo(() => ({ atualizar, criar, excluir, mover }), [atualizar, criar, excluir, mover])

  // ── telas de estado ──

  if (carregando) return <PageContainer className="pj-pagina"><p className="pj-vazio">Carregando…</p></PageContainer>

  if (!projeto) {
    return (
      <PageContainer className="pj-pagina">
        <Link to="/projetos" className="pj-voltar"><IconBack /> Projetos</Link>
        <div className="pj-vazio">
          <p className="pj-vazio-titulo">Projeto não encontrado.</p>
          <p>Ele pode ter sido excluído ou arquivado.</p>
        </div>
      </PageContainer>
    )
  }

  const cliente = rotuloCliente(projeto)

  return (
    <PageContainer className="pj-pagina">
      <Link to="/projetos" className="pj-voltar"><IconBack /> Projetos</Link>

      {/* Cabeçalho */}
      <header className="pj-cab">
        <div className="pj-cab-topo">
          <div className="pj-cab-nomes">
            <h1 className="page-title pj-cab-titulo">{projeto.nome}</h1>
            {projeto.nome_oficial && <div className="pj-cab-oficial">{projeto.nome_oficial}</div>}
          </div>
          {perm.editarProjeto && (
            <button className="icon-btn" onClick={() => setEditando(true)} aria-label="Editar projeto"><IconEdit /></button>
          )}
        </div>
        <div className="pj-cab-meta">
          <PillSituacao situacao={projeto.situacao} />
          {cliente && <span>{cliente}</span>}
          {projeto.cidade && <span>{projeto.cidade}</span>}
          <span>
            {projeto.data_inicio || projeto.prazo_final
              ? `${projeto.data_inicio ? fmtData(projeto.data_inicio) : '—'} → ${projeto.prazo_final ? fmtData(projeto.prazo_final) : '—'}`
              : 'Sem datas'}
          </span>
        </div>
        {projeto.tags?.length > 0 && (
          <div className="pj-tags">{projeto.tags.map(t => <span key={t} className="pj-tag">{t}</span>)}</div>
        )}
        <div className="pj-progresso pj-cab-progresso" aria-label={`${resumo.pct}% concluído`}>
          <div className="pj-progresso-barra"><span style={{ width: `${resumo.pct}%` }} /></div>
          <span className="pj-progresso-num">
            {resumo.total ? `${resumo.pct}% · ${resumo.concluidos} de ${resumo.total}` : 'Sem itens'}
          </span>
          {resumo.atrasados > 0 && (
            <span className="pj-chip-atrasado"><IconAlert /> {resumo.atrasados} {resumo.atrasados === 1 ? 'atrasado' : 'atrasados'}</span>
          )}
        </div>
        {projeto.situacao === 'arquivado' && !perm.editarItem && (
          <p className="pj-aviso">Projeto arquivado: só leitura.</p>
        )}
      </header>

      {/* Resumo: Horas (todos) + Financeiro (só master/prolu_admin no próprio escritório) */}
      <section className={`pj-fin pj-resumo${resumoProjeto.financeiro ? ' pj-resumo-2' : ''}`} aria-labelledby="pj-resumo-titulo">
        <h2 className="pj-secao-titulo pj-resumo-titulo" id="pj-resumo-titulo">Resumo</h2>
        {resumoProjeto.aviso && (
          <div className="pj-resumo-faixa" role="status">
            <span>
              {resumoProjeto.aviso === 'concluir'
                ? 'Todas as etapas estão concluídas. Marcar projeto como concluído?'
                : 'Há itens pendentes neste projeto concluído.'}
            </span>
            <button type="button" className="btn-cancel pj-resumo-faixa-botao" disabled={mudandoSituacao}
              onClick={() => mudarSituacao(resumoProjeto.aviso === 'concluir' ? 'concluido' : 'ativo')}>
              {mudandoSituacao ? 'Salvando…' : resumoProjeto.aviso === 'concluir' ? 'Marcar como concluído' : 'Reabrir projeto'}
            </button>
          </div>
        )}
        <div className="pj-resumo-areas">
          <ResumoHoras h={resumoProjeto.horas} />
          {resumoProjeto.financeiro && (
            <ResumoFinanceiro
              fin={resumoProjeto.financeiro.fin}
              margem={resumoProjeto.financeiro.margem}
              concluido={resumoProjeto.horas.concluido}
              podeEditar={perm.editarFinanceiro}
              onEditar={() => setEditandoFin(true)}
              valorCrm={valorCrm}
            />
          )}
        </div>
      </section>

      {/* Etapas e tarefas */}
      <section className="pj-secao-itens" aria-labelledby="pj-itens-titulo">
        <div className="pj-secao-topo">
          <h2 className="pj-secao-titulo" id="pj-itens-titulo">Etapas e tarefas</h2>
        </div>
        <ItensTabela
          rotulo="Etapas e tarefas do projeto"
          raizes={arvore}
          itens={itens}
          perm={perm}
          hoje={hoje}
          pessoas={pessoas}
          horas={horas}
          hrefItem={hrefItem}
          acoes={acoes}
          estado={estadoItens}
          onTentarDeNovo={recarregar}
          novaRaiz={perm.criarEtapa ? { parentId: null, nivel: 1 } : null}
          vazio={{
            titulo: 'Nenhuma etapa ainda.',
            texto: perm.criarEtapa
              ? 'Comece pelas etapas do projeto (ex.: Estudo preliminar, Anteprojeto, Executivo) e depois as tarefas de cada uma.'
              : 'As etapas e tarefas do projeto aparecem aqui.',
          }}
        />
      </section>

      {editando && (
        <EditarProjetoModal
          projeto={projeto}
          perm={perm}
          empresaId={activeEmpresaId}
          onClose={() => setEditando(false)}
          onSalvo={(p) => { setProjeto(p); setEditando(false) }}
          onExcluido={() => navigate('/projetos')}
        />
      )}

      {editandoFin && (
        <FinanceiroModal
          projetoId={projeto.id}
          fin={fin}
          onClose={() => setEditandoFin(false)}
          onSalvo={(f) => { setFin(f); setEditandoFin(false) }}
        />
      )}
    </PageContainer>
  )
}

// ── Cartão Resumo ──

const fmtH = (n) => `${fmtHoras(n || 0)} h`
const fmtPct = (n, casas) => `${Number(n).toLocaleString('pt-BR', casas == null
  ? { maximumFractionDigits: 2 } : { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`

// Horas (todos os papéis). O alerta não depende só da cor: o texto diz
// "Acima do estimado por X h" / "X h acima do estimado".
// Concluído: "Diferença" no lugar de "Restam" e o apoio vira "Concluído com…".
function ResumoHoras({ h }) {
  if (h.concluido) {
    const d = h.diferenca
    return (
      <div className="pj-resumo-area" role="group" aria-labelledby="pj-resumo-horas">
        <h3 className="pj-resumo-sub" id="pj-resumo-horas">Horas</h3>
        <dl className="pj-resumo-nums">
          {h.temEstimativa && <div><dt>Estimadas</dt><dd>{fmtH(h.estimadas)}</dd></div>}
          <div><dt>Trabalhadas</dt><dd>{fmtH(h.trabalhadas)}</dd></div>
          {d && (
            <div className={d.tipo === 'acima' ? 'pj-resumo-alerta' : d.tipo === 'abaixo' ? 'pj-resumo-positivo' : undefined}>
              <dt>Diferença</dt>
              <dd>{d.tipo === 'no' ? 'no estimado' : `${fmtH(d.horas)} ${d.tipo === 'acima' ? 'acima' : 'abaixo'} do estimado`}</dd>
            </div>
          )}
        </dl>
        {h.temEstimativa && (
          <div className={`pj-resumo-barra${h.acima > 0 ? ' pj-resumo-barra-alerta' : ''}`} aria-hidden="true">
            <span style={{ width: `${h.pctBarra}%` }} />
          </div>
        )}
        <p className="pj-resumo-apoio">
          {h.temEstimativa
            ? `Concluído com ${fmtH(h.trabalhadas)} de ${fmtH(h.estimadas)} estimadas`
            : `Concluído com ${fmtH(h.trabalhadas)} trabalhadas`}
        </p>
      </div>
    )
  }
  return (
    <div className="pj-resumo-area" role="group" aria-labelledby="pj-resumo-horas">
      <h3 className="pj-resumo-sub" id="pj-resumo-horas">Horas</h3>
      {h.temEstimativa ? (
        <>
          <dl className="pj-resumo-nums">
            <div><dt>Estimadas</dt><dd>{fmtH(h.estimadas)}</dd></div>
            <div><dt>Trabalhadas</dt><dd>{fmtH(h.trabalhadas)}</dd></div>
            {h.acima > 0
              ? <div className="pj-resumo-alerta"><dt>Acima do estimado</dt><dd>{fmtH(h.acima)}</dd></div>
              : <div><dt>Restam</dt><dd>{fmtH(h.restam)}</dd></div>}
          </dl>
          <div className={`pj-resumo-barra${h.acima > 0 ? ' pj-resumo-barra-alerta' : ''}`} aria-hidden="true">
            <span style={{ width: `${h.pctBarra}%` }} />
          </div>
          <p className={`pj-resumo-apoio${h.acima > 0 ? ' pj-resumo-alerta-texto' : ''}`}>
            {h.acima > 0
              ? <><IconAlert /> Acima do estimado por {fmtH(h.acima)} ({h.pct}% das horas estimadas)</>
              : `${h.pct}% das horas estimadas já usadas`}
          </p>
        </>
      ) : (
        <>
          <dl className="pj-resumo-nums">
            <div><dt>Trabalhadas</dt><dd>{fmtH(h.trabalhadas)}</dd></div>
          </dl>
          <p className="pj-resumo-apoio">Sem horas estimadas</p>
        </>
      )}
    </div>
  )
}

const MSG_MARGEM = {
  faltaValor: 'Informe o valor fechado para calcular',
  faltaValorHora: 'Informe o valor-hora para calcular',
  semHoras: 'Lance horas no projeto para calcular',
  semHorasTrabalhadas: 'Sem horas trabalhadas lançadas. Lance as horas nas tarefas para calcular.',
}
const NOTA_COMPARACAO = { abaixo: 'abaixo da vendida', igual: 'igual à vendida', acima: 'acima da vendida' }

// Financeiro: só é montado para master/prolu_admin no próprio escritório
// (montarResumoProjeto devolve financeiro = null para os demais).
function ResumoFinanceiro({ fin, margem, concluido, podeEditar, onEditar, valorCrm }) {
  const temDados = fin && (fin.valor_fechado != null || fin.data_fechamento || fin.valor_hora_ref != null || fin.margem_pct != null || fin.nf_ativo)
  const rotuloMargem = concluido ? 'Margem final' : 'Margem atual (projeção)'
  return (
    <div className="pj-resumo-area pj-resumo-fin" role="group" aria-labelledby="pj-resumo-fin">
      <div className="pj-resumo-sub-linha">
        <h3 className="pj-resumo-sub" id="pj-resumo-fin">Financeiro</h3>
        {podeEditar && (
          <button className="icon-btn" onClick={onEditar} aria-label="Editar financeiro"><IconEdit /></button>
        )}
      </div>
      {temDados ? (
        <>
          <dl className="pj-fin-grade pj-resumo-fin-grade">
            <div><dt>Valor fechado</dt><dd>{fin.valor_fechado != null ? fmtValorBR(fin.valor_fechado) : '—'}</dd></div>
            <div><dt>Fechamento</dt><dd>{fin.data_fechamento ? fmtData(fin.data_fechamento) : '—'}</dd></div>
            <div><dt>Valor-hora ref.</dt><dd>{fin.valor_hora_ref != null ? fmtValorBR(fin.valor_hora_ref) : '—'}</dd></div>
            <div><dt>Nota fiscal</dt><dd>{fin.nf_ativo ? fmtPct(fin.nf_pct || 0) : 'Sem NF'}</dd></div>
            <div>
              <dt>Margem vendida</dt>
              <dd>
                {fin.margem_pct != null ? fmtPct(fin.margem_pct) : '—'}
                {margem.estado === 'ok' && margem.vendidaValor != null && <span className="pj-margem-rs">{fmtValorBR(margem.vendidaValor)}</span>}
              </dd>
            </div>
            <div className="pj-margem-atual">
              <dt>{rotuloMargem}</dt>
              {margem.estado === 'ok' ? (
                <dd className={margem.comparacao === 'abaixo' ? 'pj-margem-abaixo' : margem.comparacao ? 'pj-margem-ok' : undefined}>
                  {fmtPct(margem.pct, 1)}
                  <span className="pj-margem-rs">{fmtValorBR(margem.valor)}</span>
                  {margem.comparacao && <span className="pj-margem-nota">{NOTA_COMPARACAO[margem.comparacao]}</span>}
                </dd>
              ) : (
                <dd className="pj-margem-falta">{MSG_MARGEM[margem.estado]}</dd>
              )}
            </div>
          </dl>
          {margem.estado === 'ok' && (
            <p className="pj-resumo-apoio">
              {margem.tipo === 'final'
                ? `Margem final: calculada com as ${fmtH(margem.horasBase)} trabalhadas e o valor-hora de referência.`
                : `Margem atual: projeção com o valor-hora de referência e ${fmtH(margem.horasBase)} (a maior entre estimadas e trabalhadas). É uma estimativa.`}
            </p>
          )}
        </>
      ) : (
        <p className="pj-dica">Nenhum valor registrado. Só o master vê este bloco.</p>
      )}
      {valorCrm !== undefined && valorDivergeDoCrm(fin?.valor_fechado, valorCrm) && (
        <p className="pj-aviso">
          <IconAlert /> O valor deste negócio no CRM agora é {valorCrm == null ? 'vazio' : fmtValorBR(valorCrm)}; aqui está {fin?.valor_fechado != null ? fmtValorBR(fin.valor_fechado) : 'vazio'}.
        </p>
      )}
    </div>
  )
}

// ── Modais do master ──

function useEsc(fechar, bloqueado) {
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !bloqueado) fechar() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fechar, bloqueado])
}

// Master e gestor editam; nome oficial e arquivar só o master (o servidor
// também recusa: gatilho projetos_permissao)
function EditarProjetoModal({ projeto, perm, empresaId, onClose, onSalvo, onExcluido }) {
  const toast = useToast()
  const clientes = useClientes(empresaId)
  const [form, setForm] = useState(() => ({ ...formDoProjeto(projeto), nomeOficial: projeto.nome_oficial || '', situacao: projeto.situacao }))
  const [salvando, setSalvando] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  useEsc(onClose, salvando)

  async function salvar() {
    const { linha, erro } = linhaDoForm(form)
    if (erro) { toast(erro); return }
    setSalvando(true)
    const { data, error } = await supabase
      .from('projetos')
      .update({
        ...linha,
        situacao: form.situacao,
        ...(perm.editarNomeOficial ? { nome_oficial: form.nomeOficial.trim() || null } : {}),
      })
      .eq('id', projeto.id)
      .select(SELECT_PROJETO)
      .maybeSingle()
    setSalvando(false)
    if (error || !data) { toast(msgErro(error, 'Não foi possível salvar o projeto')); return }
    toast('Projeto salvo')
    onSalvo(data)
  }

  async function excluir() {
    setSalvando(true)
    const { data, error } = await supabase.from('projetos').delete().eq('id', projeto.id).select('id')
    setSalvando(false)
    if (error || !data?.length) { toast(msgErro(error, 'Não foi possível excluir o projeto')); return }
    toast('Projeto excluído')
    onExcluido()
  }

  const opcoesSituacao = Object.entries(SITUACOES)
    .filter(([value]) => value !== 'arquivado' || perm.arquivarProjeto || projeto.situacao === 'arquivado')
    .map(([value, s]) => ({ value, label: s.rotulo }))

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !salvando) onClose() }}>
      <div className="modal pj-modal" role="dialog" aria-modal="true" aria-labelledby="pj-editar-titulo">
        <div className="modal-title" id="pj-editar-titulo">Editar projeto</div>
        {confirmar ? (
          <>
            <p className="pj-confirmar-texto">
              Excluir “{projeto.nome}” com todas as etapas, tarefas{perm.verFinanceiro ? ' e o financeiro' : ''}? Não dá para desfazer.
              {perm.arquivarProjeto && <> Para só tirar da lista, use a situação <strong>Arquivado</strong>.</>}
            </p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setConfirmar(false)} disabled={salvando}>Voltar</button>
              <button className="btn-danger" onClick={excluir} disabled={salvando}>Excluir projeto</button>
            </div>
          </>
        ) : (
          <>
            <CamposProjeto form={form} setForm={setForm} clientes={clientes} />
            <div className="pj-campos-2">
              {perm.editarNomeOficial && (
                <div className="modal-field">
                  <label className="modal-label" htmlFor="pj-oficial">Nome oficial</label>
                  <input id="pj-oficial" className="modal-input" maxLength={200} value={form.nomeOficial}
                    onChange={(e) => setForm(f => ({ ...f, nomeOficial: e.target.value }))} placeholder="Ex.: PRJ-2026-014" />
                </div>
              )}
              <div className="modal-field">
                <label className="modal-label">Situação</label>
                <Select value={form.situacao} onChange={(v) => setForm(f => ({ ...f, situacao: v }))} options={opcoesSituacao} ariaLabel="Situação" />
              </div>
            </div>
            {form.situacao === 'arquivado' && projeto.situacao !== 'arquivado' && (
              <p className="pj-dica">Arquivado some da lista da equipe (gestor e comum).</p>
            )}
            <div className="modal-actions pj-modal-acoes">
              {perm.excluirProjeto && (
                <button className="pj-link pj-link-perigo" onClick={() => setConfirmar(true)} disabled={salvando}>Excluir projeto</button>
              )}
              <button className="btn-cancel" onClick={onClose} disabled={salvando}>Cancelar</button>
              <button className="btn-confirm" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

const numTexto = (n) => (n == null ? '' : String(n).replace('.', ','))

function FinanceiroModal({ projetoId, fin, onClose, onSalvo }) {
  const toast = useToast()
  const [form, setForm] = useState(() => ({
    valor: numTexto(fin?.valor_fechado),
    data: fin?.data_fechamento || null,
    hora: numTexto(fin?.valor_hora_ref),
    margem: numTexto(fin?.margem_pct),
    nfAtivo: !!fin?.nf_ativo,
    nf: numTexto(fin?.nf_pct),
  }))
  const [salvando, setSalvando] = useState(false)
  useEsc(onClose, salvando)
  const set = (campo) => (e) => setForm(f => ({ ...f, [campo]: e.target.value }))

  async function salvar() {
    const valor = parseValorBR(form.valor)
    const hora = parseValorBR(form.hora)
    const margem = parseValorBR(form.margem)
    const nf = parseValorBR(form.nf)
    if ([valor, hora, margem, nf].some(n => Number.isNaN(n) || n < 0)) { toast('Confira os números: use só valores positivos.'); return }
    if (margem != null && margem > 1000) { toast('Margem acima de 1000%.'); return }
    if (nf != null && nf > 100) { toast('A NF vai de 0 a 100%.'); return }

    setSalvando(true)
    const { data, error } = await supabase
      .from('projeto_financeiro')
      .upsert({
        projeto_id: projetoId, valor_fechado: valor, data_fechamento: form.data, valor_hora_ref: hora,
        margem_pct: margem, nf_ativo: form.nfAtivo, nf_pct: nf,
      }, { onConflict: 'projeto_id' })
      .select(SELECT_FIN)
      .maybeSingle()
    setSalvando(false)
    if (error || !data) { toast(msgErro(error, 'Não foi possível salvar o financeiro')); return }
    toast('Financeiro salvo')
    onSalvo(data)
  }

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !salvando) onClose() }}>
      <div className="modal pj-modal" role="dialog" aria-modal="true" aria-labelledby="pj-fin-titulo">
        <div className="modal-title" id="pj-fin-titulo">Financeiro do projeto</div>
        <div className="pj-campos-2">
          <div className="modal-field">
            <label className="modal-label" htmlFor="pj-fin-valor">Valor fechado</label>
            <input id="pj-fin-valor" className="modal-input" inputMode="decimal" value={form.valor} onChange={set('valor')} placeholder="R$ 0,00" />
          </div>
          <CampoData rotulo="Data do fechamento" value={form.data} onChange={(v) => setForm(f => ({ ...f, data: v }))} />
        </div>
        <div className="pj-campos-2">
          <div className="modal-field">
            <label className="modal-label" htmlFor="pj-fin-hora">Valor-hora de referência</label>
            <input id="pj-fin-hora" className="modal-input" inputMode="decimal" value={form.hora} onChange={set('hora')} placeholder="R$ 0,00" />
          </div>
          <div className="modal-field">
            <label className="modal-label" htmlFor="pj-fin-margem">Margem (%)</label>
            <input id="pj-fin-margem" className="modal-input" inputMode="decimal" value={form.margem} onChange={set('margem')} />
          </div>
        </div>
        <div className="modal-field">
          <label className="pj-check-linha">
            <input type="checkbox" checked={form.nfAtivo} onChange={(e) => setForm(f => ({ ...f, nfAtivo: e.target.checked }))} />
            Emite nota fiscal
          </label>
          {form.nfAtivo && (
            <input className="modal-input pj-campo-extra" inputMode="decimal" value={form.nf} onChange={set('nf')} placeholder="Imposto da NF (%)" aria-label="Imposto da NF (%)" />
          )}
        </div>
        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose} disabled={salvando}>Cancelar</button>
          <button className="btn-confirm" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </div>
    </div>
  )
}
